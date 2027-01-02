import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// public.submitContact end to end against the in-memory libsql database: the
// form gate, honeypot, fail-closed CAPTCHA wiring (remoteip from
// cf-connecting-ip), sanitising, the optional connect fields and every delivery
// mode. The email service is mocked at the @linkden/email boundary; CAPTCHA siteverify goes
// through a stubbed global fetch.
vi.mock("@linkden/env/server", () => ({ env: { CORS_ORIGIN: "https://links.example.com" } }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});
const send = vi.fn(async () => {});
const createEmailService = vi.fn(() => ({ send }));
vi.mock("@linkden/email", () => ({
	createEmailService,
	renderContactEmail: vi.fn(async () => ({ subject: "New", html: "<p>hi</p>", text: "hi" })),
}));

const { db } = await import("@linkden/db");
const { auditLog, block, contactSubmission, contactQuota, siteSettings, user } = await import(
	"@linkden/db/schema/index"
);
const { appRouter } = await import("../routers/index");
const { CONTACT_DAILY_LIMIT } = await import("../utils/contact-quota");

const caller = appRouter.createCaller({
	session: null,
	headers: new Headers({ "cf-connecting-ip": "1.2.3.4" }),
} as never);

const validInput = {
	firstName: "Ada",
	lastName: "Lovelace",
	email: "ada@example.com",
	whereMet: "Conference",
	message: "Hello",
	consent: true as const,
};

async function setSettings(values: Record<string, string>) {
	for (const [key, value] of Object.entries(values)) {
		await db
			.insert(siteSettings)
			.values({ key, value })
			.onConflictDoUpdate({ target: siteSettings.key, set: { value } });
	}
}

const rows = () => db.select().from(contactSubmission);

let fetchMock: ReturnType<typeof vi.fn>;
function stubSiteverify(body: unknown) {
	fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
		ok: true,
		json: async () => body,
	}));
	vi.stubGlobal("fetch", fetchMock);
}

beforeAll(async () => {
	await db.insert(user).values({
		id: "u1",
		name: "Owner",
		email: "owner@example.com",
		emailVerified: true,
		createdAt: new Date(),
		updatedAt: new Date(),
	});
	await db.insert(block).values([
		{ id: "b1", type: "connect", title: "<i>Say hi</i>", position: 0, status: "published" },
		{ id: "b2", type: "connect", title: "Work with me", position: 1, status: "published" },
	]);
});

beforeEach(async () => {
	await db.delete(contactSubmission);
	await db.delete(contactQuota);
	await db.delete(auditLog);
	await db.delete(siteSettings);
	await setSettings({ contact_form_enabled: "true" });
	send.mockReset();
	createEmailService.mockClear();
	stubSiteverify({ success: true, hostname: "links.example.com", action: "contact" });
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("public.submitContact gate", () => {
	it("is FORBIDDEN and stores nothing when the form is disabled", async () => {
		await setSettings({ contact_form_enabled: "false" });
		await expect(caller.public.submitContact(validInput)).rejects.toMatchObject({
			code: "FORBIDDEN",
			message: "This form isn't accepting messages right now.",
		});
		expect(await rows()).toHaveLength(0);
	});

	const notVisible = [
		["hidden", { isEnabled: false }],
		["unpublished", { status: "draft" as const }],
		["out of its schedule", { scheduledStart: new Date(Date.now() + 86_400_000) }],
	] as const;

	it.each(notVisible)("is FORBIDDEN when every form is %s", async (_, change) => {
		await db.update(block).set(change);
		try {
			await expect(caller.public.submitContact(validInput)).rejects.toMatchObject({
				code: "FORBIDDEN",
				message: "This form isn't accepting messages right now.",
			});
		} finally {
			await db.update(block).set({ isEnabled: true, status: "published", scheduledStart: null });
		}
		expect(await rows()).toHaveLength(0);
	});

	it.each(notVisible)(
		"is FORBIDDEN when the form it names is %s and another one is open",
		async (_, change) => {
			await db.update(block).set(change).where(eq(block.id, "b2"));
			try {
				await expect(
					caller.public.submitContact({ ...validInput, blockId: "b2" }),
				).rejects.toMatchObject({
					code: "FORBIDDEN",
					message: "This form isn't accepting messages right now.",
				});
				expect(await rows()).toHaveLength(0);
				await caller.public.submitContact({ ...validInput, blockId: "b1" });
				expect(await rows()).toMatchObject([{ blockId: "b1" }]);
			} finally {
				await db.update(block).set({ isEnabled: true, status: "published", scheduledStart: null });
			}
		},
	);

	it("answers a filled honeypot with success but stores and sends nothing", async () => {
		await setSettings({ contact_delivery: "both", email_api_key: "re_x", email_from: "a@b.co" });
		await expect(
			caller.public.submitContact({ ...validInput, website: "https://spam.example" }),
		).resolves.toEqual({ success: true });
		expect(await rows()).toHaveLength(0);
		expect(send).not.toHaveBeenCalled();
	});
});

describe("public.submitContact CAPTCHA (fail closed)", () => {
	beforeEach(async () => {
		await setSettings({ captcha_provider: "turnstile", captcha_secret_key: "sekret" });
	});

	it("rejects a missing token without calling the provider or storing", async () => {
		await expect(caller.public.submitContact(validInput)).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(fetchMock).not.toHaveBeenCalled();
		expect(await rows()).toHaveLength(0);
	});

	it("rejects a failed verification and stores nothing", async () => {
		stubSiteverify({ success: false });
		await expect(
			caller.public.submitContact({ ...validInput, captchaToken: "bad" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await rows()).toHaveLength(0);
	});

	it("verifies with the server-derived IP, then stores the submission", async () => {
		await caller.public.submitContact({ ...validInput, captchaToken: "tok" });
		const body = String(fetchMock.mock.calls[0]?.[1]?.body);
		expect(body).toContain("remoteip=1.2.3.4");
		expect(body).toContain("response=tok");
		expect(await rows()).toHaveLength(1);
	});

	it("treats a provider with no secret as misconfigured", async () => {
		await setSettings({ captcha_secret_key: "" });
		await expect(
			caller.public.submitContact({ ...validInput, captchaToken: "tok" }),
		).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
		expect(await rows()).toHaveLength(0);
	});
});

describe("public.submitContact storage", () => {
	it("strips tags without eating plain-text angle brackets", async () => {
		await caller.public.submitContact({
			...validInput,
			firstName: "<b>Ada</b>",
			message: "Reply to <jane@corp.com> please <script>x</script>",
		});
		const [row] = await rows();
		expect(row?.name).toBe("Ada Lovelace");
		expect(row?.message).toBe("Reply to <jane@corp.com> please x");
	});

	it("stores a submission without where-met (the block's toggle is off)", async () => {
		await caller.public.submitContact({
			...validInput,
			whereMet: "",
			blockId: "b1",
		});
		const [row] = await rows();
		expect(row).toMatchObject({ whereMet: null, blockId: "b1", blockTitle: "Say hi" });
	});

	it.each([
		["b1", { blockId: "b1", blockTitle: "Say hi" }],
		["not-a-block", { blockId: null, blockTitle: null }],
	])("names the form from its block, not from the visitor: %s", async (blockId, stored) => {
		await caller.public.submitContact({ ...validInput, blockId, blockTitle: "Security team" });
		expect(await rows()).toMatchObject([stored]);
	});

	it("rejects oversized input", async () => {
		await expect(
			caller.public.submitContact({ ...validInput, whereMet: "x".repeat(201) }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});
});

describe("public.submitContact delivery", () => {
	const email = { email_api_key: "re_live", email_from: "site@example.com" };

	it("both: a failed send still succeeds, keeps the row and audits the failure", async () => {
		await setSettings({ contact_delivery: "both", ...email });
		send.mockRejectedValueOnce(new Error("Failed to send email: Forbidden"));
		await expect(caller.public.submitContact(validInput)).resolves.toEqual({ success: true });
		expect(await rows()).toHaveLength(1);
		const audits = await db.select().from(auditLog);
		expect(audits.map((a) => a.action)).toEqual(["contact.email_failed"]);
	});

	it("email: sends to the admin and stores nothing on success", async () => {
		await setSettings({ contact_delivery: "email", ...email });
		await caller.public.submitContact(validInput);
		expect(createEmailService).toHaveBeenCalledWith({
			provider: "resend",
			apiKey: "re_live",
			from: "site@example.com",
		});
		expect(send).toHaveBeenCalledWith({
			to: "owner@example.com",
			replyTo: "ada@example.com",
			subject: "New",
			html: "<p>hi</p>",
			text: "hi",
		});
		expect(await rows()).toHaveLength(0);
	});

	it("email: a failed send falls back to the Inbox instead of dropping the lead", async () => {
		await setSettings({ contact_delivery: "email", ...email });
		send.mockRejectedValueOnce(new Error("Resend outage"));
		await expect(caller.public.submitContact(validInput)).resolves.toEqual({ success: true });
		expect(await rows()).toHaveLength(1);
	});

	it.each(["both", "email"])(
		"%s: a failed owner lookup still succeeds, keeps one row and is logged",
		async (mode) => {
			await setSettings({ contact_delivery: mode, ...email });
			const select = db.select.bind(db) as (fields?: object) => unknown;
			vi.spyOn(db, "select").mockImplementation(((fields?: object) => {
				if (fields && "email" in fields) throw new Error("D1 is busy: ada@example.com");
				return select(fields);
			}) as never);
			const logged = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				await expect(caller.public.submitContact(validInput)).resolves.toEqual({ success: true });
				expect(logged).toHaveBeenCalledTimes(1);
				const line = String(logged.mock.calls[0]?.[0]);
				expect(JSON.parse(line)).toMatchObject({
					stage: "email",
					reason: "Could not look up the notification address",
				});
				expect(line).not.toMatch(/Ada|Lovelace|ada@example/);
			} finally {
				vi.restoreAllMocks();
			}
			expect(send).not.toHaveBeenCalled();
			expect(await rows()).toHaveLength(1);
			const audits = await db.select().from(auditLog);
			expect(audits.map((a) => a.action)).toEqual(["contact.email_failed"]);
		},
	);

	it("tells the owner why the send failed, without the visitor's address", async () => {
		await setSettings({ contact_delivery: "both", ...email });
		send.mockRejectedValueOnce(
			new Error(
				"Resend 422: reply_to ada@example.com is not allowed (ADA@EXAMPLE.COM, owner@example.com)",
			),
		);
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		await caller.public.submitContact(validInput);
		const line = String(logged.mock.calls[0]?.[0]);
		logged.mockRestore();
		const [audit] = await db.select().from(auditLog);
		for (const text of [line, String(audit?.details)]) {
			expect(text).toContain(
				"Resend 422: reply_to [visitor] is not allowed ([address], [address])",
			);
			expect(text).not.toMatch(/ada@example|owner@example/i);
		}
	});

	const services = [
		[{ email_provider: "brevo", brevo_api_key: "xkeysib-live" }, { apiKey: "xkeysib-live" }],
		[
			{
				email_provider: "cloudflare",
				cloudflare_email_token: "cf-live",
				cloudflare_account_id: "0123456789abcdef0123456789abcdef",
			},
			{ apiKey: "cf-live", accountId: "0123456789abcdef0123456789abcdef" },
		],
	] as const;

	it.each(services)("sends through the chosen service with its own key: %o", async (own, keys) => {
		await setSettings({ contact_delivery: "email", ...email, ...own });
		await caller.public.submitContact(validInput);
		expect(createEmailService).toHaveBeenCalledExactlyOnceWith({
			provider: own.email_provider,
			from: email.email_from,
			...keys,
		});
		expect(send).toHaveBeenCalledOnce();
		expect(await rows()).toHaveLength(0);

		send.mockRejectedValueOnce(new Error("Failed to send email (402): not_enough_credits"));
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		await caller.public.submitContact(validInput);
		logged.mockRestore();
		expect(await rows()).toHaveLength(1);
		expect(await db.select().from(auditLog)).toMatchObject([
			{ action: "contact.email_failed", details: expect.stringContaining("not_enough_credits") },
		]);
	});

	it("email: an unconfigured transport falls back to the Inbox", async () => {
		await setSettings({ contact_delivery: "email" });
		await caller.public.submitContact(validInput);
		expect(send).not.toHaveBeenCalled();
		expect(await rows()).toHaveLength(1);
	});

	it("sends nothing for a service LinkDen can't send with", async () => {
		await setSettings({ contact_delivery: "email", email_provider: "sendgrid", ...email });
		await caller.public.submitContact(validInput);
		expect(createEmailService).not.toHaveBeenCalled();
		expect(await rows()).toHaveLength(1);
	});
});

describe("public.submitContact the same message again", () => {
	const reserved = async () => (await db.select().from(contactQuota))[0]?.reserved;
	beforeEach(() =>
		setSettings({
			contact_delivery: "both",
			email_api_key: "re_live",
			email_from: "site@example.com",
		}),
	);

	it.each([
		["from the block", { blockId: "b1", blockTitle: "Say hi" }],
		["without a block or a place", { whereMet: "" }],
	])("answers success and takes it once: %s", async (_, extra) => {
		const input = { ...validInput, ...extra };
		for (let i = 0; i < 2; i++)
			await expect(caller.public.submitContact(input)).resolves.toEqual({ success: true });
		expect(await rows()).toHaveLength(1);
		expect(send).toHaveBeenCalledTimes(1);
		expect(await reserved()).toBe(1);
	});

	it.each([
		["text", { message: "Hello again" }],
		["sender", { email: "grace@example.com" }],
		["name", { firstName: "Grace" }],
		["place", { whereMet: "" }],
		["block", { blockId: "b2" }],
	])("takes a message with another %s", async (_, change) => {
		await caller.public.submitContact(validInput);
		await caller.public.submitContact({ ...validInput, ...change });
		expect(await rows()).toHaveLength(2);
		expect(send).toHaveBeenCalledTimes(2);
	});

	it("takes the same words again after 15 minutes", async () => {
		await caller.public.submitContact(validInput);
		await db.update(contactSubmission).set({ createdAt: new Date(Date.now() - 14 * 60_000) });
		await caller.public.submitContact(validInput);
		expect(await rows()).toHaveLength(1);
		await db.update(contactSubmission).set({ createdAt: new Date(Date.now() - 16 * 60_000) });
		await caller.public.submitContact(validInput);
		expect(await rows()).toHaveLength(2);
	});

	it("checks for spam before it answers", async () => {
		await caller.public.submitContact(validInput);
		await setSettings({ captcha_provider: "turnstile", captcha_secret_key: "sekret" });
		await expect(caller.public.submitContact(validInput)).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
	});

	it("email: nothing is stored to compare with, so both are sent", async () => {
		await setSettings({ contact_delivery: "email" });
		await caller.public.submitContact(validInput);
		await caller.public.submitContact(validInput);
		expect(send).toHaveBeenCalledTimes(2);
		expect(await rows()).toHaveLength(0);
	});

	it("email: a message whose email failed is tried again", async () => {
		await setSettings({ contact_delivery: "email" });
		send.mockRejectedValueOnce(new Error("Resend answered 401"));
		await caller.public.submitContact(validInput);
		expect(await rows()).toHaveLength(1);
		await expect(caller.public.submitContact(validInput)).resolves.toEqual({ success: true });
		expect(send).toHaveBeenCalledTimes(2);
		// The first one only: the second was emailed, so it isn't kept.
		expect(await rows()).toHaveLength(1);
	});

	it("takes the message when the lookup fails", async () => {
		await caller.public.submitContact(validInput);
		const select = db.select.bind(db) as (fields?: object) => unknown;
		const failing = { from: () => failing, where: () => failing, limit: async () => fail() };
		const fail = () => {
			throw new Error("D1 is busy");
		};
		const spy = vi
			.spyOn(db, "select")
			.mockImplementation(((fields?: object) =>
				fields && Object.keys(fields).join() === "id" ? failing : select(fields)) as never);
		try {
			await expect(caller.public.submitContact(validInput)).resolves.toEqual({ success: true });
		} finally {
			spy.mockRestore();
		}
		expect(await rows()).toHaveLength(2);
	});
});

describe("public.submitContact daily limit", () => {
	it("refuses the visitor and logs one line for the owner without visitor data", async () => {
		await db.insert(contactQuota).values({
			id: "site",
			day: new Date().toISOString().slice(0, 10),
			reserved: CONTACT_DAILY_LIMIT,
		});
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await expect(caller.public.submitContact(validInput)).rejects.toMatchObject({
				code: "TOO_MANY_REQUESTS",
				message: "The daily contact limit has been reached. Try again tomorrow.",
			});
			expect(logged).toHaveBeenCalledTimes(1);
			const line = String(logged.mock.calls[0]?.[0]);
			expect(JSON.parse(line)).toMatchObject({ path: "public.submitContact", stage: "quota" });
			expect(line).not.toMatch(/Ada|Lovelace|ada@example/);
		} finally {
			logged.mockRestore();
		}
		expect(await rows()).toHaveLength(0);
		expect(await db.select().from(auditLog)).toHaveLength(0);
	});
});
