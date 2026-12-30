// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// createContext reads the session behind every API call; only the session lookup is mocked.
vi.mock("@linkden/env/server", () => ({ env: {} }));
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@linkden/auth", () => ({ auth: { api: { getSession } } }));

const { createContext } = await import("../context");

const session = { user: { id: "u1" }, session: { id: "s1" } };

function call(method: string) {
	const raw = new Request("https://links.example.com/trpc", {
		method,
		headers: { cookie: "better-auth.session_token=abc" },
	});
	const result = createContext({ context: { req: { raw, method } } as never });
	return { raw, result };
}

beforeEach(() => {
	getSession.mockReset();
});

describe("createContext", () => {
	it.each(["GET", "POST"])(
		"%s reads the session with the request headers and nothing else",
		async (method) => {
			getSession.mockResolvedValue(session);
			const { raw, result } = call(method);
			await expect(result).resolves.toEqual({ session, headers: raw.headers });
			expect(getSession).toHaveBeenCalledTimes(1);
			expect(getSession.mock.calls[0]).toEqual([{ headers: raw.headers }]);
			expect(getSession.mock.calls[0]?.[0].headers).toBe(raw.headers);
		},
	);

	it("hands the signer's check to the router", async () => {
		getSession.mockResolvedValue(session);
		const checkWalletSigning = () => ({});
		const raw = new Request("https://links.example.com/trpc");
		const context = { req: { raw, method: "GET" } } as never;
		await expect(createContext({ context, checkWalletSigning })).resolves.toMatchObject({
			checkWalletSigning,
		});
	});

	it("keeps a missing session null", async () => {
		getSession.mockResolvedValue(null);
		const { raw, result } = call("GET");
		await expect(result).resolves.toEqual({ session: null, headers: raw.headers });
	});

	it("rejects when the session lookup fails", async () => {
		getSession.mockRejectedValue(new Error("D1 down"));
		await expect(call("POST").result).rejects.toThrow("D1 down");
	});
});
