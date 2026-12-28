import { verification } from "@linkden/db/schema/auth";
import { describe, expect, it, vi } from "vitest";
import {
	cookieHeader,
	EMAIL,
	linkFrom,
	PASSWORD,
	setupAdmin,
	signInCookie,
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

describe("password reset flow", () => {
	it("requests a reset email and completes the reset with the token", async () => {
		const { auth, sent } = await setupAdmin();
		await auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } });

		expect(sent).toHaveLength(1);
		expect(sent[0]?.to).toBe(EMAIL);
		const token = tokenFrom(linkFrom(sent[0]));
		expect(token).toBeTruthy();

		await auth.api.resetPassword({ body: { newPassword: NEW_PASSWORD, token } });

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
			expect(part).toContain("This link works for 1 hour.");
			// The HTML writes apostrophes as entities, so both parts are checked after one.
			expect(part).toContain("signed out everywhere when you change it.");
			expect(part).toContain("Ignore it and your password stays the same.");
		}
		expect(sent[0]?.text).toContain("You'll be signed out everywhere when you change it.");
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

	it("does not leak whether an email exists (no send for unknown email)", async () => {
		const { auth, sent } = await setupAdmin();
		await auth.api.requestPasswordReset({
			body: { email: "nobody@example.com", redirectTo: REDIRECT },
		});
		expect(sent).toHaveLength(0);
	});

	it("answers the same when email delivery is not configured", async () => {
		const { auth } = await setupAdmin({ emailConfigured: false });
		await expect(
			auth.api.requestPasswordReset({ body: { email: EMAIL, redirectTo: REDIRECT } }),
		).resolves.toMatchObject({ status: true });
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
});
