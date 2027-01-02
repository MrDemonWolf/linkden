import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	return { db: (await createTestDb()).db };
});

const { db } = await import("@linkden/db");
const { auditLog, contactSubmission } = await import("@linkden/db/schema/index");
const { appRouter } = await import("../routers/index");
const { logAudit } = await import("../utils/audit");

const caller = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);

beforeEach(async () => {
	await db.delete(auditLog);
	await db.delete(contactSubmission);
});

describe("logAudit", () => {
	it("stores the action, resource and details", async () => {
		await logAudit("a", "setting", "k", { n: 1 });
		expect(await db.select().from(auditLog)).toEqual([
			expect.objectContaining({
				action: "a",
				resourceType: "setting",
				resourceId: "k",
				details: '{"n":1}',
			}),
		]);
	});

	it("stores null for the optional columns", async () => {
		await logAudit("a");
		expect(await db.select().from(auditLog)).toEqual([
			expect.objectContaining({ resourceType: null, resourceId: null, details: null }),
		]);
	});

	it("only warns when the write fails, so the owner's action still completes", async () => {
		await db
			.insert(contactSubmission)
			.values({ id: "c1", name: "N", email: "n@example.com", message: "m" });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await db.run(
			sql.raw(
				"CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'no'); END",
			),
		);
		try {
			await expect(logAudit("a")).resolves.toBeUndefined();
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0]).toContain("a");
			await expect(caller.forms.delete({ id: "c1" })).resolves.toEqual({ success: true });
			expect(await db.select().from(contactSubmission)).toHaveLength(0);
		} finally {
			await db.run(sql.raw("DROP TRIGGER fail_audit"));
			warn.mockRestore();
		}
		expect(await db.select().from(auditLog)).toHaveLength(0);
	});
});
