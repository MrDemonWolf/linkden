import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Read state, deleting, paging by the last message, one message, the daily limit
// and the alert a new message sends. Paging by offset, totals and the unread count live in packages/api/src/__tests__/forms.test.ts.
vi.mock("@linkden/env/server", () => ({ env: { CORS_ORIGIN: "https://links.example.com" } }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { auditLog, block, contactQuota, contactSubmission, siteSettings, user } = await import(
	"@linkden/db/schema/index"
);
const { CONTACT_DAILY_LIMIT } = await import("../../utils/contact-quota");
const { appRouter } = await import("../index");

const caller = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);
const anonymous = appRouter.createCaller({ session: null, headers: new Headers() } as never);

async function seed(count: number, { isRead = false, blockId = "form-a" } = {}) {
	const ids = Array.from({ length: count }, (_, i) => `${blockId}-${isRead ? "read" : "new"}-${i}`);
	for (const id of ids)
		await db
			.insert(contactSubmission)
			.values({ id, name: "N", email: "n@example.com", message: "m", isRead, blockId });
	return ids;
}

async function unread() {
	const rows = await db.select().from(contactSubmission);
	return rows
		.filter((row) => !row.isRead)
		.map((row) => row.id)
		.sort();
}

beforeEach(async () => {
	await db.delete(contactSubmission);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe("forms.setRead", () => {
	it("sets one message read, then unread again", async () => {
		const [first, second] = await seed(2);
		expect(await caller.forms.setRead({ ids: [first!], isRead: true })).toEqual({ success: true });
		expect(await unread()).toEqual([second]);
		await caller.forms.setRead({ ids: [first!], isRead: false });
		expect(await unread()).toEqual([first, second]);
	});

	it("sets 100 messages at once and leaves the rest alone", async () => {
		const ids = await seed(100);
		const [other] = await seed(1, { blockId: "form-b" });
		await caller.forms.setRead({ ids, isRead: true });
		expect(await unread()).toEqual([other]);
	});

	it("ignores ids that no longer exist", async () => {
		const [id] = await seed(1);
		await caller.forms.setRead({ ids: ["deleted", id!], isRead: true });
		expect(await unread()).toEqual([]);
	});

	it.each([0, 101])("refuses %i ids and changes nothing", async (count) => {
		const ids = await seed(count);
		await expect(caller.forms.setRead({ ids, isRead: true })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await unread()).toHaveLength(count);
	});

	it("is refused without a session", async () => {
		const ids = await seed(1);
		await expect(anonymous.forms.setRead({ ids, isRead: true })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
		expect(await unread()).toEqual(ids);
	});
});

describe("forms.markAllRead", () => {
	it("marks every message without input", async () => {
		await seed(2);
		await seed(1, { blockId: "form-b" });
		expect(await caller.forms.markAllRead()).toEqual({ success: true });
		expect(await unread()).toEqual([]);
	});

	it("marks only one form's messages with blockId", async () => {
		await seed(2);
		const other = await seed(2, { blockId: "form-b" });
		await caller.forms.markAllRead({ blockId: "form-a" });
		expect(await unread()).toEqual(other);
	});

	it("is refused without a session", async () => {
		const ids = await seed(1);
		for (const input of [undefined, { blockId: "form-a" }])
			await expect(anonymous.forms.markAllRead(input)).rejects.toMatchObject({
				code: "UNAUTHORIZED",
			});
		expect(await unread()).toEqual(ids);
	});
});

describe("forms.list before", () => {
	const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute));
	const id = (i: number) => `m-${String(i).padStart(2, "0")}`;
	/** 51 messages, one a minute, except that 1 and 2 (either side of page 1's end) tie. */
	async function seed51() {
		for (let i = 0; i < 51; i++)
			await db.insert(contactSubmission).values({
				id: id(i),
				name: "N",
				email: "n@example.com",
				message: "m",
				blockId: i === 0 ? "form-b" : "form-a",
				createdAt: at(i === 2 ? 1 : i),
			});
	}
	const cursor = (row: { id: string; createdAt: Date } | undefined) => ({
		id: row!.id,
		createdAt: row!.createdAt.toISOString(),
	});

	it("gives every message once when one is marked read between two pages", async () => {
		await seed51();
		const first = await caller.forms.list({ isRead: false, limit: 49 });
		// Newest first; the tie goes to the higher id, so the page ends inside it.
		expect(first.at(-1)?.id).toBe(id(2));
		await caller.forms.markRead({ id: id(50) });
		const second = await caller.forms.list({
			isRead: false,
			limit: 49,
			before: cursor(first.at(-1)),
		});
		expect(second.map((row) => row.id)).toEqual([id(1), id(0)]);
		// An offset loses one here.
		const byOffset = await caller.forms.list({ isRead: false, limit: 49, offset: 49 });
		expect(byOffset.map((row) => row.id)).toEqual([id(0)]);
	});

	it("applies the filters, and needs no such message", async () => {
		await seed51();
		const [last] = await caller.forms.list({ limit: 1, offset: 48 });
		await caller.forms.delete({ id: last!.id });
		expect(
			(await caller.forms.list({ blockId: "form-a", before: cursor(last) })).map((r) => r.id),
		).toEqual([id(1)]);
	});

	it("still pages by offset, and refuses a time it can't read", async () => {
		await seed51();
		const page = await caller.forms.list({ limit: 50, offset: 50 });
		expect(page.map((row) => row.id)).toEqual([id(0)]);
		await expect(
			caller.forms.list({ before: { createdAt: "yesterday", id: "x" } }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});
});

describe("forms.get", () => {
	it("returns the message, or null when it is gone", async () => {
		const [wanted] = await seed(2);
		expect(await caller.forms.get({ id: wanted! })).toMatchObject({ id: wanted, message: "m" });
		expect(await caller.forms.get({ id: "gone" })).toBeNull();
	});

	it("is refused without a session, and for an id over 100 characters", async () => {
		await expect(anonymous.forms.get({ id: "x" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(caller.forms.get({ id: "x".repeat(101) })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await caller.forms.get({ id: "x".repeat(100) })).toBeNull();
	});
});

describe("forms.quota", () => {
	it("answers the owner only, with the limit the form enforces", async () => {
		await db.delete(contactQuota);
		const day = new Date().toISOString().slice(0, 10);
		await db.insert(contactQuota).values({ id: "site", day, reserved: CONTACT_DAILY_LIMIT });
		const quota = await caller.forms.quota();
		expect(quota).toMatchObject({ limit: CONTACT_DAILY_LIMIT, reached: true });
		expect(quota.resetsAt).toMatch(/T00:00:00\.000Z$/);
		await expect(anonymous.forms.quota()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
	});
});

describe("forms.markRead, markUnread and delete", () => {
	beforeEach(async () => {
		await db.delete(auditLog);
	});

	it("changes one message's read state", async () => {
		const [first, second] = await seed(2);
		await caller.forms.markRead({ id: first! });
		expect(await unread()).toEqual([second]);
		await caller.forms.markUnread({ id: first! });
		expect(await unread()).toEqual([first, second]);
	});

	it("deletes one message and records it", async () => {
		const [first, second] = await seed(2);
		await caller.forms.delete({ id: first! });
		expect(await unread()).toEqual([second]);
		expect(await db.select().from(auditLog)).toMatchObject([
			{ action: "contact.delete", resourceId: first },
		]);
	});

	it("deletes a selection of up to 100 and records how many", async () => {
		const [first, second, third] = await seed(3);
		await caller.forms.deleteMultiple({ ids: [first!, third!] });
		expect(await unread()).toEqual([second]);
		expect(await db.select().from(auditLog)).toMatchObject([
			{ action: "contact.deleteMultiple", details: '{"count":2}' },
		]);
		await caller.forms.deleteMultiple({ ids: await seed(100, { blockId: "form-b" }) });
		expect(await unread()).toEqual([second]);
	});

	it("records only messages that were there", async () => {
		const [id] = await seed(1);
		await caller.forms.delete({ id: "gone" });
		await caller.forms.deleteMultiple({ ids: ["gone"] });
		expect(await db.select().from(auditLog)).toEqual([]);
		await caller.forms.deleteMultiple({ ids: [id!, "gone"] });
		expect(await db.select().from(auditLog)).toMatchObject([{ details: '{"count":1}' }]);
	});

	it.each([0, 101])("refuses to delete %i at once", async (count) => {
		const [id] = await seed(1);
		const ids = Array.from({ length: count }, (_, i) => (i === 0 ? id! : `x-${i}`));
		await expect(caller.forms.deleteMultiple({ ids })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await unread()).toEqual([id]);
	});
});

describe("new message alert", () => {
	it("says who wrote and which page it came from", async () => {
		await db.delete(contactQuota);
		await db.insert(user).values({ id: "u1", name: "Owner", email: "owner@example.com" });
		await db.insert(block).values({ id: "form", type: "connect", position: 0 });
		await db.insert(siteSettings).values([
			{ key: "contact_form_enabled", value: "true" },
			{ key: "contact_delivery", value: "email" },
			{ key: "email_api_key", value: "re_test" },
			{ key: "email_from", value: "site@example.com" },
		]);
		const request = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
		vi.stubGlobal("fetch", request);
		await anonymous.public.submitContact({
			firstName: "Ada\r\nBcc: x@example.com",
			lastName: "Lovelace",
			email: "ada@example.com",
			message: "Hello",
			consent: true,
		});
		const sent = JSON.parse(String(request.mock.calls[0]?.[1].body));
		expect(sent.subject).toBe("Ada Bcc: x@example.com Lovelace sent you a message");
		expect(sent.html).toContain("links.example.com");
		expect(sent.text).toContain("Hello");
		expect(sent.text.split("\n")[0]).toBe(sent.subject);
		expect(sent.reply_to).toBe("ada@example.com");
	});
});
