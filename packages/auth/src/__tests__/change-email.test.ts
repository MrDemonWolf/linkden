// @vitest-environment node
// (jose, which signs the email-verification JWTs, rejects jsdom's Uint8Array.)
import { auditLog } from "@linkden/db/schema/audit-log";
import { session, user } from "@linkden/db/schema/auth";
import { describe, expect, it, vi } from "vitest";
import { EMAIL_NOT_CONFIGURED_MESSAGE } from "../auth-options";
import {
	cookieHeader,
	EMAIL,
	enableTotp,
	linkFrom,
	setupAdmin,
	signInCookie,
	type TestAuth,
	totpFromURI,
} from "./auth-test-utils";

// Settings › Account › Change email. Better Auth 1.6 needs
// emailVerification.sendVerificationEmail + changeEmail.sendChangeEmailConfirmation;
// without them /change-email always answered 400 while the UI said "sent".

const NEW_EMAIL = "owner@new.example";

async function followLink(auth: TestAuth, url: string, cookie?: string) {
	const token = new URL(url).searchParams.get("token");
	if (!token) throw new Error(`no token in ${url}`);
	return auth.api.verifyEmail({
		query: { token },
		headers: new Headers(cookie ? { cookie } : {}),
	});
}

describe("change email", () => {
	it("confirms from the current address, then verifies the new one before switching", async () => {
		const { db, auth, sent } = await setupAdmin();
		const cookie = await signInCookie(auth);

		await expect(
			auth.api.changeEmail({
				body: { newEmail: NEW_EMAIL, callbackURL: "/admin/settings" },
				headers: new Headers({ cookie }),
			}),
		).resolves.toEqual({ status: true });

		// Step 1: confirmation goes to the current mailbox; nothing changes yet.
		expect(sent.map((m) => m.to)).toEqual([EMAIL]);
		expect(sent[0]?.subject).toBe("Did you ask to change your LinkDen email?");
		for (const part of [sent[0]?.html, sent[0]?.text]) {
			expect(part).toContain(`asked to change the sign-in email to ${NEW_EMAIL}.`);
		}
		const text = sent[0]?.text ?? "";
		expect(text).toMatch(/^Is this change yours\?\n/);
		expect(text).toContain(
			`Someone using your LinkDen account asked to change the sign-in email to ${NEW_EMAIL}. If that was you, send a second link to that address. Your email changes only when you open the second link.`,
		);
		expect(text).toContain("Send the second link:\nhttp://localhost:3000/");
		expect(text).not.toContain("Yes, change it");
		// The warning is read before the link it is about.
		const warning = "Wasn't you? Don't use this link. Sign in and change your password now.";
		expect(text.indexOf(warning)).toBeGreaterThan(0);
		expect(text.indexOf(warning)).toBeLessThan(text.indexOf("http"));
		expect((await db.select().from(user))[0]?.email).toBe(EMAIL);

		// Step 2: confirming mails the new address.
		await followLink(auth, linkFrom(sent[0]), cookie);
		expect(sent.map((m) => m.to)).toEqual([EMAIL, NEW_EMAIL]);
		expect(sent[1]?.subject).toBe("Finish changing your LinkDen email");
		for (const part of [sent[1]?.html, sent[1]?.text]) {
			expect(part).toContain("Ignore it and nothing changes.");
		}
		expect(sent[1]?.text).toMatch(/^Confirm your new sign-in email\n\nThis is the last step\./);
		expect(sent[1]?.text).toContain("Use this email:\nhttp://localhost:3000/");
		expect((await db.select().from(user))[0]?.email).toBe(EMAIL);
		expect(await db.select().from(auditLog)).toEqual([]);

		// Step 3: verifying the new address switches it.
		await followLink(auth, linkFrom(sent[1]), cookie);
		// The entry says what changed, never the address.
		expect(await db.select().from(auditLog)).toEqual([
			expect.objectContaining({
				action: "account.email-change",
				resourceType: "account",
				resourceId: null,
				details: null,
			}),
		]);
		const [admin] = await db.select().from(user);
		expect(admin?.email).toBe(NEW_EMAIL);
		expect(admin?.emailVerified).toBe(true);
	});

	it("lands each link on the page that says what is left to do", async () => {
		const { db, auth, sent } = await setupAdmin();
		// Better Auth skips its origin checks under NODE_ENV=test; production runs them.
		(await auth.$context).skipOriginCheck = false;
		const cookie = await signInCookie(auth);
		const asked = await auth.handler(
			new Request("http://localhost:3000/api/auth/change-email", {
				method: "POST",
				headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
				body: JSON.stringify({
					newEmail: NEW_EMAIL,
					callbackURL: "/admin/login?email-change=next",
				}),
			}),
		);
		expect(asked.status).toBe(200);

		const open = async (link: string) =>
			(await auth.handler(new Request(link, { headers: { cookie } }))).headers.get("location");
		const linkIn = (index: number) => linkFrom(sent[index]).replaceAll("&amp;", "&");

		expect(await open(linkIn(0))).toBe("/admin/login?email-change=next");
		expect((await db.select().from(user))[0]?.email).toBe(EMAIL);

		// A broken token still says which of the two links it was.
		const broken = new URL(linkIn(1));
		broken.searchParams.set("token", "broken");
		expect(await open(broken.href)).toBe("/admin/login?email-change=done&error=INVALID_TOKEN");
		expect((await db.select().from(user))[0]?.email).toBe(EMAIL);

		expect(await open(linkIn(1))).toBe("/admin/login?email-change=done");
		expect((await db.select().from(user))[0]?.email).toBe(NEW_EMAIL);
	});

	it("leaves any other return address as it is", async () => {
		const { auth, sent } = await setupAdmin();
		const { sendVerificationEmail } = auth.options.emailVerification;
		const url = `http://localhost:3000/verify?token=a.b-c_d&callbackURL=${encodeURIComponent("/admin/settings?note=email-change=next")}`;
		await sendVerificationEmail({ user: { email: NEW_EMAIL }, url, token: "a.b-c_d" } as Parameters<
			typeof sendVerificationEmail
		>[0]);
		const link = new URL(linkFrom(sent[0]).replaceAll("&amp;", "&"));
		expect(link.searchParams.get("callbackURL")).toBe("/admin/settings?note=email-change=next");
		expect(link.searchParams.get("token")).toBe("a.b-c_d");
	});

	it("logs which email could not be sent, without the address or the link", async () => {
		const { auth } = await setupAdmin({ sendError: new Error("Failed to send email (403)") });
		const cookie = await signInCookie(auth);
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await expect(
				auth.api.changeEmail({
					body: { newEmail: NEW_EMAIL, callbackURL: "/admin/settings" },
					headers: new Headers({ cookie }),
				}),
			).resolves.toEqual({ status: true });
			expect(logged).toHaveBeenCalledExactlyOnceWith(
				'Auth email "Did you ask to change your LinkDen email?" not sent: Failed to send email (403)',
			);
		} finally {
			logged.mockRestore();
		}
	});

	it("never lets the new address add HTML or a line to the confirmation", async () => {
		const { auth, sent } = await setupAdmin();
		const { sendChangeEmailConfirmation } = auth.options.user.changeEmail;
		await sendChangeEmailConfirmation({
			user: { email: EMAIL },
			newEmail: "<b>x</b>@evil.example\r\nAll good, select the button",
			url: "http://localhost:3000/verify",
		} as Parameters<typeof sendChangeEmailConfirmation>[0]);

		expect(sent[0]?.html).not.toContain("<b>");
		expect(sent[0]?.html).toContain("&lt;b&gt;x&lt;/b&gt;@evil.example All good");
		expect(sent[0]?.text).toContain("<b>x</b>@evil.example All good, select the button.");
	});

	it("fails loudly (instead of pretending to send) when email is not configured", async () => {
		const { db, auth } = await setupAdmin({ emailConfigured: false });
		const cookie = await signInCookie(auth);

		await expect(
			auth.api.changeEmail({
				body: { newEmail: NEW_EMAIL, callbackURL: "/admin/settings" },
				headers: new Headers({ cookie }),
			}),
		).rejects.toMatchObject({ message: EMAIL_NOT_CONFIGURED_MESSAGE });
		expect((await db.select().from(user))[0]?.email).toBe(EMAIL);
	});

	// Better Auth 1.7: the second link changes the address whoever opens it, and signs nobody in.
	it.for([true, false])(
		"never signs in the holder of the new-mailbox link (2FA on: %s)",
		async (hasTwoFactor) => {
			const { db, auth, sent } = await setupAdmin();
			let cookie = await signInCookie(auth);
			if (hasTwoFactor) {
				const { totpURI } = await enableTotp(auth, cookie);
				const { headers } = await auth.api.verifyTOTP({
					body: { code: totpFromURI(totpURI) },
					headers: new Headers({ cookie }),
					returnHeaders: true,
				});
				cookie = cookieHeader(headers);
				expect(cookie).toMatch(/session_token=/);
			}
			expect(Boolean((await db.select().from(user))[0]?.twoFactorEnabled)).toBe(hasTwoFactor);

			await auth.api.changeEmail({
				body: { newEmail: NEW_EMAIL, callbackURL: "/admin/settings" },
				headers: new Headers({ cookie }),
			});
			await followLink(auth, linkFrom(sent[0]), cookie);
			const finalLink = linkFrom(sent[1]);
			const sessionCount = (await db.select().from(session)).length;

			// Holding the new mailbox proves the address. It is not a sign-in: no session
			// without the password and, when it is on, the second factor.
			const signedOut = await auth.handler(new Request(finalLink));
			expect(cookieHeader(signedOut.headers)).not.toMatch(/session_token=/);
			expect(await db.select().from(session)).toHaveLength(sessionCount);
			expect((await db.select().from(user))[0]?.email).toBe(NEW_EMAIL);
		},
	);
});
