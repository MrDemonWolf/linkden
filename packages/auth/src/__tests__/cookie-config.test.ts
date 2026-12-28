import * as authSchema from "@linkden/db/schema/auth";
import { createTestDb } from "@linkden/db/testing";
import { beforeEach, describe, expect, it } from "vitest";
import {
	authSecretProblem,
	BETTER_AUTH_DEFAULT_SECRET,
	cookieAttributes,
	getSessionQuery,
	MIN_AUTH_SECRET_LENGTH,
	resolveAuthSecret,
} from "../auth-options";

import { EMAIL, makeAuth as makeTestAuth, PASSWORD } from "./auth-test-utils";

// Locks the production cookie contract: web and API share one origin, so the
// session cookie must be Secure + HttpOnly + SameSite=Lax and host-only (no
// Domain= attribute). Built from the same `createAuthOptions` factory that
// ../index.ts passes to betterAuth() (plugins included), so a drift there
// fails here.

const BASE_URL = "https://l.example.test";

function makeAuth(db: Awaited<ReturnType<typeof createTestDb>>["db"]) {
	return makeTestAuth(db, { baseURL: BASE_URL }).auth;
}

function cookieHeader(setCookies: string[]): string {
	return setCookies.map((c) => c.split(";")[0]).join("; ");
}

function setCookies(headers: Headers): string[] {
	// Runtime Headers has getSetCookie(); the workers-types lib this package
	// compiles against does not declare it yet.
	const cookies = (headers as unknown as { getSetCookie(): string[] }).getSetCookie();
	expect(cookies.length).toBeGreaterThan(0);
	return cookies;
}

function expectSameOriginCookie(cookie: string) {
	expect(cookie).toMatch(/;\s*Secure/i);
	expect(cookie).toMatch(/;\s*HttpOnly/i);
	expect(cookie).toMatch(/;\s*SameSite=Lax/i);
	expect(cookie).not.toMatch(/Domain=/i);
}

describe("session cookie attributes", () => {
	let auth: ReturnType<typeof makeAuth>;

	beforeEach(async () => {
		const { db } = await createTestDb();
		auth = makeAuth(db);
	});

	it("sign-up sets a Secure, HttpOnly, SameSite=Lax, host-only cookie", async () => {
		const { headers } = await auth.api.signUpEmail({
			body: { email: EMAIL, password: PASSWORD, name: "Admin" },
			returnHeaders: true,
		});
		for (const cookie of setCookies(headers)) expectSameOriginCookie(cookie);
	});

	it("sign-in sets the session token with the same attributes and no cached session", async () => {
		await auth.api.signUpEmail({ body: { email: EMAIL, password: PASSWORD, name: "Admin" } });

		const { headers } = await auth.api.signInEmail({
			body: { email: EMAIL, password: PASSWORD },
			returnHeaders: true,
		});
		const cookies = setCookies(headers);
		for (const cookie of cookies) expectSameOriginCookie(cookie);

		// https baseURL => the __Secure- prefix.
		expect(cookies.some((c) => c.startsWith("__Secure-better-auth.session_token="))).toBe(true);
		// session_data is Better Auth's cookie cache: it would outlive a revoked session.
		expect(cookies.filter((c) => c.includes("session_data"))).toEqual([]);
	});

	it("drops Secure for local http dev", () => {
		expect(cookieAttributes("http://localhost:3000").secure).toBe(false);
	});
});

describe("revoked session", () => {
	it("is refused on the next read, with no cookie-cache bypass", async () => {
		const { db } = await createTestDb();
		const auth = makeAuth(db);
		await auth.api.signUpEmail({ body: { email: EMAIL, password: PASSWORD, name: "Admin" } });
		const { headers } = await auth.api.signInEmail({
			body: { email: EMAIL, password: PASSWORD },
			returnHeaders: true,
		});
		const cookie = cookieHeader(setCookies(headers));
		const read = () => auth.api.getSession({ headers: new Headers({ cookie }) });

		expect((await read())?.user.email).toBe(EMAIL);
		await db.delete(authSchema.session);
		expect(await read()).toBeNull();
	});
});

describe("getSessionQuery", () => {
	it("bypasses the cookie cache for every non-GET method", () => {
		expect(getSessionQuery("GET")).toEqual({ disableCookieCache: false });
		expect(getSessionQuery("POST")).toEqual({ disableCookieCache: true });
		expect(getSessionQuery("delete")).toEqual({ disableCookieCache: true });
	});
});

describe("resolveAuthSecret", () => {
	const PROD = "https://l.example.test";
	const STRONG = "k3Q9vZ1xR7mP2wL8tY4nB6cH0sD5fG3jA1eU9iO7";

	it("returns a strong secret unchanged", () => {
		expect(STRONG.length).toBeGreaterThanOrEqual(MIN_AUTH_SECRET_LENGTH);
		expect(resolveAuthSecret(STRONG, PROD)).toBe(STRONG);
	});

	// Better Auth would otherwise fall back to its public default secret, and
	// its own production guard keys off NODE_ENV, which Workers never set.
	it.each([undefined, "", "   "])(
		"throws when the secret is missing (%j), even locally",
		(secret) => {
			expect(() => resolveAuthSecret(secret, PROD)).toThrow(/BETTER_AUTH_SECRET/);
			expect(() => resolveAuthSecret(secret, "http://localhost:3000")).toThrow(
				/BETTER_AUTH_SECRET/,
			);
		},
	);

	it.each([
		"short-secret",
		"ci-placeholder-secret-for-build",
		"better-auth-secret-12345678901234567890",
	])("rejects a weak or placeholder secret (%s) on a deployed base URL", (secret) => {
		expect(() => resolveAuthSecret(secret, PROD)).toThrow(/at least/);
		// An empty or malformed BETTER_AUTH_URL is treated as deployed, not local.
		expect(() => resolveAuthSecret(secret, "")).toThrow(/at least/);
	});

	it("allows the .env.example placeholder for local http dev", () => {
		expect(resolveAuthSecret("your-secret-key-here", "http://localhost:3000")).toBe(
			"your-secret-key-here",
		);
	});
});

describe("authSecretProblem", () => {
	const PROD = "https://l.example.test";

	it("is pure: reports a reason instead of throwing, null when usable", () => {
		expect(authSecretProblem(undefined, PROD)).toMatch(/not set/);
		expect(authSecretProblem("short", PROD)).toMatch(/at least/);
		expect(authSecretProblem(BETTER_AUTH_DEFAULT_SECRET, PROD)).toMatch(/placeholder/);
		expect(authSecretProblem("k3Q9vZ1xR7mP2wL8tY4nB6cH0sD5fG3jA1eU9iO7", PROD)).toBeNull();
		expect(authSecretProblem("dev", "http://localhost:3000")).toBeNull();
	});
});
