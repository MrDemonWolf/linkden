import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// backup.nightlyStatus: the bucket and the deploy time come from the Worker's
// own bindings, and only the owner may ask. Every state of the status itself is
// covered in packages/api/src/__tests__/nightly-copy.test.ts.
const bindings = vi.hoisted(() => ({
	env: {} as {
		BACKUPS_BUCKET?: { head: (key: string) => Promise<unknown> };
		CF_VERSION_METADATA?: { timestamp: string };
	},
}));
vi.mock("@linkden/env/server", () => bindings);
vi.mock("cloudflare:workers", () => bindings);
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { auditLog, user } = await import("@linkden/db/schema/index");
const { NIGHTLY_COPY_ACTION } = await import("../../utils/nightly-copy");
const { appRouter } = await import("../index");

const caller = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);
const anonymous = appRouter.createCaller({ session: null, headers: new Headers() } as never);

const NOW = new Date("2026-12-10T12:00:00.000Z");
const RUN_AT = new Date("2026-12-10T03:00:00.000Z");
const KEY = "d1/2026-12-10.sql";
const head = vi.fn(async (_key: string): Promise<unknown> => null);

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"], now: NOW });
	await db.delete(auditLog);
	await db.delete(user);
	await db.insert(user).values({
		id: "u1",
		name: "Owner",
		email: "owner@example.com",
		createdAt: new Date("2026-01-01T00:00:00Z"),
	});
	head.mockReset().mockResolvedValue(null);
	bindings.env.BACKUPS_BUCKET = { head };
	bindings.env.CF_VERSION_METADATA = { timestamp: "2026-11-01T00:00:00Z" };
});
afterEach(() => {
	vi.useRealTimers();
});

describe("backup.nightlyStatus", () => {
	it("is off on a deploy without the backup bucket", async () => {
		bindings.env.BACKUPS_BUCKET = undefined;
		expect(await caller.backup.nightlyStatus()).toEqual({
			state: "off",
			lastCopy: null,
			lastRunAt: null,
			missedAt: null,
			nextRunAt: null,
		});
	});

	it("gives the last copy's exact time, size and file, and nothing from inside it", async () => {
		await db.insert(auditLog).values({
			id: "run-1",
			action: NIGHTLY_COPY_ACTION,
			resourceType: "backup",
			resourceId: KEY,
			createdAt: RUN_AT,
			details: JSON.stringify({ ok: true, bytes: 48_213 }),
		});
		const uploaded = new Date("2026-12-10T03:00:04.512Z");
		head.mockResolvedValue({ size: 48_213, uploaded, customMetadata: { run: "run-1" } });
		expect(await caller.backup.nightlyStatus()).toEqual({
			state: "ok",
			lastCopy: { at: "2026-12-10T03:00:04.512Z", bytes: 48_213, key: KEY },
			lastRunAt: "2026-12-10T03:00:00.000Z",
			missedAt: null,
			nextRunAt: "2026-12-11T03:00:00.000Z",
		});
		expect(head).toHaveBeenCalledExactlyOnceWith(KEY);
	});

	it("waits for the first night after the deploy that brought nightly copies", async () => {
		bindings.env.CF_VERSION_METADATA = { timestamp: "2026-12-10T09:00:00Z" };
		expect(await caller.backup.nightlyStatus()).toMatchObject({
			state: "waiting",
			missedAt: null,
		});
	});

	it("says a night was missed, and a later deploy doesn't hide it", async () => {
		const missed = { state: "missed", missedAt: "2026-12-10T03:00:00.000Z", lastCopy: null };
		expect(await caller.backup.nightlyStatus()).toMatchObject(missed);
		bindings.env.CF_VERSION_METADATA = { timestamp: "2026-12-10T09:00:00Z" };
		expect(await caller.backup.nightlyStatus()).toMatchObject(missed);
		// What it keeps to know that, written once.
		expect((await db.select().from(auditLog)).map((row) => row.action)).toEqual([
			"backup.nightly-start",
		]);
	});

	it("says a run is going until it has a result", async () => {
		await db.insert(auditLog).values({
			id: "run-2",
			action: NIGHTLY_COPY_ACTION,
			resourceType: "backup",
			resourceId: KEY,
			createdAt: new Date(NOW.getTime() - 60_000),
		});
		expect(await caller.backup.nightlyStatus()).toMatchObject({ state: "running" });
	});

	it("is refused without a session, before the bucket is read", async () => {
		await expect(anonymous.backup.nightlyStatus()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		expect(head).not.toHaveBeenCalled();
	});

	it("is the only thing the backup router says about the nightly copy", () => {
		const names = Object.keys(appRouter._def.procedures).filter((name) =>
			/^backup\.|nightly/i.test(name),
		);
		expect(names.sort()).toEqual([
			"backup.export",
			"backup.import",
			"backup.importLinkStack",
			"backup.importLinks",
			"backup.nightlyStatus",
		]);
	});
});
