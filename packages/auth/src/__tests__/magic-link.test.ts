import { createHash } from "node:crypto";
import { inspect } from "node:util";
import { account, verification } from "@linkden/db/schema/auth";
import { createTestDb } from "@linkden/db/testing";
import { betterAuth } from "better-auth";
import { describe, expect, it, vi } from "vitest";
import { createAuthOptions } from "../auth-options";
import {
	EMAIL,
	enableTotp,
	linkFrom,
	PASSWORD,
	setSetting,
	setupAdmin,
	signInCookie,
	TEST_SECRET,
	type TestAuth,
	totpFromURI,
} from "./auth-test-utils";

// Magic-link sign-in must only ever mail the single admin, only while the
// feature is on and 2FA is off, and must not cost the admin their password.

function requestLink(auth: TestAuth, email: string) {
	return auth.api.signInMagicLink({
		body: { email, callbackURL: "/admin" },
		headers: new Headers(),
	});
}

let lastClientIp = 0;

/** The full HTTP answer: middleware and uncaught errors only show up in the router. */
async function postLink(auth: TestAuth, body: unknown, headers: Record<string, string> = {}) {
	const response = await auth.handler(
		new Request("http://localhost:3000/api/auth/sign-in/magic-link", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: "http://localhost:3000",
				// A new client each time, so Better Auth's rate limit stays out of the way.
				"cf-connecting-ip": `192.0.2.${++lastClientIp}`,
				...headers,
			},
			body: JSON.stringify(body),
		}),
	);
	return {
		status: response.status,
		headers: Object.fromEntries(response.headers),
		body: await response.text(),
	};
}

/** The `?error=` code a failed verify redirects with. */
async function verifyError(auth: TestAuth, token: string): Promise<string | null> {
	try {
		await auth.api.magicLinkVerify({ query: { token }, headers: new Headers() });
	} catch (e) {
		const location = (e as { headers?: Headers }).headers?.get("location");
		return location ? new URL(location).searchParams.get("error") : null;
	}
	throw new Error("magic-link verify unexpectedly succeeded");
}

function tokenFrom(url: string): string {
	const token = new URL(url).searchParams.get("token");
	if (!token) throw new Error(`no token in ${url}`);
	return token;
}

describe("magic link sign-in", () => {
	it("is refused while the feature is off, before any token is stored", async () => {
		const { db, auth, sent } = await setupAdmin();
		await expect(requestLink(auth, EMAIL)).rejects.toMatchObject({ status: "FORBIDDEN" });
		expect(await db.select().from(verification)).toHaveLength(0);
		expect(sent).toHaveLength(0);
	});

	it("says email isn't configured instead of pretending a link was sent", async () => {
		const { db, auth, sent } = await setupAdmin({ emailConfigured: false });
		await setSetting(db, "magic_link_enabled", "true");
		await expect(requestLink(auth, EMAIL)).rejects.toMatchObject({ status: "BAD_REQUEST" });
		expect(await db.select().from(verification)).toHaveLength(0);
		expect(sent).toHaveLength(0);
	});

	it("answers a stranger's address like a real send but stores and mails nothing", async () => {
		const { db, auth, sent } = await setupAdmin();
		await setSetting(db, "magic_link_enabled", "true");

		await expect(requestLink(auth, "victim@elsewhere.example")).resolves.toEqual({ status: true });
		expect(await db.select().from(verification)).toHaveLength(0);
		expect(sent).toHaveLength(0);
	});

	it("answers the admin's address like a stranger's when the email can't be delivered", async () => {
		const { db, auth } = await setupAdmin({ sendError: new Error("Failed to send email (403)") });
		await setSetting(db, "magic_link_enabled", "true");
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const admin = await postLink(auth, { email: EMAIL, callbackURL: "/admin" });
			expect(admin).toMatchObject({ status: 200, body: '{"status":true}' });
			expect(logged).toHaveBeenCalledExactlyOnceWith(
				'Auth email "Your LinkDen sign-in link" not sent: Failed to send email (403)',
			);
			expect(
				await postLink(auth, { email: "victim@elsewhere.example", callbackURL: "/admin" }),
			).toEqual(admin);
		} finally {
			logged.mockRestore();
		}
	});

	it("answers for the admin's address without waiting for the email", async () => {
		const { db } = await createTestDb();
		const background: Promise<unknown>[] = [];
		const auth = betterAuth(
			createAuthOptions({
				db,
				secret: TEST_SECRET,
				baseURL: "http://localhost:3000",
				trustedOrigins: ["http://localhost:3000"],
				// A mail provider that never answers.
				sendEmail: () => new Promise(() => {}),
				isEmailConfigured: async () => true,
				runInBackground: (work) => {
					background.push(work);
				},
			}),
		);
		await auth.api.signUpEmail({ body: { email: EMAIL, password: PASSWORD, name: "Admin" } });
		await setSetting(db, "magic_link_enabled", "true");

		await expect(requestLink(auth, EMAIL)).resolves.toEqual({ status: true });
		await expect(auth.api.requestPasswordReset({ body: { email: EMAIL } })).resolves.toMatchObject({
			status: true,
		});
		expect(background).toHaveLength(2);
	});

	it.each<[string, number, (email: string) => unknown, Record<string, string>?]>([
		["a non-string name", 400, (email) => ({ email, name: 123 })],
		["a non-string callbackURL", 400, (email) => ({ email, callbackURL: 123 })],
		["a non-string newUserCallbackURL", 400, (email) => ({ email, newUserCallbackURL: 7 })],
		["a non-string errorCallbackURL", 400, (email) => ({ email, errorCallbackURL: 5 })],
		["an off-site callbackURL", 403, (email) => ({ email, callbackURL: "https://evil.example" })],
		[
			"an off-site errorCallbackURL",
			403,
			(email) => ({ email, errorCallbackURL: "https://evil.example" }),
		],
		["a link too long to open", 400, (email) => ({ email, callbackURL: `/${"a".repeat(2000)}` })],
		[
			"return addresses too long once encoded",
			400,
			(email) => ({ email, errorCallbackURL: `http://localhost:3000/${"\u4e2d".repeat(250)}` }),
		],
		["non-object metadata", 400, (email) => ({ email, metadata: 5 })],
		["a leading space", 400, (email) => ({ email: ` ${email}` })],
		["an untrusted origin", 403, (email) => ({ email }), { origin: "https://evil.example" }],
		[
			"a cross-site navigation",
			403,
			(email) => ({ email }),
			{ "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" },
		],
	])(
		"rejects %s the same way for the admin's address and a stranger's",
		async (_label, status, body, headers) => {
			const { db, auth, sent } = await setupAdmin();
			await setSetting(db, "magic_link_enabled", "true");
			// Better Auth skips its origin checks under NODE_ENV=test; production runs them.
			const context = await auth.$context;
			context.skipOriginCheck = false;

			const admin = await postLink(auth, body(EMAIL), headers);
			expect(admin.status).toBe(status);
			expect(await postLink(auth, body("victim@elsewhere.example"), headers)).toEqual(admin);
			expect(await db.select().from(verification)).toHaveLength(0);
			expect(sent).toHaveLength(0);
		},
	);

	it("signs the admin in and keeps their password working", async () => {
		const { db, auth, sent } = await setupAdmin();
		await setSetting(db, "magic_link_enabled", "true");

		await expect(requestLink(auth, "Admin@Example.com")).resolves.toEqual({ status: true });
		expect(sent).toHaveLength(1);
		expect(sent[0]?.to).toBe("Admin@Example.com");
		expect(sent[0]?.subject).toBe("Your LinkDen sign-in link");
		for (const part of [sent[0]?.html, sent[0]?.text]) {
			expect(part).toContain("This link works once, for 10 minutes.");
			expect(part).toContain("share this link. Anyone who has it can sign in.");
			// Password sign-in is always on, so this was never true.
			expect(part).not.toContain("Nobody can sign in");
		}
		expect(sent[0]?.text).toContain(`Sign in:\n${linkFrom(sent[0]).replaceAll("&amp;", "&")}`);
		// The words above are only true while the stored link lives that long.
		const [stored] = await db.select().from(verification);
		const minutesLeft = ((stored?.expiresAt.getTime() ?? 0) - Date.now()) / 60_000;
		expect(minutesLeft).toBeGreaterThan(9);
		expect(minutesLeft).toBeLessThanOrEqual(10);

		const res = await auth.api.magicLinkVerify({
			query: { token: tokenFrom(linkFrom(sent[0])) },
			headers: new Headers(),
		});
		expect(res.user.email).toBe(EMAIL);

		// An unverified admin would have lost the credential account here.
		expect(await db.select().from(account)).toHaveLength(1);
		await expect(signInCookie(auth, PASSWORD)).resolves.toMatch(/session_token=/);
	});

	it("stores the link's token hashed, so a copy of the database can't sign in", async () => {
		const { db, auth, sent } = await setupAdmin();
		await setSetting(db, "magic_link_enabled", "true");
		await requestLink(auth, EMAIL);
		const token = tokenFrom(linkFrom(sent[0]));
		const [stored] = await db.select().from(verification);
		if (!stored) throw new Error("no stored token");

		expect(JSON.stringify(stored)).not.toContain(token);
		expect(await verifyError(auth, stored.identifier)).toBe("INVALID_TOKEN");
		const res = await auth.api.magicLinkVerify({ query: { token }, headers: new Headers() });
		expect(res.user.email).toBe(EMAIL);
	});

	it("mails no fifth link while four still work, and answers the same", async () => {
		const { db, auth, sent } = await setupAdmin();
		await setSetting(db, "magic_link_enabled", "true");
		const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			for (let i = 0; i < 6; i++) {
				await expect(requestLink(auth, EMAIL)).resolves.toEqual({ status: true });
			}
			expect(sent).toHaveLength(4);
		} finally {
			warned.mockRestore();
		}
	});

	it("takes a link back when its email fails, and keeps the ones that were mailed", async () => {
		const { db, auth, sent, mailer } = await setupAdmin();
		await setSetting(db, "magic_link_enabled", "true");
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await requestLink(auth, EMAIL);
			const mailed = await db.select().from(verification);
			mailer.error = new Error("Failed to send email (429)");
			for (let i = 0; i < 4; i++) {
				await expect(requestLink(auth, EMAIL)).resolves.toEqual({ status: true });
			}
			expect(await db.select().from(verification)).toEqual(mailed);

			mailer.error = undefined;
			await requestLink(auth, EMAIL);
			expect(sent).toHaveLength(2);
		} finally {
			logged.mockRestore();
		}
	});

	it("is off while 2FA is on, including links issued before 2FA was enabled", async () => {
		const { db, auth, sent } = await setupAdmin();
		await setSetting(db, "magic_link_enabled", "true");

		// Issued while 2FA was still off…
		await requestLink(auth, EMAIL);
		const staleLink = linkFrom(sent[0]);

		const cookie = await signInCookie(auth);
		const { totpURI } = await enableTotp(auth, cookie);
		await auth.api.verifyTOTP({
			body: { code: totpFromURI(totpURI) },
			headers: new Headers({ cookie }),
		});

		// …new requests are not mailed…
		await expect(requestLink(auth, EMAIL)).resolves.toEqual({ status: true });
		expect(sent).toHaveLength(1);

		// …and the old link no longer mints a session that would skip the TOTP step.
		expect(await verifyError(auth, tokenFrom(staleLink))).toBe("failed_to_create_session");
	});

	it("never creates an account from a magic link", async () => {
		const { auth } = await setupAdmin();
		// Even a token for an unknown address (minted past the send gate) is refused.
		const ctx = await auth.$context;
		await ctx.internalAdapter.createVerificationValue({
			identifier: `magic-link:${createHash("sha256").update("forged-token").digest("base64url")}`,
			value: JSON.stringify({ type: "magic-link", email: "new@elsewhere.example" }),
			expiresAt: new Date(Date.now() + 60_000),
		});
		expect(await verifyError(auth, "forged-token")).toBe("new_user_signup_disabled");
	});
});

// Drizzle's message for a failed query repeats the bound values, and Better Auth prints errors.
describe("a database error in the log", () => {
	const IP = "203.0.113.9";
	const url = (path: string) => `http://localhost:3000/api/auth${path}`;

	/** Everything printed while `run` runs. */
	async function printedBy(run: () => Promise<void>): Promise<string> {
		const spies = (["error", "warn", "log"] as const).map((method) =>
			vi.spyOn(console, method).mockImplementation(() => {}),
		);
		try {
			await run();
			return spies.flatMap((spy) => spy.mock.calls.map((call) => inspect(call))).join("\n");
		} finally {
			for (const spy of spies) spy.mockRestore();
		}
	}

	it("holds no values when a sign-in can't be stored, and reaches the Worker", async () => {
		const { db, auth } = await setupAdmin();
		await db.run(
			"CREATE TRIGGER boom BEFORE INSERT ON session BEGIN SELECT RAISE(ABORT, 'D1 storage error'); END",
		);
		const printed = await printedBy(async () => {
			const answer = auth.handler(
				new Request(url("/sign-in/email"), {
					method: "POST",
					headers: {
						"content-type": "application/json",
						origin: "http://localhost:3000",
						"cf-connecting-ip": IP,
					},
					body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
				}),
			);
			// The Worker's own handler answers 500 and logs it without the values.
			await expect(answer).rejects.toThrow("Failed query");
		});
		expect(printed).not.toContain("params:");
		expect(printed).not.toContain(IP);
	});

	it("names the query but not the session token when a session can't be read", async () => {
		const { db, auth } = await setupAdmin();
		const cookie = await signInCookie(auth);
		const token = /session_token=([^.;]+)/.exec(cookie)?.[1];
		if (!token) throw new Error("no session token");
		await db.run("ALTER TABLE session RENAME TO session_gone");
		const printed = await printedBy(async () => {
			const response = await auth.handler(
				new Request(url("/get-session"), { headers: { cookie, "cf-connecting-ip": IP } }),
			);
			expect(response.status).toBe(500);
		});
		expect(printed).toContain("Failed query");
		expect(printed).not.toContain("params:");
		expect(printed).not.toContain(token);
	});
});
