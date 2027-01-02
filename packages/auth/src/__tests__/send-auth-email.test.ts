// @vitest-environment node
import { siteSettings, verification } from "@linkden/db/schema/index";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMAIL_NOT_CONFIGURED_MESSAGE } from "../auth-options";
import { cookieHeader, EMAIL, PASSWORD } from "./auth-test-utils";

// The other auth tests capture mail at createAuthOptions. This one goes through
// the exported `auth`, so it sees the body production sends to Resend.
vi.mock("@linkden/env/server", () => ({
	env: {
		BETTER_AUTH_SECRET: "test-secret-0123456789-0123456789-0123456789",
		BETTER_AUTH_URL: "http://localhost:3000",
		CORS_ORIGIN: "http://localhost:3000",
		EMAIL: { send: (sent: unknown) => emailSend(sent) },
	},
}));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});
// Only Workers have this module, and the shared stub has no waitUntil.
const { background, emailSend } = vi.hoisted(() => ({
	background: [] as Promise<unknown>[],
	emailSend: vi.fn(async (_sent: unknown): Promise<unknown> => ({ messageId: "x" })),
}));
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

// Brevo answers over HTTP and Cloudflare through the Worker's own binding.
describe.each([
	["Brevo", { email_provider: "brevo", brevo_api_key: "xkeysib-x" }, " (403)"],
	["Cloudflare", { email_provider: "cloudflare" }, ": E_DELIVERY_FAILED"],
])("through %s", (service, own, refusal) => {
	const settings = {
		...own,
		email_from: "LinkDen <hello@example.com>",
		// Left over from before the switch. It must not be used.
		email_api_key: "re_test",
		magic_link_enabled: "true",
	};
	const headers = new Headers({ origin: "http://localhost:3000" });

	it.each([
		["password reset", () => auth.api.requestPasswordReset({ body: { email: EMAIL } })],
		["sign-in link", () => auth.api.signInMagicLink({ body: { email: EMAIL }, headers })],
	])("sends a %s, and takes the link back when the service refuses", async (_name, ask) => {
		await db.delete(siteSettings);
		await db.delete(verification);
		await db
			.insert(siteSettings)
			.values(Object.entries(settings).map(([key, value]) => ({ key, value })));
		const fetchMock = vi.fn(
			async (_url: string, _init: RequestInit) => new Response("{}", { status: 200 }),
		);
		vi.stubGlobal("fetch", fetchMock);
		emailSend.mockReset();
		const [used, unused] =
			service === "Cloudflare" ? [emailSend, fetchMock] : [fetchMock, emailSend];
		await ask();
		await Promise.all(background);
		expect(used).toHaveBeenCalledOnce();
		expect(unused).not.toHaveBeenCalled();
		expect(JSON.stringify(used.mock.calls)).toContain(EMAIL);
		expect(JSON.stringify(used.mock.calls)).not.toContain("re_test");
		expect(await db.select().from(verification)).toHaveLength(1);

		await db.delete(verification);
		fetchMock.mockImplementation(async () => new Response("{}", { status: 403 }));
		emailSend.mockRejectedValueOnce({ code: "E_DELIVERY_FAILED", message: `RAW ${EMAIL}` });
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await ask();
			await Promise.all(background);
			expect(logged).toHaveBeenCalledExactlyOnceWith(
				expect.stringContaining(`not sent: Failed to send email${refusal}`),
			);
			expect(JSON.stringify(logged.mock.calls)).not.toContain("RAW");
		} finally {
			logged.mockRestore();
		}
		expect(await db.select().from(verification)).toHaveLength(0);
	});
});

it("lets the owner change the email address with Cloudflare once a from address is saved", async () => {
	await db.delete(siteSettings);
	await db.insert(siteSettings).values({ key: "email_provider", value: "cloudflare" });
	const { headers } = await auth.api.signInEmail({
		body: { email: EMAIL, password: PASSWORD },
		returnHeaders: true,
	});
	const change = () =>
		auth.api.changeEmail({
			body: { newEmail: "owner@new.example" },
			headers: new Headers({ cookie: cookieHeader(headers) }),
		});
	emailSend.mockReset();
	await expect(change()).rejects.toMatchObject({ message: EMAIL_NOT_CONFIGURED_MESSAGE });
	expect(emailSend).not.toHaveBeenCalled();

	await db.insert(siteSettings).values({ key: "email_from", value: "hello@example.com" });
	await expect(change()).resolves.toEqual({ status: true });
	await Promise.all(background);
	expect(emailSend).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ from: "hello@example.com", to: EMAIL }),
	);
});
