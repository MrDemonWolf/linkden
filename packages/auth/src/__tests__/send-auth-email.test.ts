// @vitest-environment node
import { siteSettings, verification } from "@linkden/db/schema/index";
import { afterEach, expect, it, vi } from "vitest";
import { EMAIL, PASSWORD } from "./auth-test-utils";

// The other auth tests capture mail at createAuthOptions. This one goes through
// the exported `auth`, so it sees the body production sends to Resend.
vi.mock("@linkden/env/server", () => ({
	env: {
		BETTER_AUTH_SECRET: "test-secret-0123456789-0123456789-0123456789",
		BETTER_AUTH_URL: "http://localhost:3000",
		CORS_ORIGIN: "http://localhost:3000",
	},
}));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});
// Only Workers have this module, and the shared stub has no waitUntil.
const { background } = vi.hoisted(() => ({ background: [] as Promise<unknown>[] }));
vi.mock("cloudflare:workers", () => ({
	env: {},
	waitUntil: (work: Promise<unknown>) => {
		background.push(work);
	},
}));

const { db } = await import("@linkden/db");
const { auth } = await import("../index");

afterEach(() => vi.unstubAllGlobals());

it("sends the plain-text part of an auth email to Resend", async () => {
	const fetchMock = vi.fn(async (_url: string, _init: { body: string }) => new Response("{}"));
	vi.stubGlobal("fetch", fetchMock);
	await db.insert(siteSettings).values([
		{ key: "email_api_key", value: "re_test" },
		{ key: "email_from", value: "LinkDen <hello@example.com>" },
	]);
	await auth.api.signUpEmail({ body: { email: EMAIL, password: PASSWORD, name: "Admin" } });

	await auth.api.requestPasswordReset({
		body: { email: EMAIL, redirectTo: "http://localhost:3000/admin/reset-password" },
	});
	expect(background).toHaveLength(1);
	await Promise.all(background);

	expect(fetchMock).toHaveBeenCalledOnce();
	const [url, init] = fetchMock.mock.calls[0] ?? [];
	expect(url).toBe("https://api.resend.com/emails");
	expect(JSON.parse(init?.body ?? "{}")).toMatchObject({
		to: EMAIL,
		html: expect.stringContaining("Set a new password"),
		text: expect.stringContaining("Set a new password"),
	});
});

it("takes the reset link back when email is not set up", async () => {
	await db.delete(siteSettings);
	await db.delete(verification);
	const logged = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		await auth.api.requestPasswordReset({ body: { email: EMAIL } });
		await Promise.all(background);
		expect(await db.select().from(verification)).toHaveLength(0);
		expect(logged).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining("not sent: email delivery is not configured"),
		);
	} finally {
		logged.mockRestore();
	}
});
