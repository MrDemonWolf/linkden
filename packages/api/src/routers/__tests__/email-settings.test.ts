import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Switching the email service and the test email, with a fake fetch: no service is called.
const { env } = vi.hoisted(() => ({
	env: { CORS_ORIGIN: "https://links.example.com" } as {
		CORS_ORIGIN: string;
		EMAIL?: { send: (sent: unknown) => Promise<unknown> };
	},
}));
vi.mock("@linkden/env/server", () => ({ env }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	return { db: (await createTestDb()).db };
});

const { db } = await import("@linkden/db");
const { auditLog, siteSettings } = await import("@linkden/db/schema/index");
const { SECRET_MASK } = await import("@linkden/validators/settings-registry");
const { buildSettingsMap } = await import("../../utils/settings");
const { appRouter } = await import("../index");
const admin = appRouter.createCaller({
	session: { user: { id: "u1", email: "rowan@example.com" } },
	headers: new Headers(),
} as never);

const email_from = "site@example.com";
const RESEND = { email_api_key: "re_planted", email_from };
const BREVO = { email_provider: "brevo", brevo_api_key: "xkeysib-planted" };
const CLOUDFLARE = { email_provider: "cloudflare" };
type Settings = Partial<Record<keyof typeof RESEND | keyof typeof BREVO, string>>;

const entries = (settings: Settings) =>
	Object.entries(settings).map(([key, value]) => ({ key: key as keyof Settings, value }));
const seed = (settings: Settings) => db.insert(siteSettings).values(entries(settings));
const save = (settings: Settings) => admin.settings.updateBulk(entries(settings));

beforeEach(async () => {
	await db.delete(siteSettings);
	await db.delete(auditLog);
});
afterEach(() => vi.unstubAllGlobals());

describe("switching the email service", () => {
	const PASTE_RESEND = {
		code: "BAD_REQUEST",
		message: "Paste your Resend API key. LinkDen can't send email without it.",
	};

	it.each<[string, Settings, Settings, string]>([
		[
			"Brevo without a key",
			RESEND,
			{ email_provider: "brevo" },
			"Paste your Brevo API key. LinkDen can't send email without it.",
		],
		[
			"Brevo with its key cleared",
			{ ...RESEND, brevo_api_key: "xkeysib-old" },
			{ email_provider: "brevo", brevo_api_key: "" },
			"Paste your Brevo API key. LinkDen can't send email without it.",
		],
		[
			"Brevo with only spaces for a key",
			RESEND,
			{ email_provider: "brevo", brevo_api_key: "   " },
			"Paste your Brevo API key. LinkDen can't send email without it.",
		],
		[
			"Cloudflare without a from address",
			{ email_api_key: "re_planted" },
			CLOUDFLARE,
			"Enter a from address. Email can't be sent without one.",
		],
		[
			"Resend without a key, from Brevo",
			{ ...BREVO, email_from },
			{ email_provider: "resend" },
			"Paste your Resend API key. LinkDen can't send email without it.",
		],
		["no from address", {}, BREVO, "Enter a from address. Email can't be sent without one."],
	])("refuses %s, and saves nothing", async (_name, stored, change, message) => {
		if (Object.keys(stored).length) await seed(stored);
		await expect(save(change)).rejects.toMatchObject({ code: "BAD_REQUEST", message });
		expect(await buildSettingsMap()).toEqual(stored);
	});

	it("refuses it one setting at a time too", async () => {
		await seed(RESEND);
		await expect(
			admin.settings.update({ key: "email_provider", value: "brevo" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		await admin.settings.update({ key: "brevo_api_key", value: "xkeysib-planted" });
		await admin.settings.update({ key: "email_provider", value: "brevo" });
		expect(await buildSettingsMap()).toEqual({ ...RESEND, ...BREVO });
	});

	it("switches to Cloudflare with only a from address, and back with a key pasted again", async () => {
		await seed(RESEND);
		await save(CLOUDFLARE);
		await save({ email_provider: "resend", email_api_key: "re_again" });
		expect(await buildSettingsMap()).toEqual({
			email_from,
			email_provider: "resend",
			email_api_key: "re_again",
		});
	});

	// The key of a service LinkDen no longer supports can be in Resend's setting.
	it.each(["sendgrid", "smtp", "mailgun", "none", "resend"])(
		"never takes the key saved under %s for Resend after a switch to Brevo",
		async (old) => {
			await seed({ email_provider: old, email_api_key: "old-secret", email_from });
			await save(BREVO);
			const stored = await buildSettingsMap();
			for (const email_provider of ["resend", ""]) {
				await expect(save({ email_provider })).rejects.toMatchObject(PASTE_RESEND);
				await expect(save({ email_provider, email_api_key: SECRET_MASK })).rejects.toMatchObject(
					PASTE_RESEND,
				);
				await expect(
					admin.settings.update({ key: "email_provider", value: email_provider }),
				).rejects.toMatchObject(PASTE_RESEND);
			}
			expect(await buildSettingsMap()).toEqual(stored);
			await save({ email_provider: "resend", email_api_key: "re_new" });
			expect(await buildSettingsMap()).toMatchObject({
				email_provider: "resend",
				email_api_key: "re_new",
			});
		},
	);

	it("never ends with Resend beside another service's key when two saves overlap", async () => {
		const resend = { email_provider: "resend" };
		const legacy = { email_provider: "smtp", email_api_key: "legacy-key" };
		for (const stored of [RESEND, { ...RESEND, ...resend }, { ...RESEND, ...BREVO }]) {
			for (const sends of [
				[() => save(legacy), () => save(resend)],
				[() => save(resend), () => save(legacy)],
				[
					() => save(legacy),
					() => admin.settings.update({ key: "email_provider", value: "resend" }),
				],
			]) {
				await db.delete(siteSettings);
				await seed(stored);
				const results = await Promise.allSettled(sends.map((send) => send()));
				expect(results.find(({ status }) => status === "rejected")).toMatchObject({
					reason: PASTE_RESEND,
				});
				expect(await buildSettingsMap()).toMatchObject(legacy);
			}
			// With its key in the same save, the two values always belong together.
			await Promise.all([save(legacy), save({ ...resend, email_api_key: "re_new" })]);
			const { email_provider, email_api_key } = await buildSettingsMap();
			expect([
				["smtp", "legacy-key"],
				["resend", "re_new"],
			]).toContainEqual([email_provider, email_api_key]);
		}
	});

	it("takes the other settings of a saved Resend without its key", async () => {
		for (const provider of [{}, { email_provider: "resend" }]) {
			await db.delete(siteSettings);
			await seed({ ...RESEND, ...provider });
			await save({ email_from: "new@example.com" });
			await save({ email_api_key: "re_new" });
			await admin.settings.update({ key: "email_from", value: "last@example.com" });
			expect(await buildSettingsMap()).toEqual({
				...provider,
				email_api_key: "re_new",
				email_from: "last@example.com",
			});
		}
	});

	it("still lets an owner clear the key of the saved service, or save a name that never sends", async () => {
		await seed(RESEND);
		// Unset means Resend, so this is no switch. An empty key can't be another service's.
		await save({ email_provider: "resend", email_api_key: "" });
		await save({ email_provider: "none" });
		expect(await buildSettingsMap()).toMatchObject({ email_provider: "none", email_api_key: "" });
	});
});

describe("settings.sendTestEmail", () => {
	function answerWith(status: number, body: unknown = {}) {
		const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
			Response.json(body, { status }),
		);
		vi.stubGlobal("fetch", fetchMock);
		return fetchMock;
	}

	it.each([
		["api.resend.com", RESEND],
		["api.brevo.com", { email_from, ...BREVO }],
	] as [string, Settings][])(
		"sends through the saved service, to the signed-in address only: %s",
		async (host, settings) => {
			await seed(settings);
			const fetchMock = answerWith(200);
			// A caller that names someone else is not heard.
			const call = admin.settings.sendTestEmail as (input?: unknown) => Promise<unknown>;
			expect(await call({ to: "ada@example.com" })).toEqual({
				result: "sent",
				message: "Sent to rowan@example.com. Check your inbox and spam folder.",
			});
			expect(fetchMock).toHaveBeenCalledOnce();
			const [url, init] = fetchMock.mock.calls[0] ?? [];
			expect(new URL(String(url)).host).toBe(host);
			expect(init?.body).toContain("rowan@example.com");
			expect(init?.body).not.toContain("ada@example.com");
			expect(await db.select().from(auditLog)).toMatchObject([
				{ action: "settings.test_email", details: null },
			]);
		},
	);

	const LIMIT = "Your email service's limit is reached. Try again later.";
	it.each([
		["resend", 401, "Resend refused the key. Paste a new one."],
		["resend", 400, "Resend refused the key or the from address. Check both in Resend."],
		["resend", 403, "Resend refused the key or the from address. Check both in Resend."],
		["resend", 429, LIMIT],
		["resend", 422, "Resend refused the email. Check the from address and the key in Resend."],
		["resend", 500, "Resend couldn't send the email. Try again later."],
		["brevo", 401, "Brevo refused the key or blocked LinkDen's IP address. Check both in Brevo."],
		["brevo", 402, "Brevo hasn't approved your account, or it is out of credits."],
		["brevo", 429, LIMIT],
		["brevo", 400, "Brevo refused the email. Check the from address and the key in Brevo."],
		["brevo", 403, "Brevo refused the email. Check the from address and the key in Brevo."],
		["brevo", 503, "Brevo couldn't send the email. Try again later."],
	] as const)("answers a %s %i in fixed words", async (provider, status, message) => {
		await seed({ ...RESEND, ...BREVO, email_provider: provider });
		const raw = `RAW re_planted xkeysib-planted rowan@example.com`;
		answerWith(status, { code: raw, message: raw });
		expect(await admin.settings.sendTestEmail()).toEqual({ result: "failed", message });
		const [audit] = await db.select().from(auditLog);
		expect(audit?.action).toBe("settings.test_email_failed");
		expect(audit?.details).toContain(`(${status})`);
		expect(audit?.details).not.toMatch(/RAW|planted|rowan@/);
	});

	describe("through Cloudflare", () => {
		const failed = (message: string) => ({ result: "failed", message });
		const audits = () => db.select().from(auditLog);
		const send = vi.fn(async (_sent: unknown) => {});
		beforeEach(async () => {
			send.mockReset();
			env.EMAIL = { send };
			vi.stubGlobal("fetch", vi.fn());
			await seed({ ...RESEND, ...BREVO, ...CLOUDFLARE });
		});
		afterEach(() => {
			expect(fetch).not.toHaveBeenCalled();
			env.CORS_ORIGIN = "https://links.example.com";
			delete env.EMAIL;
		});

		it("sends to the signed-in address only", async () => {
			const call = admin.settings.sendTestEmail as (input?: unknown) => Promise<unknown>;
			expect(await call({ to: "ada@example.com", from: "ada@example.com" })).toEqual({
				result: "sent",
				message: "Sent to rowan@example.com. Check your inbox and spam folder.",
			});
			expect(send).toHaveBeenCalledExactlyOnceWith({
				from: email_from,
				to: "rowan@example.com",
				subject: "Test email from LinkDen",
				html: expect.any(String),
				text: expect.any(String),
			});
			expect(await audits()).toMatchObject([{ action: "settings.test_email", details: null }]);
		});

		const DOMAIN =
			"Cloudflare can't send from this address yet. Add its domain under Email Sending, in the Cloudflare account LinkDen runs on.";
		const GENERAL = "Cloudflare couldn't send the email. Try again later.";
		it.each([
			["E_SENDER_DOMAIN_NOT_CONFIGURED", DOMAIN],
			["E_SENDER_DOMAIN_NOT_AVAILABLE", DOMAIN],
			["E_RECIPIENT_NOT_ALLOWED", DOMAIN],
			[
				"E_EMAIL_SENDING_NOT_READY",
				"Cloudflare is still setting up your domain. This can take up to 24 hours. Try again later.",
			],
			[
				"E_RECIPIENT_PLAN_RESTRICTED",
				"On the Workers Free plan, Cloudflare sends only to addresses you verified there. Verify the address you sign in with.",
			],
			["E_DAILY_LIMIT_EXCEEDED", LIMIT],
			["E_RATE_LIMIT_EXCEEDED", LIMIT],
			[
				"E_RECIPIENT_SUPPRESSED",
				"Cloudflare has blocked your sign-in address or the from address, often after an email bounced. Check the suppression list in Cloudflare.",
			],
			[
				"E_DELIVERY_FAILED",
				"The mail service of your sign-in address refused the email. Check that address.",
			],
			[
				"E_VALIDATION_ERROR",
				"Cloudflare refused an address. Check the from address and the address you sign in with.",
			],
			[
				"E_ACCOUNT_SUSPENDED",
				"Cloudflare has paused email for your account. Look for a message in Cloudflare.",
			],
			["E_INTERNAL_SERVER_ERROR", GENERAL],
			[undefined, GENERAL],
		])("answers %s in fixed words, and keeps Cloudflare's own to itself", async (code, message) => {
			const logged = vi.spyOn(console, "error").mockImplementation(() => {});
			send.mockRejectedValue(
				Object.assign(new Error("RAW rowan@example.com bounced"), code && { code }),
			);
			expect(await admin.settings.sendTestEmail()).toEqual(failed(message));
			expect(await audits()).toMatchObject([
				{
					action: "settings.test_email_failed",
					details: JSON.stringify({ reason: `Failed to send email: ${code ?? "no reason given"}` }),
				},
			]);
			expect(JSON.stringify(logged.mock.calls)).not.toMatch(/RAW|rowan@/);
			logged.mockRestore();
		});

		it("says that the deploy has no Cloudflare email, also on a local copy", async () => {
			delete env.EMAIL;
			for (const origin of ["https://links.example.com", "http://localhost:3001"]) {
				env.CORS_ORIGIN = origin;
				expect(await admin.settings.sendTestEmail()).toEqual(
					failed(
						"LinkDen was deployed without Cloudflare email. Deploy it again, then try once more.",
					),
				);
			}
		});

		it("never claims an email went out from a local copy", async () => {
			env.CORS_ORIGIN = "http://localhost:3001";
			expect(await admin.settings.sendTestEmail()).toEqual(
				failed(
					"This is a local copy of LinkDen, so no email went out. Test Cloudflare on your live site.",
				),
			);
			expect(await audits()).toEqual([]);
		});
	});

	it("still tests Resend from a local copy, which sends real email", async () => {
		await seed(RESEND);
		answerWith(200);
		env.CORS_ORIGIN = "http://localhost:3001";
		expect(await admin.settings.sendTestEmail()).toMatchObject({ result: "sent" });
		env.CORS_ORIGIN = "https://links.example.com";
	});

	it("says that email isn't set up, and calls no service", async () => {
		await seed({ ...RESEND, email_provider: "brevo" });
		const fetchMock = answerWith(200);
		expect(await admin.settings.sendTestEmail()).toEqual({
			result: "notSetUp",
			message:
				"Email isn't set up. Choose an email service and add what it needs under Settings, Email.",
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
