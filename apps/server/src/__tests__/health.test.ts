import { APP_VERSION } from "@linkden/api/utils/version";
import { siteSettings } from "@linkden/db/schema/index";
import { createTestDb } from "@linkden/db/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHealth } from "../lib/health";

// The real GET /api/health route (status code mapping) is exercised through
// the Worker entry in routes.test.ts; these pin the report itself.

afterEach(() => {
	vi.restoreAllMocks();
});

describe("buildHealth", () => {
	it("reports ok, database ok, version, and email presence", async () => {
		const { db } = await createTestDb();
		const report = await buildHealth(db);
		expect(report).toEqual({
			status: "ok",
			database: "ok",
			auth: "ok",
			email: "missing",
			version: APP_VERSION,
		});
	});

	it("reports degraded with auth misconfigured (the deploy smoke test checks status)", async () => {
		const { db } = await createTestDb();
		const report = await buildHealth(db, { authConfigured: false });
		expect(report).toMatchObject({ status: "degraded", database: "ok", auth: "misconfigured" });
	});

	it.each([
		["resend", { email_api_key: "re_test_key" }],
		["brevo", { brevo_api_key: "xkeysib-test" }],
		["cloudflare", { cloudflare_email_token: "cf-test", cloudflare_account_id: "a".repeat(32) }],
	])("calls email configured once %s has all it needs", async (email_provider, own) => {
		const { db } = await createTestDb();
		const save = (settings: Record<string, string>) =>
			db
				.insert(siteSettings)
				.values(Object.entries(settings).map(([key, value]) => ({ key, value })));
		// Without a from address nothing can be sent.
		await save({ email_provider, ...own });
		expect(await buildHealth(db)).toMatchObject({ status: "ok", email: "missing" });
		await save({ email_from: "site@example.com" });
		expect(await buildHealth(db)).toMatchObject({ status: "ok", email: "configured" });
	});

	it("doesn't count another service's key", async () => {
		const { db } = await createTestDb();
		await db.insert(siteSettings).values([
			{ key: "email_provider", value: "brevo" },
			{ key: "email_api_key", value: "re_test_key" },
			{ key: "email_from", value: "site@example.com" },
		]);
		expect((await buildHealth(db)).email).toBe("missing");
	});

	it("reports degraded when the database is unreachable, and logs why", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		// A stub whose SELECT 1 throws is the cheapest "D1 down" stand-in.
		const broken = {
			run: async () => {
				throw new Error("D1 offline");
			},
		} as unknown as Parameters<typeof buildHealth>[0];
		const down = await buildHealth(broken);
		expect(down).toMatchObject({ status: "degraded", database: "error", email: "missing" });
		const line = JSON.parse(String(errors.mock.calls[0]?.[0]));
		expect(line).toMatchObject({ level: "error", path: "/api/health", message: "D1 offline" });
	});
});
