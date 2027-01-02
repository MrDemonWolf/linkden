// @vitest-environment node
// Route-level tests for the real Worker entry (src/index.ts): middleware order,
// gates, limiters, origin/body guards, upload, image serving, downloads, cron.
// Workers-only modules are mocked; the DB is the in-memory libsql test DB.
import forge from "node-forge";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { MAX_UPLOAD_BODY_SIZE } from "../lib/upload-validation";
import { copyText, fakeBackupBucket } from "./backup-bucket";

const ORIGIN = "https://links.example.com";

const { getSession, authHandler, authState } = vi.hoisted(() => ({
	getSession: vi.fn(),
	authHandler: vi.fn(async (_req: Request) => new Response("auth ok")),
	/** Stands in for @linkden/auth's module-level authConfigProblem. */
	authState: { problem: null as string | null },
}));

vi.mock("@linkden/env/server", () => ({ env: { CORS_ORIGIN: "https://links.example.com" } }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});
vi.mock("@linkden/auth", () => ({
	auth: { api: { getSession }, handler: authHandler },
	get authConfigProblem() {
		return authState.problem;
	},
}));
// packages/api can resolve @linkden/env/server through another link in CI (see
// public-contact.test.ts), so its source module is mocked too.
vi.mock("cloudflare:workers", () => ({ env: { CORS_ORIGIN: "https://links.example.com" } }));

const { db } = await import("@linkden/db");
const { auditLog, block, contactQuota, contactSubmission, siteSettings, user } = await import(
	"@linkden/db/schema/index"
);
const { CONTACT_DAILY_LIMIT } = await import("@linkden/api/utils/contact-quota");
const { readNightlyCopyStatus } = await import("@linkden/api/utils/nightly-copy");
const worker = (await import("../index")).default;

// ─── Fakes ───────────────────────────────────────────────────────────────────
const limiter = (success = true) => ({
	limit: vi.fn(async (_o: { key: string }) => ({ success })),
});

function fakeBucket() {
	const store = new Map<string, { body: Uint8Array; contentType?: string }>();
	return {
		store,
		put: vi.fn(
			async (key: string, value: unknown, opts?: { httpMetadata?: { contentType?: string } }) => {
				const body = new Uint8Array(await new Response(value as BodyInit).arrayBuffer());
				store.set(key, { body, contentType: opts?.httpMetadata?.contentType });
			},
		),
		get: vi.fn(async (key: string) => {
			const o = store.get(key);
			if (!o) return null;
			return {
				body: o.body,
				httpEtag: '"etag-1"',
				httpMetadata: { contentType: o.contentType },
				arrayBuffer: async () => o.body.buffer,
			};
		}),
		delete: vi.fn(async (_key: string | string[]) => {}),
		list: vi.fn(async () => ({ objects: [], truncated: false })),
	};
}

let bucket: ReturnType<typeof fakeBucket>;
const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn(), props: {} };

function envWith(overrides: Record<string, unknown> = {}) {
	return { CORS_ORIGIN: ORIGIN, IMAGES_BUCKET: bucket, ...overrides };
}

function call(path: string, init: RequestInit = {}, env: Record<string, unknown> = envWith()) {
	return worker.fetch(
		new Request(`${ORIGIN}${path}`, init),
		env as never,
		ctx as unknown as ExecutionContext,
	);
}

const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
	method: "POST",
	headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
	body: JSON.stringify(body),
});

const setSetting = (key: string, value: string) =>
	db
		.insert(siteSettings)
		.values({ key, value })
		.onConflictDoUpdate({ target: siteSettings.key, set: { value } });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0, 0]);
const HTML = new TextEncoder().encode("<!DOCTYPE html><script>alert(1)</script>");
const UUID = "123e4567-e89b-42d3-a456-426614174000";
const OTHER_UUID = "9b2f1c3e-4d5a-4b6c-8d7e-0f1a2b3c4d5e";

/** A multipart upload request with an explicit Content-Length, like browsers send. */
async function uploadInit(
	file: { bytes: Uint8Array; name: string; type: string },
	fields: Record<string, string> = { purpose: "avatar" },
	headers: Record<string, string> = { origin: ORIGIN },
): Promise<RequestInit> {
	const fd = new FormData();
	fd.append("file", new File([file.bytes], file.name, { type: file.type }));
	for (const [k, v] of Object.entries(fields)) fd.append(k, v);
	const draft = new Request(ORIGIN, { method: "POST", body: fd });
	const body = await draft.arrayBuffer();
	return {
		method: "POST",
		body,
		headers: {
			"content-type": draft.headers.get("content-type") ?? "",
			"content-length": String(body.byteLength),
			...headers,
		},
	};
}

beforeEach(() => {
	bucket = fakeBucket();
	getSession.mockReset();
	getSession.mockResolvedValue(null);
	authHandler.mockClear();
	ctx.waitUntil.mockClear();
});

afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	await db.delete(auditLog);
	await db.delete(contactQuota);
	await db.delete(contactSubmission);
	await db.delete(siteSettings);
	await db.delete(block);
	await db.delete(user);
});

// ─── Cross-cutting ───────────────────────────────────────────────────────────
describe("security headers + request log", () => {
	it("sets the security headers", async () => {
		const res = await call("/");
		expect(res.status).toBe(200);
		expect(res.headers.get("x-frame-options")).toBe("DENY");
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(res.headers.get("strict-transport-security")).toBe("max-age=31536000");
	});

	it("sends one content security policy on API answers and images", async () => {
		bucket.store.set(`avatar/${UUID}.png`, { body: PNG, contentType: "image/png" });
		for (const path of ["/api/health", `/api/images/avatar/${UUID}.png`]) {
			const res = await call(path);
			expect(res.headers.get("content-security-policy"), path).toBe(
				"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
			);
			expect(res.headers.get("x-content-type-options"), path).toBe("nosniff");
		}
	});

	it("keeps API answers out of search engines, but not images", async () => {
		bucket.store.set(`avatar/${UUID}.png`, { body: PNG, contentType: "image/png" });
		for (const path of ["/api/health", "/api/vcard", "/trpc/public.getSetupStatus"]) {
			expect((await call(path)).headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
		}
		const image = await call(`/api/images/avatar/${UUID}.png`);
		expect(image.headers.get("x-robots-tag")).toBeNull();
	});

	it("keeps every direct answer out of caches unless its route says otherwise", async () => {
		const expectPrivate = async (path: string, status: number, env = envWith()) => {
			const res = await call(path, {}, env);
			expect(res.status, path).toBe(status);
			expect(res.headers.get("cache-control"), path).toBe("private, no-store");
		};
		await expectPrivate("/api/auth/get-session", 200);
		await expectPrivate("/trpc/settings.getAll", 401);
		await expectPrivate("/api/health", 200);
		await expectPrivate("/api/vcard", 404);
		await expectPrivate("/api/vcard", 429, envWith({ RL_PUBLIC: limiter(false) }));
		await expectPrivate(`/api/images/avatar/${OTHER_UUID}.png`, 404);
		await setSetting("vcard_enabled", "true");
		await setSetting("vcard_data", JSON.stringify({ fullName: "Jane Doe" }));
		await expectPrivate("/api/vcard", 200);
	});

	it("answers a preflight for the editor's address only", async () => {
		const preflight = (origin: string) =>
			call("/trpc/blocks.update", {
				method: "OPTIONS",
				headers: { origin, "access-control-request-method": "POST" },
			});
		const good = await preflight(ORIGIN);
		expect(good.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(good.headers.get("access-control-allow-credentials")).toBe("true");
		const evil = await preflight("https://evil.example.com");
		expect(evil.headers.get("access-control-allow-origin")).not.toBe("https://evil.example.com");
		expect(evil.headers.get("access-control-allow-origin")).not.toBe("*");
	});

	it("never logs the query string or the reset-password token", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => {});
		await call("/api/auth/reset-password/tok_secret_123?callbackURL=%2Fadmin%2Freset");
		await call("/api/auth/magic-link/verify?token=magic_secret_456");
		const lines = log.mock.calls.map((args) => args.join(" ")).join("\n");
		expect(lines).toContain("GET /api/auth/reset-password/[redacted] 200");
		expect(lines).not.toContain("tok_secret_123");
		expect(lines).not.toContain("magic_secret_456");
		expect(lines).not.toContain("callbackURL");
	});
});

// ─── Auth gates ──────────────────────────────────────────────────────────────
describe("sign-up gate", () => {
	const signUp = (headers: Record<string, string> = {}, env = envWith()) =>
		call("/api/auth/sign-up/email", post({ email: "a@b.co", password: "x" }, headers), env);

	it("passes the first signup through to Better Auth", async () => {
		expect((await signUp()).status).toBe(200);
		expect(authHandler).toHaveBeenCalledOnce();
	});

	it("closes registration once a user exists", async () => {
		await db.insert(user).values({ id: "u1", name: "Admin", email: "admin@x.co" });
		const res = await signUp();
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ error: "Registration is closed" });
		expect(authHandler).not.toHaveBeenCalled();
	});

	it("spends RL_STRICT budget before the gate", async () => {
		const strict = limiter(false);
		const res = await signUp({}, envWith({ RL_STRICT: strict }));
		expect(res.status).toBe(429);
		expect(strict.limit).toHaveBeenCalledOnce();
	});
});

describe("magic-link gate", () => {
	const send = () => call("/api/auth/sign-in/magic-link", post({ email: "a@b.co" }));
	const verify = () => call("/api/auth/magic-link/verify?token=t");

	it("refuses send and verify when the setting is unset", async () => {
		expect((await send()).status).toBe(403);
		expect((await verify()).status).toBe(403);
		expect(authHandler).not.toHaveBeenCalled();
	});

	it("refuses when the setting is 'false'", async () => {
		await setSetting("magic_link_enabled", "false");
		expect((await send()).status).toBe(403);
	});

	it("passes through when the setting is 'true'", async () => {
		await setSetting("magic_link_enabled", "true");
		expect((await send()).status).toBe(200);
		expect((await verify()).status).toBe(200);
	});
});

describe("unknown tRPC procedures", () => {
	it("returns 404 for an unknown query and mutation", async () => {
		expect((await call("/trpc/nonexistent.read")).status).toBe(404);
		expect((await call("/trpc/nonexistent.write", post({}))).status).toBe(404);
	});
});

// ─── Rate limits ─────────────────────────────────────────────────────────────
describe("rate limits", () => {
	/** What tRPC's client needs to read the code instead of failing to parse the body. */
	const TRPC_LIMITED = {
		error: {
			message: "Too many requests. Wait a minute and try again.",
			code: -32029,
			data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 },
		},
	};

	it.each([
		["/api/auth/request-password-reset", "RL_STRICT", "global:password-reset"],
		["/api/auth/reset-password", "RL_STRICT", null],
		["/api/auth/change-password", "RL_STRICT", null],
		["/api/auth/two-factor/verify-totp", "RL_AUTH", "global:two-factor"],
		["/api/auth/two-factor/verify-backup-code", "RL_AUTH", "global:two-factor"],
	])("limits %s per address with %s", async (path, binding, global) => {
		const headers = { "cf-connecting-ip": "203.0.113.9" };
		const perClient = limiter();
		const shared = limiter();
		await call(path, post({}, headers), envWith({ [binding]: perClient, RL_SIGNIN: shared }));
		expect(perClient.limit.mock.calls).toEqual([[{ key: "203.0.113.9" }]]);
		expect(shared.limit.mock.calls).toEqual(global ? [[{ key: global }]] : []);
		expect(authHandler).toHaveBeenCalledOnce();

		const res = await call(path, post({}, headers), envWith({ [binding]: limiter(false) }));
		expect(res.status).toBe(429);
		expect(authHandler).toHaveBeenCalledOnce();
	});

	// Email sign-in links are off here, so these rows also prove that the limiter runs before the gate.
	it.each([
		["POST", "/api/auth/sign-in/magic-link", "RL_STRICT"],
		["GET", "/api/auth/magic-link/verify?token=t", "RL_STRICT"],
		["GET", "/api/admin/wallet-pass", "RL_STRICT"],
		["POST", "/api/upload", "RL_UPLOAD"],
		["GET", "/api/vcard", "RL_PUBLIC"],
	])("refuses %s %s when %s is used up", async (method, path, binding) => {
		const used = limiter(false);
		const res = await call(path, method === "POST" ? post({}) : {}, envWith({ [binding]: used }));
		expect(res.status).toBe(429);
		expect(used.limit).toHaveBeenCalledOnce();
	});

	it("keys per IP with IPv6 collapsed to /64, then spends a global sign-in token", async () => {
		const auth = limiter();
		const signin = limiter();
		await call(
			"/api/auth/sign-in/email",
			post({ email: "a@b.co", password: "x" }, { "cf-connecting-ip": "2001:db8:1:2:aaaa::1" }),
			envWith({ RL_AUTH: auth, RL_SIGNIN: signin }),
		);
		expect(auth.limit).toHaveBeenCalledWith({ key: "2001:db8:1:2::/64" });
		expect(signin.limit).toHaveBeenCalledWith({ key: "global:sign-in" });
	});

	it("limits the 2FA verify step", async () => {
		const auth = limiter(false);
		const res = await call(
			"/api/auth/two-factor/verify-totp",
			post({ code: "123456" }),
			envWith({ RL_AUTH: auth }),
		);
		expect(res.status).toBe(429);
		expect(authHandler).not.toHaveBeenCalled();
	});

	it("blocks with 429 and never reaches Better Auth when over the limit", async () => {
		const res = await call(
			"/api/auth/sign-in/email",
			post({}),
			envWith({ RL_AUTH: limiter(false) }),
		);
		expect(res.status).toBe(429);
		expect(res.headers.get("retry-after")).toBe("60");
		expect(await res.text()).toBe("Too many requests. Wait a minute and try again.");
		expect(authHandler).not.toHaveBeenCalled();
	});

	it("repeats Better Auth's own retry delay in the standard header", async () => {
		authHandler.mockResolvedValueOnce(
			new Response("slow down", { status: 429, headers: { "X-Retry-After": "7" } }),
		);
		const res = await call("/api/auth/sign-in/email", post({}));
		expect(res.status).toBe(429);
		expect(res.headers.get("retry-after")).toBe("7");
		expect(await res.text()).toBe("slow down");
	});

	it("spends one token per limited procedure in a tRPC batch, wherever it sits", async () => {
		const pub = limiter();
		const auth = limiter();
		await call(
			"/trpc/settings.update,public.trackView,public.trackView?batch=1",
			post({ 0: {}, 1: {}, 2: {} }),
			envWith({ RL_PUBLIC: pub, RL_AUTH: auth }),
		);
		expect(pub.limit).toHaveBeenCalledTimes(2);
		expect(auth.limit).not.toHaveBeenCalled();
	});

	it("rejects the whole batch when a limited procedure inside it is over the limit", async () => {
		const res = await call(
			"/trpc/settings.update,public.submitContact?batch=1",
			post({ 0: {}, 1: {} }),
			envWith({ RL_AUTH: limiter(false) }),
		);
		expect(res.status).toBe(429);
		expect(res.headers.get("retry-after")).toBe("60");
		expect(await res.json()).toEqual([TRPC_LIMITED, TRPC_LIMITED]);
	});

	it("answers one tRPC error object when an unbatched call is over the limit", async () => {
		const res = await call(
			"/trpc/public.submitContact",
			post({}),
			envWith({ RL_AUTH: limiter(false) }),
		);
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual(TRPC_LIMITED);
	});

	it.each(["danger.resetEverything", "settings.sendTestEmail"])(
		"limits %s with RL_STRICT",
		async (procedure) => {
			const strict = limiter(false);
			const res = await call(`/trpc/${procedure}`, post({}), envWith({ RL_STRICT: strict }));
			expect(res.status).toBe(429);
			expect(await res.json()).toEqual(TRPC_LIMITED);
			expect(strict.limit).toHaveBeenCalledOnce();
		},
	);

	it("rejects batches above the size cap before running anything", async () => {
		const pub = limiter();
		const path = Array.from({ length: 21 }, () => "public.trackView").join(",");
		const res = await call(`/trpc/${path}?batch=1`, post({}), envWith({ RL_PUBLIC: pub }));
		expect(res.status).toBe(400);
		expect(pub.limit).not.toHaveBeenCalled();
	});
});

// ─── Contact form over tRPC ──────────────────────────────────────────────────
// The public page posts this unbatched and reads data.code from the answer.
describe("POST /trpc/public.submitContact", () => {
	const fields = {
		firstName: "Ada",
		lastName: "Lovelace",
		email: "ada@example.com",
		message: "Hello",
		consent: true,
	};
	const submit = (body: unknown) => call("/trpc/public.submitContact", post(body));

	beforeEach(async () => {
		await setSetting("contact_form_enabled", "true");
		await db
			.insert(block)
			.values({ id: "form", type: "connect", position: 0, status: "published" });
	});

	it("accepts one unbatched message and stores it", async () => {
		const res = await submit(fields);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ result: { data: { success: true } } });
		expect(await db.select().from(contactSubmission)).toHaveLength(1);
	});

	it("says why it refused, in data.code and data.httpStatus", async () => {
		const invalid = await submit({ ...fields, email: "not an address" });
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toMatchObject({
			error: { data: { code: "BAD_REQUEST", httpStatus: 400 } },
		});

		const day = new Date().toISOString().slice(0, 10);
		await db.insert(contactQuota).values({ id: "site", day, reserved: CONTACT_DAILY_LIMIT });
		const full = await submit(fields);
		expect(full.status).toBe(429);
		expect(await full.json()).toMatchObject({
			error: { data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 } },
		});
		expect(await db.select().from(contactSubmission)).toHaveLength(0);
	});
});

// ─── Origin + body guards ────────────────────────────────────────────────────
describe("same-origin writes", () => {
	it("blocks a cross-site tRPC mutation", async () => {
		const res = await call(
			"/trpc/danger.resetEverything",
			post({}, { origin: "https://evil.example.com" }),
		);
		expect(res.status).toBe(403);
	});

	it("blocks a same-site sibling that omits Origin", async () => {
		const init = post({});
		const headers = new Headers(init.headers);
		headers.delete("origin");
		headers.set("sec-fetch-site", "same-site");
		const res = await call("/trpc/danger.resetEverything", { ...init, headers });
		expect(res.status).toBe(403);
	});

	it("lets the site origin through (tRPC then enforces auth)", async () => {
		const res = await call("/trpc/danger.resetEverything", post({}));
		expect(res.status).toBe(401);
	});

	it("blocks a cross-site upload before any auth or R2 work", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const init = await uploadInit({ bytes: PNG, name: "a.png", type: "image/png" }, undefined, {
			origin: "https://evil.example.com",
		});
		const res = await call("/api/upload", init);
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({
			error:
				"The request didn't come from your site. Open the editor at its usual address, then try again.",
		});
		expect(bucket.put).not.toHaveBeenCalled();
	});
});

describe("body limits", () => {
	it("caps /api/auth bodies", async () => {
		const res = await call("/api/auth/sign-in/email", post({ pad: "x".repeat(70_000) }));
		expect(res.status).toBe(413);
		expect(authHandler).not.toHaveBeenCalled();
	});

	it("counts auth bytes even when Content-Length is understated", async () => {
		const res = await call(
			"/api/auth/sign-in/email",
			post({ pad: "x".repeat(70_000) }, { "content-length": "1" }),
		);
		expect(res.status).toBe(413);
		expect(authHandler).not.toHaveBeenCalled();
	});

	it("leaves room for a backup restore only with a session", async () => {
		const big = { pad: "x".repeat(1_100_000) };
		expect((await call("/trpc/settings.update", post(big))).status).toBe(413);
		expect((await call("/trpc/backup.import", post(big))).status).toBe(413);
		getSession.mockResolvedValue({ user: { id: "u1" } });
		// Over the general cap, under the backup cap: reaches tRPC, which refuses the shape.
		expect((await call("/trpc/backup.import", post(big))).status).toBe(400);
		expect((await call("/trpc/settings.update", post(big))).status).toBe(413);
	});

	it("keeps mixed backup batches within the ordinary body cap", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const big = { pad: "x".repeat(1_100_000) };
		const headerCases: Record<string, string>[] = [{}, { "content-length": "1" }];
		for (const headers of headerCases) {
			const response = await call(
				"/trpc/backup.import,public.trackView?batch=1",
				post(big, headers),
			);
			expect(response.status).toBe(413);
		}
	});

	it.each([
		["/trpc/settings.update", 1_100_000],
		["/trpc/backup.import", 16 * 1024 * 1024],
	])("counts actual bytes for %s despite a false length", async (path, size) => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const response = await call(path, post({ pad: "x".repeat(size) }, { "content-length": "1" }));
		expect(response.status).toBe(413);
	});
});

// ─── Upload ──────────────────────────────────────────────────────────────────
describe("POST /api/upload", () => {
	const png = { bytes: PNG, name: "a.png", type: "image/png" };

	it("401s without a session and writes nothing", async () => {
		expect((await call("/api/upload", await uploadInit(png))).status).toBe(401);
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("503s when image storage is not configured", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const env = envWith({ IMAGES_BUCKET: undefined });
		const upload = await call("/api/upload", await uploadInit(png), env);
		expect(upload.status).toBe(503);
		expect(await upload.json()).toEqual({
			error: "Image storage isn't connected on the server. Deploy LinkDen again to connect it.",
		});
		expect((await call(`/api/images/avatar/${UUID}.png`, {}, env)).status).toBe(503);
	});

	it("refuses anything that isn't a readable upload form, without logging an error", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const send = (contentType: string, body: string) =>
			call("/api/upload", {
				method: "POST",
				body,
				headers: {
					origin: ORIGIN,
					"content-type": contentType,
					"content-length": String(body.length),
				},
			});
		for (const type of ["application/json", "text/plain", "multipart/form-data-x"]) {
			const res = await send(type, "{}");
			expect(res.status, type).toBe(415);
			expect(await res.json()).toEqual({ error: "Send the image as multipart/form-data." });
		}
		for (const type of ["multipart/form-data", "multipart/form-data; boundary=nowhere"]) {
			const res = await send(type, "not a form");
			expect(res.status, type).toBe(400);
			expect(await res.json()).toEqual({ error: "The file didn't arrive. Try again." });
		}
		expect(error).not.toHaveBeenCalled();
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("refuses a form with no file, or with text where the file belongs", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		for (const file of [undefined, "just text"]) {
			const fd = new FormData();
			fd.append("purpose", "avatar");
			if (file) fd.append("file", file);
			const draft = new Request(ORIGIN, { method: "POST", body: fd });
			const body = await draft.arrayBuffer();
			const res = await call("/api/upload", {
				method: "POST",
				body,
				headers: {
					origin: ORIGIN,
					"content-type": draft.headers.get("content-type") ?? "",
					"content-length": String(body.byteLength),
				},
			});
			expect(res.status).toBe(400);
			expect(await res.json()).toEqual({ error: "The file didn't arrive. Try again." });
		}
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("enforces Content-Length before buffering", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const init = await uploadInit(png);
		const headers = new Headers(init.headers);
		headers.delete("content-length");
		headers.set("transfer-encoding", "chunked");
		expect((await call("/api/upload", { ...init, headers })).status).toBe(411);
		headers.delete("transfer-encoding");
		headers.set("content-length", String(6 * 1024 * 1024));
		const tooLarge = await call("/api/upload", { ...init, headers });
		expect(tooLarge.status).toBe(413);
		expect(await tooLarge.json()).toEqual({ error: "It's over 5 MB. Choose a smaller one." });
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("rejects an oversized multipart body despite a false Content-Length", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const init = await uploadInit(png, {
			purpose: "avatar",
			padding: "x".repeat(MAX_UPLOAD_BODY_SIZE),
		});
		const headers = new Headers(init.headers);
		headers.set("content-length", "1");
		expect((await call("/api/upload", { ...init, headers })).status).toBe(413);
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("rejects bytes that don't match the claimed type", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const init = await uploadInit({ bytes: HTML, name: "evil.png", type: "image/png" });
		const res = await call("/api/upload", init);
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({
			error: "This file isn't the image type its name says. Save it again as PNG or JPG.",
		});
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("rejects a claimed type that doesn't fit the file name", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const res = await call("/api/upload", await uploadInit({ ...png, type: "image/gif" }));
		expect(res.status).toBe(400);
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("stores the app's own type for the extension, not the client's alias", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const ico = {
			bytes: new Uint8Array([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0]),
			name: "a.ico",
			type: "image/vnd.microsoft.icon",
		};
		expect((await call("/api/upload", await uploadInit(ico))).status).toBe(200);
		expect([...bucket.store.values()].map((o) => o.contentType)).toEqual(["image/x-icon"]);
	});

	it("stores a valid image and returns its public URL", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const res = await call("/api/upload", await uploadInit(png));
		expect(res.status).toBe(200);
		const { publicUrl } = (await res.json()) as { publicUrl: string };
		expect(publicUrl).toMatch(/^\/api\/images\/avatar\/[0-9a-f-]{36}\.png$/);
		expect(bucket.put).toHaveBeenCalledOnce();
		expect(bucket.delete).not.toHaveBeenCalled();
	});

	it("deletes an unsaved same-purpose upload named in `replaces`", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const replaces = `/api/images/avatar/${UUID}.png`;
		await call("/api/upload", await uploadInit(png, { purpose: "avatar", replaces }));
		expect(bucket.delete).toHaveBeenCalledWith(`avatar/${UUID}.png`);
	});

	it("never deletes an object a saved setting or block still references", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const live = `/api/images/avatar/${UUID}.png`;
		await setSetting("avatar_url", live);
		await call("/api/upload", await uploadInit(png, { purpose: "avatar", replaces: live }));

		const inBlock = `/api/images/avatar/${OTHER_UUID}.png`;
		await db.insert(block).values({
			id: "b1",
			type: "image",
			position: 0,
			config: JSON.stringify({ src: inBlock }),
		});
		await call("/api/upload", await uploadInit(png, { purpose: "avatar", replaces: inBlock }));

		expect(bucket.delete).not.toHaveBeenCalled();
	});

	it("never deletes the owner's saved profile picture", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const image = `/api/images/avatar/${UUID}.png`;
		await db.insert(user).values({ id: "u1", name: "Admin", email: "admin@x.co", image });
		await call("/api/upload", await uploadInit(png, { purpose: "avatar", replaces: image }));
		expect(bucket.delete).not.toHaveBeenCalled();
	});

	it("still succeeds, and deletes nothing, when it can't tell what is in use", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(db, "all").mockRejectedValue(new Error("D1 is busy"));
		const replaces = `/api/images/avatar/${UUID}.png`;
		const res = await call("/api/upload", await uploadInit(png, { purpose: "avatar", replaces }));
		expect(res.status).toBe(200);
		expect(bucket.put).toHaveBeenCalledOnce();
		expect(bucket.delete).not.toHaveBeenCalled();
		expect(error.mock.calls.join()).toContain("delete-replaced");
	});

	it("ignores `replaces` for a different purpose", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const replaces = `/api/images/banner/${UUID}.png`;
		await call("/api/upload", await uploadInit(png, { purpose: "avatar", replaces }));
		expect(bucket.delete).not.toHaveBeenCalled();
	});
});

// ─── Image serving ───────────────────────────────────────────────────────────
describe("GET /api/images/*", () => {
	it("404s key shapes the app never writes without touching R2", async () => {
		expect((await call("/api/images/whatever")).status).toBe(404);
		expect((await call("/api/images/avatar/a/b.png")).status).toBe(404);
		expect((await call("/api/images/avatar/x.svg")).status).toBe(404);
		expect(bucket.get).not.toHaveBeenCalled();
	});

	it("rejects traversal", async () => {
		expect((await call("/api/images/avatar/..%2f..%2fsecret.png")).status).toBe(400);
	});

	it("serves stored images with immutable caching and an ETag", async () => {
		bucket.store.set(`avatar/${UUID}.png`, { body: PNG, contentType: "image/png" });
		const res = await call(`/api/images/avatar/${UUID}.png`);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("image/png");
		expect(res.headers.get("cache-control")).toContain("immutable");
		expect(res.headers.get("etag")).toBe('"etag-1"');
		expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
	});

	it("keeps a copy at the edge under the address without its query", async () => {
		const stored = new Map<string, Response>();
		const cache = {
			match: vi.fn(async (req: Request) => stored.get(req.url)?.clone()),
			put: vi.fn(async (req: Request, res: Response) => {
				stored.set(req.url, res);
			}),
		};
		vi.stubGlobal("caches", { default: cache });
		bucket.store.set(`avatar/${UUID}.png`, { body: PNG, contentType: "image/png" });
		const address = `/api/images/avatar/${UUID}.png`;

		expect((await call(`${address}?x=1`)).status).toBe(200);
		await Promise.all(ctx.waitUntil.mock.calls.map(([work]) => work));
		expect([...stored.keys()]).toEqual([`${ORIGIN}${address}`]);

		const hit = await call(`${address}?x=2`);
		expect(new Uint8Array(await hit.arrayBuffer())).toEqual(PNG);
		expect(hit.headers.get("cache-control")).toContain("immutable");
		expect(hit.headers.get("x-content-type-options")).toBe("nosniff");
		expect(bucket.get).toHaveBeenCalledOnce();

		// A missing image is never kept.
		expect((await call(`/api/images/avatar/${OTHER_UUID}.png`)).status).toBe(404);
		expect(cache.put).toHaveBeenCalledOnce();
	});

	it("serves legacy timestamp keys and 404s missing objects", async () => {
		bucket.store.set("avatar/1712345678901.png", { body: PNG, contentType: "image/png" });
		expect((await call("/api/images/avatar/1712345678901.png")).status).toBe(200);
		expect((await call(`/api/images/avatar/${OTHER_UUID}.png`)).status).toBe(404);
	});
});

// ─── Downloads ───────────────────────────────────────────────────────────────
describe("GET /api/admin/wallet-pass", () => {
	it("401s without a session", async () => {
		expect((await call("/api/admin/wallet-pass")).status).toBe(401);
	});

	it("404s when the wallet pass is disabled", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		expect((await call("/api/admin/wallet-pass")).status).toBe(404);
	});

	it("503s when enabled without signing material", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		await setSetting("wallet_pass_enabled", "true");
		const res = await call("/api/admin/wallet-pass");
		expect(res.status).toBe(503);
		expect(await res.text()).toBe("Check the signing keys, then try again.");
		expect(res.headers.get("cache-control")).toBe("private, no-store");
	});

	it.each([
		["PUBLIC_SITE_URL", { PUBLIC_SITE_URL: "https://public.example/path" }],
		["CORS_ORIGIN", { CORS_ORIGIN: "not an address" }],
	])("names %s when the site address in the barcode is wrong", async (variable, bindings) => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		await setSetting("wallet_pass_enabled", "true");
		await setSetting("wallet_show_qr_code", "true");
		const signing = {
			WALLET_SIGNER_CERT: "cert",
			WALLET_SIGNER_KEY: "key",
			WALLET_WWDR_CERT: "wwdr",
			WALLET_TEAM_ID: "team",
			WALLET_PASS_TYPE_ID: "pass.example",
		};
		const res = await call("/api/admin/wallet-pass", {}, envWith({ ...signing, ...bindings }));
		expect(res.status).toBe(503);
		expect(await res.text()).toBe(`The site address is wrong. Check ${variable} on the server.`);
	});

	it("the signing status says a stored key can't be used", async () => {
		getSession.mockResolvedValue({ user: { id: "u1" } });
		const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 });
		await setSetting(
			"wallet_signer_key",
			forge.pki.encryptRsaPrivateKey(keys.privateKey, "correct horse"),
		);
		// The shape is right, but it is no certificate.
		await setSetting(
			"wallet_signer_cert",
			"-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----",
		);
		const status = async (env?: Record<string, unknown>) => {
			const res = await call("/trpc/wallet.getSigningStatus", {}, envWith(env));
			return ((await res.json()) as { result: { data: unknown } }).result.data;
		};
		expect(await status()).toMatchObject({
			signerCert: false,
			signerKey: false,
			problem: { signerCert: "unreadable", signerKey: "password" },
		});
		expect(await status({ WALLET_SIGNER_KEY_PASSPHRASE: "correct horse" })).toMatchObject({
			signerKey: true,
			problem: { signerCert: "unreadable" },
		});
	});
});

describe("GET /api/vcard", () => {
	it("404s unless vCard is enabled", async () => {
		await setSetting("vcard_data", JSON.stringify({ fullName: "Jane Doe" }));
		expect((await call("/api/vcard")).status).toBe(404);
	});

	it("serves the Branding vCard when there is no vCard block", async () => {
		await setSetting("vcard_enabled", "true");
		await setSetting("vcard_data", JSON.stringify({ fullName: "Jane Doe", email: "j@d.co" }));
		const res = await call("/api/vcard");
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/vcard");
		expect(res.headers.get("content-disposition")).toBe('attachment; filename="jane-doe.vcf"');
		expect(await res.text()).toContain("FN:Jane Doe");
	});

	it.each([
		["José Núñez", "jose-nunez.vcf"],
		["山田", "contact.vcf"],
	])("names the file after the card: %s", async (fullName, file) => {
		await setSetting("vcard_enabled", "true");
		await setSetting("vcard_data", JSON.stringify({ fullName }));
		const res = await call("/api/vcard");
		expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${file}"`);
	});

	it("?block= serves that block's card, and never falls back to another card", async () => {
		await setSetting("vcard_enabled", "true");
		await setSetting("vcard_data", JSON.stringify({ fullName: "Global Card" }));
		await db.insert(block).values([
			{
				id: "card-a",
				type: "vcard",
				position: 0,
				status: "published",
				config: JSON.stringify({ fullName: "Card A" }),
			},
			{
				id: "card-b",
				type: "vcard",
				position: 1,
				status: "published",
				config: JSON.stringify({ fullName: "Card B" }),
			},
			{
				id: "card-later",
				type: "vcard",
				position: 2,
				status: "published",
				config: JSON.stringify({ fullName: "Not Yet" }),
				scheduledStart: new Date(Date.now() + 86_400_000),
			},
		]);
		expect(await (await call("/api/vcard?block=card-b")).text()).toContain("FN:Card B");
		expect((await call("/api/vcard?block=card-later")).status).toBe(404);
		expect((await call("/api/vcard?block=missing")).status).toBe(404);
		expect((await call(`/api/vcard?block=${"x".repeat(101)}`)).status).toBe(404);
		expect((await call("/api/vcard?block=")).status).toBe(404);
		// No id at all is the footer's link: the first live card.
		expect(await (await call("/api/vcard")).text()).toContain("FN:Card A");
	});
});

describe("GET /api/health", () => {
	it("reports ok from the real route", async () => {
		const res = await call("/api/health");
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ status: "ok", database: "ok", auth: "ok" });
	});

	it("names the deployed commit, and only when there is one", async () => {
		const sent = await call("/api/health", {}, envWith({ DEPLOY_SHA: "abc" }));
		expect(await sent.json()).toMatchObject({ commit: "abc" });
		expect(await (await call("/api/health")).json()).not.toHaveProperty("commit");
	});
});

describe("misconfigured BETTER_AUTH_SECRET", () => {
	afterEach(() => {
		authState.problem = null;
	});

	it("503s every session route without touching Better Auth; health stays up and says why", async () => {
		authState.problem = "BETTER_AUTH_SECRET is not set.";
		vi.spyOn(console, "error").mockImplementation(() => {});
		for (const path of [
			"/api/auth/get-session",
			"/trpc/public.getPage",
			"/api/admin/wallet-pass",
		]) {
			expect((await call(path)).status, path).toBe(503);
		}
		// The sign-in page puts this one in brackets inside a sentence, so it has no full stop.
		expect(await (await call("/api/auth/get-session")).json()).toEqual({
			error: "Service unavailable: authentication is misconfigured",
		});
		const upload = await call("/api/upload", { method: "POST", headers: { origin: ORIGIN } });
		expect(upload.status).toBe(503);
		expect(await upload.json()).toEqual({
			error:
				"Sign-in isn't set up correctly on the server. Check BETTER_AUTH_SECRET there, then try again.",
		});
		expect(authHandler).not.toHaveBeenCalled();
		expect(getSession).not.toHaveBeenCalled();

		const health = await call("/api/health");
		expect(health.status).toBe(503);
		expect(await health.json()).toMatchObject({ status: "degraded", auth: "misconfigured" });
	});
});

describe("scheduled()", () => {
	it("keeps the opt-in publication cadence separate from daily retention", async () => {
		await worker.scheduled(
			{ cron: "*/5 * * * *", scheduledTime: Date.now() } as ScheduledController,
			envWith() as never,
			ctx as unknown as ExecutionContext,
		);
		expect(ctx.waitUntil).toHaveBeenCalledOnce();
		await expect(ctx.waitUntil.mock.calls[0]?.[0]).resolves.toEqual({ status: "disabled" });
		expect(bucket.list).not.toHaveBeenCalled();
		ctx.waitUntil.mockClear();
		await worker.scheduled(
			{ cron: "* * * * *" } as ScheduledController,
			envWith() as never,
			ctx as unknown as ExecutionContext,
		);
		expect(ctx.waitUntil).not.toHaveBeenCalled();
	});
	it("copies the database to the backup bucket after the nightly cleanup only", async () => {
		await db.insert(user).values({ id: "u1", name: "Admin", email: "admin@x.co" });
		const backups = fakeBackupBucket();
		const run = async (cron: string) => {
			ctx.waitUntil.mockClear();
			await worker.scheduled(
				{ cron, scheduledTime: Date.now() } as ScheduledController,
				envWith({ BACKUPS_BUCKET: backups.bucket }) as never,
				ctx as unknown as ExecutionContext,
			);
			await Promise.all(ctx.waitUntil.mock.calls.map(([work]) => work));
		};

		await run("*/5 * * * *");
		expect(backups.objects.size).toBe(0);

		await run("0 3 * * *");
		const key = `d1/${new Date().toISOString().slice(0, 10)}.sql`;
		expect([...backups.objects.keys()]).toEqual([key]);
		expect(copyText(backups.objects.get(key))).toContain('INSERT INTO "user"');
		// The cleanup lists the images first; the copy never goes to that bucket.
		expect(bucket.list.mock.invocationCallOrder[0]).toBeLessThan(
			backups.createMultipartUpload.mock.invocationCallOrder[0] ?? 0,
		);
		expect(bucket.put).not.toHaveBeenCalled();
	});

	it("keeps when nightly copies began from the five-minute job", async () => {
		await db.delete(auditLog);
		const createdAt = new Date("2026-01-01T00:00:00.000Z");
		await db
			.insert(user)
			.values({ id: "u1", name: "Admin", email: "admin@x.co", createdAt })
			.onConflictDoUpdate({ target: user.id, set: { createdAt } });
		const deploys = ["2026-12-21T10:00:00.000Z", "2026-12-22T09:00:00.000Z"];
		for (const timestamp of deploys) {
			ctx.waitUntil.mockClear();
			await worker.scheduled(
				{ cron: "*/5 * * * *", scheduledTime: Date.now() } as ScheduledController,
				envWith({
					BACKUPS_BUCKET: fakeBackupBucket().bucket,
					CF_VERSION_METADATA: { timestamp },
				}) as never,
				ctx as unknown as ExecutionContext,
			);
			await Promise.all(ctx.waitUntil.mock.calls.map(([work]) => work));
		}
		const starts = (await db.select().from(auditLog)).filter(
			(entry) => entry.action === "backup.nightly-start",
		);
		expect(starts.map((entry) => entry.createdAt.toISOString())).toEqual([deploys[0]]);
	});

	it("keeps when nightly copies began before the cleanup, which can be cut off", async () => {
		await db.delete(auditLog);
		const createdAt = new Date("2026-01-01T00:00:00.000Z");
		await db
			.insert(user)
			.values({ id: "u1", name: "Admin", email: "admin@x.co", createdAt })
			.onConflictDoUpdate({ target: user.id, set: { createdAt } });
		const backups = fakeBackupBucket().bucket;
		// The Worker reads the clock itself. By the real one, the cleanup in this run would one day
		// delete the row as older than the retention time.
		vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T03:00:00.000Z") });
		onTestFinished(() => void vi.useRealTimers());
		// The cleanup never ends, so the run stops before it writes a run row.
		bucket.list.mockImplementationOnce(() => new Promise<never>(() => {}));
		await worker.scheduled(
			{ cron: "0 3 * * *" } as ScheduledController,
			envWith({
				BACKUPS_BUCKET: backups,
				CF_VERSION_METADATA: { timestamp: "2026-12-21T10:00:00.000Z" },
			}) as never,
			ctx as unknown as ExecutionContext,
		);
		await vi.waitFor(() => expect(bucket.list).toHaveBeenCalled());
		const rows = await db.select().from(auditLog);
		expect(rows.map((row) => [row.action, row.createdAt.toISOString()])).toEqual([
			["backup.nightly-start", "2026-12-21T10:00:00.000Z"],
		]);
		// A deploy after that night, and only then the first look at Settings.
		expect(
			await readNightlyCopyStatus(
				db,
				backups,
				new Date("2026-12-22T12:00:00.000Z"),
				"2026-12-22T09:00:00.000Z",
			),
		).toMatchObject({ state: "missed", missedAt: "2026-12-22T03:00:00.000Z" });
	});

	it("only logs a failed nightly start, and still cleans up and makes the copy", async () => {
		await db
			.insert(user)
			.values({ id: "u1", name: "Admin", email: "admin@x.co" })
			.onConflictDoNothing();
		const backups = fakeBackupBucket();
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
		// The start is the first thing the run reads.
		const select = vi.spyOn(db, "select").mockImplementationOnce(() => {
			throw new Error("D1 is busy");
		});
		try {
			await worker.scheduled(
				{ cron: "0 3 * * *" } as ScheduledController,
				envWith({ BACKUPS_BUCKET: backups.bucket }) as never,
				ctx as unknown as ExecutionContext,
			);
			await expect(ctx.waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined();
			expect(errorLog.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
				expect.objectContaining({ path: "scheduled", step: "nightly-copy-start" }),
			]);
		} finally {
			select.mockRestore();
			errorLog.mockRestore();
		}
		expect(bucket.list).toHaveBeenCalled();
		expect(backups.objects.size).toBe(1);
	});

	it("finishes the nightly run on a Worker without a backup bucket", async () => {
		await worker.scheduled(
			{ cron: "0 3 * * *" } as ScheduledController,
			envWith() as never,
			ctx as unknown as ExecutionContext,
		);
		expect(ctx.waitUntil).toHaveBeenCalledOnce();
		await expect(ctx.waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined();
	});
});
