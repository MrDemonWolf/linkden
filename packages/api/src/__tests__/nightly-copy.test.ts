// @vitest-environment node

import { auditLog, user } from "@linkden/db/schema/index";
import { createTestDb, type TestDb } from "@linkden/db/testing";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
	keepNightlyStart,
	NIGHTLY_COPY_ACTION,
	type NightlyCopyBucket,
	nightlyCopyKey,
	readNightlyCopyStatus,
	TOO_LARGE,
} from "../utils/nightly-copy";

type StoredFile = NonNullable<Awaited<ReturnType<NightlyCopyBucket["head"]>>>;

let db: TestDb;
let files: Map<string, StoredFile>;
const bucket: NightlyCopyBucket = { head: async (key) => files.get(key) ?? null };

/** `status("12-24T04:00:00Z")` reads the state at that moment of 2026. */
const at = (time: string) => new Date(`2026-${time}`);
const status = (time: string, deployedAt?: string) =>
	readNightlyCopyStatus(db, bucket, at(time), deployedAt);

async function addAccount(createdAt: Date) {
	await db
		.insert(user)
		.values({ id: "u1", name: "A", email: "a@b.co", emailVerified: true, createdAt });
}
async function addRun(id: string, time: string, result: unknown = null) {
	await db.insert(auditLog).values({
		id,
		action: NIGHTLY_COPY_ACTION,
		resourceId: nightlyCopyKey(at(time)),
		details: result === null || typeof result === "string" ? result : JSON.stringify(result),
		createdAt: at(time),
	});
}
function addFile(run: string | null, time: string, size = 2048) {
	files.set(nightlyCopyKey(at(time)), {
		size,
		uploaded: at(time),
		...(run === null ? {} : { customMetadata: { run } }),
	});
}

/** The rows that keep when nightly copies began. */
const starts = () => db.select().from(auditLog).where(eq(auditLog.action, "backup.nightly-start"));

/** December 23: a good run and its file. */
async function goodNight() {
	await addRun("run-23", "12-23T03:00:02Z", { ok: true });
	addFile("run-23", "12-23T03:00:05Z", 1000);
}
const copy23 = { at: "2026-12-23T03:00:05.000Z", bytes: 1000, key: "d1/2026-12-23.sql" };

beforeEach(async () => {
	({ db } = await createTestDb());
	files = new Map();
});

describe("readNightlyCopyStatus", () => {
	it("no bucket is off, with every other field null", async () => {
		expect(await readNightlyCopyStatus(db, undefined, at("12-24T12:00:00Z"))).toEqual({
			state: "off",
			lastCopy: null,
			lastRunAt: null,
			missedAt: null,
			nextRunAt: null,
		});
	});

	describe("before the first run", () => {
		const deployed = "2026-12-24T10:00:00Z";

		it("an old account waits for the first full night after the deploy", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			expect(await status("12-24T12:00:00Z", deployed)).toEqual({
				state: "waiting",
				lastCopy: null,
				lastRunAt: null,
				missedAt: null,
				nextRunAt: "2026-12-25T03:00:00.000Z",
			});
			expect((await status("12-25T03:59:59Z", deployed)).state).toBe("waiting");
			expect(await status("12-25T04:00:00Z", deployed)).toMatchObject({
				state: "missed",
				missedAt: "2026-12-25T03:00:00.000Z",
			});
		});

		it("an old account with no deploy time has missed a run", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			expect((await status("12-24T12:00:00Z")).state).toBe("missed");
		});

		it("an account made an hour ago waits, with no deploy time", async () => {
			await addAccount(at("12-24T03:30:00Z"));
			expect((await status("12-24T04:30:00Z")).state).toBe("waiting");
		});

		it("a site without an account waits, and nothing is written", async () => {
			expect((await status("12-24T12:00:00Z", deployed)).state).toBe("waiting");
			expect(await db.select().from(auditLog)).toEqual([]);
		});

		it("a deploy never hides a missed first run", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			expect((await status("12-24T10:05:00Z", deployed)).state).toBe("waiting");
			expect(await status("12-25T12:00:00Z", "2026-12-25T03:30:00Z")).toMatchObject({
				state: "missed",
				missedAt: "2026-12-25T03:00:00.000Z",
			});
			expect((await starts()).map((row) => row.createdAt)).toEqual([new Date(deployed)]);
		});

		it("a deploy before the first look never hides a missed night", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			await keepNightlyStart(db, at("12-21T10:05:00Z"), "2026-12-21T10:00:00Z");
			await keepNightlyStart(db, at("12-22T09:05:00Z"), "2026-12-22T09:00:00Z");
			expect(await status("12-22T12:00:00Z", "2026-12-22T09:00:00Z")).toMatchObject({
				state: "missed",
				missedAt: "2026-12-22T03:00:00.000Z",
			});
			expect((await starts()).map((row) => row.createdAt)).toEqual([at("12-21T10:00:00Z")]);
		});

		it("keeps no start for a site with a run or without an account", async () => {
			await keepNightlyStart(db, at("12-24T12:00:00Z"), deployed);
			expect(await starts()).toEqual([]);
			await addAccount(at("01-01T00:00:00Z"));
			await goodNight();
			await keepNightlyStart(db, at("12-24T12:00:00Z"), deployed);
			expect(await starts()).toEqual([]);
		});

		it("two first looks at once keep one start", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			const looks = await Promise.all([
				status("12-24T12:00:00Z", deployed),
				status("12-24T12:00:00Z", deployed),
			]);
			expect(looks.map((look) => look.state)).toEqual(["waiting", "waiting"]);
			expect(await starts()).toHaveLength(1);
		});

		it.each([
			["2026-12-21T10:00:00Z", "2026-12-22T09:00:00Z"],
			["2026-12-22T09:00:00Z", "2026-12-21T10:00:00Z"],
		])("two first looks from two deploys give one answer (%s, %s)", async (first, second) => {
			await addAccount(at("01-01T00:00:00Z"));
			const looks = await Promise.all([
				status("12-22T12:00:00Z", first),
				status("12-22T12:00:00Z", second),
			]);
			const kept = await starts();
			expect(kept).toHaveLength(1);
			// Either deploy may write the row. Both answers follow the one that did.
			const state =
				kept[0]?.createdAt.getTime() === at("12-21T10:00:00Z").getTime() ? "missed" : "waiting";
			expect(looks.map((look) => look.state)).toEqual([state, state]);
		});

		it("the first deploy just before the hour counts", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			expect((await status("12-24T03:30:00Z", "2026-12-24T02:30:00Z")).state).toBe("waiting");
			expect((await status("12-24T04:00:00Z", "2026-12-24T02:30:00Z")).state).toBe("missed");
		});
	});

	it("a run with its file is ok until an hour after the next due run", async () => {
		await addAccount(at("01-01T00:00:00Z"));
		await goodNight();
		expect(await status("12-23T03:00:10Z")).toEqual({
			state: "ok",
			lastCopy: copy23,
			lastRunAt: "2026-12-23T03:00:02.000Z",
			missedAt: null,
			nextRunAt: "2026-12-24T03:00:00.000Z",
		});
		expect((await status("12-24T03:59:59Z")).state).toBe("ok");
		expect(await status("12-24T04:00:00Z")).toMatchObject({
			state: "missed",
			missedAt: "2026-12-24T03:00:00.000Z",
			lastCopy: copy23,
		});
	});

	it("nights without a run stay missed, whatever is deployed since", async () => {
		await addAccount(at("01-01T00:00:00Z"));
		await goodNight();
		for (const deployedAt of [undefined, "2026-12-26T11:00:00Z"]) {
			expect(await status("12-26T12:00:00Z", deployedAt)).toMatchObject({
				state: "missed",
				missedAt: "2026-12-26T03:00:00.000Z",
				lastCopy: copy23,
			});
		}
	});

	it("a deploy never hides a missed night", async () => {
		await addAccount(at("01-01T00:00:00Z"));
		await goodNight();
		for (const day of ["24", "25", "26"]) {
			for (const deployed of ["01:00", "03:30"]) {
				expect(await status(`12-${day}T04:00:00Z`, `2026-12-${day}T${deployed}:00Z`)).toMatchObject(
					{ state: "missed", missedAt: `2026-12-${day}T03:00:00.000Z` },
				);
			}
		}
		expect(await starts()).toEqual([]);
	});

	describe("a run without a result", () => {
		it.each([
			["was ok", { ok: true }, true],
			["failed", { ok: false }, false],
			["was too large", { ok: false, reason: TOO_LARGE }, false],
			["lost its file", { ok: true }, false],
		])(
			"is running for 15 minutes when the run before it %s, then failed",
			async (_name, result, hasFile) => {
				await addAccount(at("01-01T00:00:00Z"));
				await addRun("run-22", "12-22T03:00:00Z", { ok: true });
				addFile("run-22", "12-22T03:00:05Z");
				await addRun("run-23", "12-23T03:00:02Z", result);
				if (hasFile) addFile("run-23", "12-23T03:00:05Z");
				await addRun("run-24", "12-24T03:00:00Z");
				const key = hasFile ? "d1/2026-12-23.sql" : "d1/2026-12-22.sql";
				expect(await status("12-24T03:05:00Z")).toMatchObject({
					state: "running",
					lastCopy: { key },
					lastRunAt: "2026-12-24T03:00:00.000Z",
					missedAt: null,
				});
				expect(await status("12-24T03:16:00Z")).toMatchObject({
					state: "failed",
					lastCopy: { key },
				});
			},
		);

		it("is running after nights without a run, and ok once its file is there", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			await addRun("run-20", "12-20T03:00:00Z", { ok: true });
			addFile("run-20", "12-20T03:00:05Z");
			await addRun("run-24", "12-24T03:00:00Z");
			expect(await status("12-24T03:05:00Z")).toMatchObject({
				state: "running",
				missedAt: null,
				lastCopy: { key: "d1/2026-12-20.sql" },
				lastRunAt: "2026-12-24T03:00:00.000Z",
			});
			addFile("run-24", "12-24T03:00:05Z");
			expect(await status("12-24T03:05:00Z")).toMatchObject({ state: "ok", missedAt: null });
		});

		it("is running when it is the first run, also on a site that missed earlier nights", async () => {
			await addAccount(at("01-01T00:00:00Z"));
			expect((await status("12-23T12:00:00Z")).state).toBe("missed");
			await addRun("run-24", "12-24T03:00:00Z");
			expect(await status("12-24T03:05:00Z")).toMatchObject({
				state: "running",
				missedAt: null,
				lastCopy: null,
			});
			expect((await status("12-24T03:16:00Z")).state).toBe("failed");
		});

		it("is ok when only the result row was lost and the file has the run's id", async () => {
			await addRun("run-24", "12-24T03:00:00Z");
			addFile("run-24", "12-24T03:00:05Z");
			expect((await status("12-24T03:16:00Z")).state).toBe("ok");
		});
	});

	it("is ok when the run says failed but its own file is there", async () => {
		await addRun("run-24", "12-24T03:00:00Z", { ok: false });
		addFile("run-24", "12-24T03:00:05Z");
		expect(await status("12-24T12:00:00Z")).toMatchObject({
			state: "ok",
			lastCopy: { key: "d1/2026-12-24.sql" },
		});
	});

	it.each([
		["the first one's", "run-a"],
		["the second one's", "run-b"],
	])("a night with two runs is ok when either one's file is there (%s)", async (_name, owner) => {
		await addRun("run-a", "12-24T03:00:00Z", { ok: true });
		await addRun("run-b", "12-24T03:00:00Z", { ok: true });
		addFile(owner, "12-24T03:00:05Z");
		expect(await status("12-24T12:00:00Z")).toMatchObject({
			state: "ok",
			lastCopy: { key: "d1/2026-12-24.sql" },
		});
	});

	it("a second run that fails doesn't hide that night's copy", async () => {
		await addRun("run-a", "12-24T03:00:00Z", { ok: true });
		addFile("run-a", "12-24T03:00:05Z");
		await addRun("run-b", "12-24T03:00:02Z", { ok: false });
		expect((await status("12-24T12:00:00Z")).state).toBe("ok");
	});

	it.each([
		["failed", { ok: false }],
		["too-large", { ok: false, reason: TOO_LARGE }],
		["failed", "not json"],
	])("is %s for the result %j, with the older copy", async (state, result) => {
		await goodNight();
		await addRun("run-24", "12-24T03:00:00Z", result);
		expect(await status("12-24T12:00:00Z")).toMatchObject({ state, lastCopy: copy23 });
	});

	it("a copy made by hand never hides a failure", async () => {
		await addRun("failed", "12-24T03:00:00Z", { ok: false });
		addFile(null, "12-24T09:00:00Z");
		expect(await status("12-24T12:00:00Z")).toMatchObject({ state: "failed", lastCopy: null });
	});

	it.each([
		["no run id", null, 2048],
		["another run's id", "someone-else", 2048],
		["the right id but no bytes", "run-24", 0],
	])("a file with %s never stands in for a failed or cut-off run", async (_name, run, size) => {
		addFile(run, "12-24T09:00:00Z", size);
		for (const result of [null, { ok: false }]) {
			await db.delete(auditLog);
			await addRun("run-24", "12-24T03:00:00Z", result);
			expect(await status("12-24T12:00:00Z")).toMatchObject({ state: "failed", lastCopy: null });
		}
	});

	it("a good run whose file was removed is gone, with the next older copy if there is one", async () => {
		await addRun("run-24", "12-24T03:00:00Z", { ok: true });
		expect(await status("12-24T12:00:00Z")).toMatchObject({ state: "gone", lastCopy: null });
		await goodNight();
		expect(await status("12-24T12:00:00Z")).toMatchObject({ state: "gone", lastCopy: copy23 });
	});

	it("a good run whose file was replaced by one without its id is gone", async () => {
		await addRun("run-24", "12-24T03:00:00Z", { ok: true });
		addFile(null, "12-24T09:00:00Z");
		expect(await status("12-24T12:00:00Z")).toMatchObject({ state: "gone", lastCopy: null });
		await goodNight();
		expect(await status("12-24T12:00:00Z")).toMatchObject({ state: "gone", lastCopy: copy23 });
	});

	it("names the file after the UTC date, whatever the owner's time zone", async () => {
		// 9 PM on December 23 in Chicago.
		await addRun("run-24", "12-23T21:00:00-06:00", { ok: true });
		addFile("run-24", "12-23T21:00:05-06:00");
		expect((await status("12-24T12:00:00Z")).lastCopy?.key).toBe("d1/2026-12-24.sql");
	});

	it("the next run is today before the hour and tomorrow from the hour on", async () => {
		expect((await status("12-24T02:59:00Z")).nextRunAt).toBe("2026-12-24T03:00:00.000Z");
		expect((await status("12-24T03:00:00Z")).nextRunAt).toBe("2026-12-25T03:00:00.000Z");
	});

	it("rejects when the bucket can't be read", async () => {
		await addRun("run-24", "12-24T03:00:00Z", { ok: true });
		const broken: NightlyCopyBucket = {
			head: async () => {
				throw new Error("R2 unavailable");
			},
		};
		await expect(readNightlyCopyStatus(db, broken, at("12-24T12:00:00Z"))).rejects.toThrow(
			"R2 unavailable",
		);
	});
});
