import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Switching the email service and the test email, with a fake fetch: no service is called.
vi.mock("@linkden/env/server", () => ({ env: { CORS_ORIGIN: "https://links.example.com" } }));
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

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const email_from = "site@example.com";
const RESEND = { email_api_key: "re_planted", email_from };
const BREVO = { email_provider: "brevo", brevo_api_key: "xkeysib-planted" };
const CLOUDFLARE = {
	email_provider: "cloudflare",
	cloudflare_email_token: "cf-planted",
	cloudflare_account_id: ACCOUNT,
};
type Settings = Partial<
	Record<keyof typeof RESEND | keyof typeof BREVO | keyof typeof CLOUDFLARE, string>
>;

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
			"Cloudflare without a token",
			RESEND,
			{ email_provider: "cloudflare", cloudflare_account_id: ACCOUNT },
			"Paste your Cloudflare API token. LinkDen can't send email without it.",
		],
		[
			"Cloudflare without an account ID",
			RESEND,
			{ email_provider: "cloudflare", cloudflare_email_token: "cf-planted" },
			"Enter your account ID. Email can't be sent without one.",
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

	it("takes the key in the same save, and switches back on the saved one", async () => {
		await seed(RESEND);
		await save(CLOUDFLARE);
		await save({ email_provider: "resend", email_api_key: SECRET_MASK });
		expect(await buildSettingsMap()).toEqual({
			...CLOUDFLARE,
			...RESEND,
			email_provider: "resend",
		});
	});

	it("still lets an owner clear the key of the saved service, or save a name that never sends", async () => {
		await seed(RESEND);
		// Unset means Resend, so this is no switch.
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
		["api.cloudflare.com", { email_from, ...CLOUDFLARE }],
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
	const CLOUDFLARE_REFUSED =
		"Cloudflare refused the send. Check the token's permission, your domain, and that your sign-in address is verified.";
	it.each([
		["resend", 401, "Resend refused the key. Paste a new one."],
		["resend", 400, "Resend refused the key or the from address. Check both in Resend."],
		["resend", 403, "Resend refused the key or the from address. Check both in Resend."],
		["resend", 429, LIMIT],
		["resend", 402, "Resend couldn't send the email. Try again later."],
		["brevo", 401, "Brevo refused the key or blocked LinkDen's IP address. Check both in Brevo."],
		["brevo", 402, "Brevo hasn't approved your account, or it is out of credits."],
		["brevo", 429, LIMIT],
		["brevo", 403, "Brevo couldn't send the email. Try again later."],
		["cloudflare", 401, CLOUDFLARE_REFUSED],
		["cloudflare", 403, CLOUDFLARE_REFUSED],
		["cloudflare", 429, LIMIT],
		["cloudflare", 500, "Cloudflare couldn't send the email. Try again later."],
	] as const)("answers a %s %i in fixed words", async (provider, status, message) => {
		await seed({ ...RESEND, ...BREVO, ...CLOUDFLARE, email_provider: provider });
		const raw = `RAW re_planted xkeysib-planted cf-planted rowan@example.com`;
		answerWith(status, { code: raw, message: raw, errors: [{ message: raw }] });
		expect(await admin.settings.sendTestEmail()).toEqual({ result: "failed", message });
		const [audit] = await db.select().from(auditLog);
		expect(audit?.action).toBe("settings.test_email_failed");
		expect(audit?.details).toContain(`(${status})`);
		expect(audit?.details).not.toContain("rowan@example.com");
	});

	it("answers in fixed words when the service can't be reached or the address bounced", async () => {
		await seed({ email_from, ...CLOUDFLARE });
		const message = "Cloudflare couldn't send the email. Try again later.";
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string) => {
				throw new TypeError(`Can't reach ${url}`);
			}),
		);
		expect(await admin.settings.sendTestEmail()).toEqual({ result: "failed", message });
		answerWith(200, { success: true, result: { permanent_bounces: ["rowan@example.com"] } });
		expect(await admin.settings.sendTestEmail()).toEqual({ result: "failed", message });
		const audits = JSON.stringify(await db.select().from(auditLog));
		expect(audits).toContain("the address bounced");
		expect(audits).not.toContain(ACCOUNT);
		expect(audits).not.toContain("rowan@example.com");
	});

	it("says that email isn't set up, and calls no service", async () => {
		await seed({ ...RESEND, email_provider: "brevo" });
		const fetchMock = answerWith(200);
		expect(await admin.settings.sendTestEmail()).toEqual({
			result: "notSetUp",
			message:
				"Email isn't set up. Choose an email service and add its key and a from address under Settings, Email.",
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
