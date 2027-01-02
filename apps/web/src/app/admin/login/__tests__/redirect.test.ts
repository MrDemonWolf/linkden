import { describe, expect, it } from "vitest";
import { safeAdminRedirect, signInFrom } from "../redirect";

const LONG_ID = "a".repeat(100);

describe("safeAdminRedirect", () => {
	it.each([
		["/admin/inbox", "/admin/inbox"],
		["/admin/settings/email", "/admin/settings/email"],
		["/admin/design/", "/admin/design"],
		["/admin", "/admin"],
		// Setup sends a signed-in owner on by itself.
		["/admin/setup", "/admin/setup"],
		["/admin/inbox?message=0b8f-A1", "/admin/inbox?message=0b8f-A1"],
		[`/admin/inbox?message=${LONG_ID}`, `/admin/inbox?message=${LONG_ID}`],
	])("returns the requested admin path %s", (from, expected) => {
		expect(safeAdminRedirect(from)).toBe(expected);
	});

	it.each([
		null,
		undefined,
		"",
		"https://evil.example/admin",
		"//evil.example/admin",
		"/\\evil.example",
		"/admin/../../evil",
		"/administrator",
		"/admin//evil.example",
		"/admin/inbox?x=https://evil.example",
		"/admin/inbox#frag",
		"/admin/inbox?message=",
		"/admin/inbox?message=a&x=1",
		"/admin/inbox?message=a#frag",
		"/admin/inbox?message=a%2F..",
		"/admin/inbox?message=a\n",
		`/admin/inbox?message=${LONG_ID}a`,
		"/admin/links?message=a",
		"/admin/setup?test=true",
		"javascript:alert(1)",
		"/admin/login",
		"/admin/reset-password",
		"/admin/login/extra",
		"/",
	])("falls back to /admin for %s", (from) => {
		expect(safeAdminRedirect(from)).toBe("/admin");
	});
});

describe("signInFrom", () => {
	it.each([
		["/admin/inbox", "message=abc-1", "/admin/inbox?message=abc-1"],
		["/admin/inbox", "message=abc-1&filter=unread", "/admin/inbox?message=abc-1"],
		["/admin/inbox", "message=//evil.example", "/admin/inbox"],
		["/admin/inbox", "filter=unread", "/admin/inbox"],
		["/admin/links", "message=abc-1", "/admin/links"],
	])("%s?%s becomes %s", (path, query, expected) => {
		const from = signInFrom(path, new URLSearchParams(query));
		expect(from).toBe(expected);
		expect(safeAdminRedirect(from)).toBe(expected);
	});
});
