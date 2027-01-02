import { auditLog } from "@linkden/db/schema/audit-log";
import { verification } from "@linkden/db/schema/auth";
import { describe, expect, it, vi } from "vitest";
import {
	cookieHeader,
	EMAIL,
	enableTotp,
	linkFrom,
	PASSWORD,
	setupAdmin,
	signInCookie,
	totpFromURI,
} from "./auth-test-utils";

// Integration test for the password-reset flow the login page drives via
// authClient.requestPasswordReset. Uses a real in-memory DB + the production
// auth options (createAuthOptions), capturing the email sendResetPassword
// would send so we can complete the reset with its token.

const NEW_PASSWORD = "new-password-456";
const REDIRECT = "http://localhost:3000/admin/reset-password";

function tokenFrom(url: string): string {
	const fromQuery = new URL(url).searchParams.get("token");
	if (fromQuery) return fromQuery;
	const m = url.match(/reset-password\/([^/?]+)/);
	if (!m?.[1]) throw new Error(`no token in reset url: ${url}`);
	return m[1];
}

async function loggedActions(db: Awaited<ReturnType<typeof setupAdmin>>["db"]) {
	return (await db.select().from(auditLog)).map(({ action }) => action);
}

describe("password reset flow", () => {
	it("requests a reset email and completes the reset with the token", async () => {
		const { db, auth, sent } = await setupAdmin();
		await auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } });

		expect(sent).toHaveLength(1);
		expect(sent[0]?.to).toBe(EMAIL);
		const token = tokenFrom(linkFrom(sent[0]));
		expect(token).toBeTruthy();

		await auth.api.resetPassword({ body: { newPassword: NEW_PASSWORD, token } });
		expect(await loggedActions(db)).toEqual(["account.password-reset"]);

		// New password works.
		const ok = await auth.api.signInEmail({ body: { email: EMAIL, password: NEW_PASSWORD } });
		expect(ok.user.email).toBe(EMAIL);

		// Old password is rejected.
		await expect(
			auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD } }),
		).rejects.toThrow();
	});

	it("says how long the link works, and the stored link lives that long", async () => {
		const { db, auth, sent } = await setupAdmin();
		await auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } });

		expect(sent[0]?.subject).toBe("Reset your LinkDen password");
		for (const part of [sent[0]?.html, sent[0]?.text]) {
			expect(part).toContain("This link works once, for 1 hour.");
			expect(part).toContain("Setting a new password signs you out everywhere.");
			expect(part).toContain("Ignore it and your password stays the same.");
		}
		expect(sent[0]?.text).toContain(`Set a new password:\n${linkFrom(sent[0])}`);
		const [stored] = await db.select().from(verification);
		const minutesLeft = ((stored?.expiresAt.getTime() ?? 0) - Date.now()) / 60_000;
		expect(minutesLeft).toBeGreaterThan(59);
		expect(minutesLeft).toBeLessThanOrEqual(60);
	});

	it("revokes every existing session (a stolen cookie dies with the reset)", async () => {
		const { auth, sent } = await setupAdmin();
		const stolen = await signInCookie(auth);

		await auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } });
		await auth.api.resetPassword({
			body: { newPassword: NEW_PASSWORD, token: tokenFrom(linkFrom(sent[0])) },
		});

		// Asked the plain way, with every cookie from sign-in: no cached answer either.
		expect(await auth.api.getSession({ headers: new Headers({ cookie: stolen }) })).toBeNull();
	});

	it("stores the token hashed, so a copy of the database can't reset the password", async () => {
		const { db, auth, sent } = await setupAdmin();
		await auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } });
		const token = tokenFrom(linkFrom(sent[0]));
		const [stored] = await db.select().from(verification);
		if (!stored) throw new Error("no stored token");

		expect(JSON.stringify(stored)).not.toContain(token);
		await expect(
			auth.api.resetPassword({ body: { newPassword: NEW_PASSWORD, token: stored.identifier } }),
		).rejects.toMatchObject({ body: { code: "INVALID_TOKEN" } });
		await expect(
			auth.api.resetPassword({ body: { newPassword: NEW_PASSWORD, token } }),
		).resolves.toEqual({ status: true });
	});

	it("refuses an off-site return address the same way for every email address", async () => {
		const { db, auth, sent } = await setupAdmin();
		// Better Auth skips its origin checks under NODE_ENV=test; production runs them.
		(await auth.$context).skipOriginCheck = false;
		const answers = [];
		for (const [index, email] of [EMAIL, "nobody@example.com"].entries()) {
			const response = await auth.handler(
				new Request("http://localhost:3000/api/auth/request-password-reset", {
					method: "POST",
					headers: {
						"content-type": "application/json",
						origin: "http://localhost:3000",
						"cf-connecting-ip": `192.0.2.${index + 1}`,
					},
					body: JSON.stringify({ email, redirectTo: "https://evil.example" }),
				}),
			);
			expect(response.status).toBe(403);
			answers.push(await response.text());
		}
		expect(answers[1]).toBe(answers[0]);
		expect(await db.select().from(verification)).toHaveLength(0);
		expect(sent).toHaveLength(0);
	});

	it("answers the same and logs which email failed when it can't be delivered", async () => {
		const { auth } = await setupAdmin({ sendError: new Error("Failed to send email (403)") });
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await expect(
				auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } }),
			).resolves.toMatchObject({ status: true });
			expect(logged).toHaveBeenCalledExactlyOnceWith(
				'Auth email "Reset your LinkDen password" not sent: Failed to send email (403)',
			);
		} finally {
			logged.mockRestore();
		}
	});

	it("keeps the address and the link out of the log when the provider repeats them", async () => {
		const url = "http://localhost:3000/reset?token=secret-token";
		const { auth } = await setupAdmin({ sendError: new Error(`Cannot send ${url} to ${EMAIL}`) });
		const { sendResetPassword } = auth.options.emailAndPassword;
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await sendResetPassword({ user: { email: EMAIL }, url, token: "secret-token" } as Parameters<
				typeof sendResetPassword
			>[0]);
			expect(logged).toHaveBeenCalledExactlyOnceWith(
				'Auth email "Reset your LinkDen password" not sent: Cannot send [link] to [address]',
			);
		} finally {
			logged.mockRestore();
		}
	});

	it("mails no fifth link while four still work, and answers the same", async () => {
		const { db, auth, sent } = await setupAdmin();
		const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
		const ask = (email = EMAIL) =>
			auth.api.requestPasswordReset({ body: { email, redirectTo: REDIRECT } });
		try {
			const unknown = await ask("nobody@example.com");
			for (let i = 0; i < 7; i++) expect(await ask()).toEqual(unknown);
			expect(sent).toHaveLength(4);
			expect(await db.select().from(verification)).toHaveLength(4);

			// Once they have run out, the owner gets a link again.
			await db.update(verification).set({ expiresAt: new Date(Date.now() - 1000) });
			await ask();
			expect(sent).toHaveLength(5);
		} finally {
			warned.mockRestore();
		}
	});

	it("takes a link back when its email fails, and keeps the ones that were mailed", async () => {
		const { db, auth, sent, mailer } = await setupAdmin();
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const ask = () => auth.api.requestPasswordReset({ body: { email: EMAIL } });
		try {
			await ask();
			const mailed = await db.select().from(verification);
			mailer.error = new Error("Failed to send email (429)");
			for (let i = 0; i < 4; i++) await expect(ask()).resolves.toMatchObject({ status: true });
			expect(await db.select().from(verification)).toEqual(mailed);

			mailer.error = undefined;
			await ask();
			expect(sent).toHaveLength(2);
		} finally {
			logged.mockRestore();
		}
	});

	it.each([{}, { redirectTo: "" }, { redirectTo: "/" }])(
		"mails a link that opens the reset page when the request asks for %j",
		async (extra) => {
			const { auth, sent } = await setupAdmin();
			// Better Auth skips its origin checks under NODE_ENV=test; production runs them.
			(await auth.$context).skipOriginCheck = false;
			const headers = { "content-type": "application/json", origin: "http://localhost:3000" };
			const asked = await auth.handler(
				new Request("http://localhost:3000/api/auth/request-password-reset", {
					method: "POST",
					headers,
					body: JSON.stringify({ email: EMAIL, ...extra }),
				}),
			);
			expect(asked.status).toBe(200);

			const link = linkFrom(sent[0]).replaceAll("&amp;", "&");
			const opened = await auth.handler(new Request(link));
			expect(opened.headers.get("location")).toBe(`${REDIRECT}?token=${tokenFrom(link)}`);
		},
	);

	it("opens the reset page on the web app when the API has another address", async () => {
		const { auth, sent } = await setupAdmin({ trustedOrigins: ["http://localhost:3001"] });
		await auth.api.requestPasswordReset({ body: { email: EMAIL } });

		const link = linkFrom(sent[0]).replaceAll("&amp;", "&");
		const opened = await auth.handler(new Request(link));
		expect(opened.headers.get("location")).toBe(
			`http://localhost:3001/admin/reset-password?token=${tokenFrom(link)}`,
		);
	});

	it("does not leak whether an email exists (no send for unknown email)", async () => {
		const { auth, sent } = await setupAdmin();
		await auth.api.requestPasswordReset({
			body: { email: "nobody@example.com", redirectTo: REDIRECT },
		});
		expect(sent).toHaveLength(0);
	});

	it("answers the same when email delivery is not configured", async () => {
		const { db, auth } = await setupAdmin({ emailConfigured: false });
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await expect(
				auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } }),
			).resolves.toMatchObject({ status: true });
			expect(await db.select().from(verification)).toHaveLength(0);
		} finally {
			logged.mockRestore();
		}
	});
});

describe("password change", () => {
	it.each([undefined, false])(
		"signs every other device out when the request sends revokeOtherSessions: %s",
		async (revokeOtherSessions) => {
			const { auth } = await setupAdmin();
			const [mine, other] = [await signInCookie(auth), await signInCookie(auth)];

			const { headers } = await auth.api.changePassword({
				body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions },
				headers: new Headers({ cookie: mine }),
				returnHeaders: true,
			});

			const sessionFor = (cookie: string) =>
				auth.api.getSession({ headers: new Headers({ cookie }) });
			expect(await sessionFor(other)).toBeNull();
			expect((await sessionFor(cookieHeader(headers)))?.user.email).toBe(EMAIL);
		},
	);

	it("does not answer over HTTP whether a password is right", async () => {
		const { auth } = await setupAdmin();
		const cookie = await signInCookie(auth);
		const response = await auth.handler(
			new Request("http://localhost:3000/api/auth/verify-password", {
				method: "POST",
				headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
				body: JSON.stringify({ password: PASSWORD }),
			}),
		);
		expect(response.status).toBe(404);
		// Reset LinkDen still asks from the server.
		await expect(
			auth.api.verifyPassword({
				body: { password: PASSWORD },
				headers: new Headers({ cookie }),
			}),
		).resolves.toMatchObject({ status: true });
	});

	it("writes one entry per change and none for a refused one", async () => {
		const { db, auth } = await setupAdmin();
		const cookie = await signInCookie(auth);
		const { totpURI } = await enableTotp(auth, cookie);
		// Only asked for: nothing has changed yet.
		expect(await loggedActions(db)).toEqual([]);

		const on = await auth.api.verifyTOTP({
			body: { code: totpFromURI(totpURI) },
			headers: new Headers({ cookie }),
			returnHeaders: true,
		});
		await auth.api.disableTwoFactor({
			body: { password: PASSWORD },
			headers: new Headers({ cookie: cookieHeader(on.headers) }),
		});

		const changePassword = async (currentPassword: string) =>
			auth.api.changePassword({
				body: { currentPassword, newPassword: NEW_PASSWORD },
				headers: new Headers({ cookie: await signInCookie(auth) }),
			});
		await expect(changePassword("wrong-password")).rejects.toThrow();
		await changePassword(PASSWORD);

		expect(await loggedActions(db)).toEqual([
			"account.two-factor-on",
			"account.two-factor-off",
			"account.password-change",
		]);
	});
});
