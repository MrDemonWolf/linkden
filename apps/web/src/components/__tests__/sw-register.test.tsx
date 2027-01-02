import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SwRegister } from "../sw-register";

const retire = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../public/retire-service-worker", () => ({ retireLegacyPublicWorker: retire }));

afterEach(() => {
	cleanup();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("service worker registration", () => {
	it("retires an old production worker when development starts", async () => {
		vi.stubEnv("NODE_ENV", "development");
		const register = vi.fn();
		vi.stubGlobal("navigator", { serviceWorker: { register } });
		render(<SwRegister />);
		await waitFor(() => expect(retire).toHaveBeenCalledOnce());
		expect(register).not.toHaveBeenCalled();
	});
	it("keeps production registration and versioning", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("NEXT_PUBLIC_APP_VERSION", "0.5.0");
		const register = vi.fn(async () => ({}));
		vi.stubGlobal("navigator", { serviceWorker: { register, getRegistrations: async () => [] } });
		render(<SwRegister />);
		await waitFor(() => expect(register).toHaveBeenCalledWith("/sw.js?v=0.5.0", { scope: "/" }));
		expect(retire).not.toHaveBeenCalled();
	});
	const registered = (scope: string, active: string, waiting?: string) => ({
		scope: `https://site.test${scope}`,
		active: { scriptURL: `https://site.test${active}` },
		waiting: waiting ? { scriptURL: `https://site.test${waiting}` } : null,
		installing: null,
		unregister: vi.fn(async () => true),
	});
	it("removes only its own old admin worker", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const old = registered("/admin", "/sw.js");
		const others = [
			registered("/", "/sw.js"),
			registered("/admin", "/sw.js", "/other.js"),
			registered("/admin", "/other.js"),
			registered("/shop/", "/shop/sw.js"),
			registered("/shop/", "/sw.js"),
		];
		vi.stubGlobal("navigator", {
			serviceWorker: { register: async () => ({}), getRegistrations: async () => [...others, old] },
		});
		render(<SwRegister />);
		await waitFor(() => expect(old.unregister).toHaveBeenCalledOnce());
		for (const other of others) expect(other.unregister).not.toHaveBeenCalled();
	});
	it("leaves no unhandled rejection when the old worker cannot be removed", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const unhandled = vi.fn();
		process.on("unhandledRejection", unhandled);
		let calls = 0;
		const old = {
			...registered("/admin", "/sw.js"),
			// Not a spy: a spy handles the rejection itself, and the test would pass whatever the code does.
			unregister: async () => {
				calls++;
				throw new Error("refused");
			},
		};
		vi.stubGlobal("navigator", {
			serviceWorker: { register: async () => ({}), getRegistrations: async () => [old] },
		});
		render(<SwRegister />);
		await waitFor(() => expect(calls).toBe(1));
		await new Promise((done) => setTimeout(done, 20));
		process.off("unhandledRejection", unhandled);
		expect(unhandled).not.toHaveBeenCalled();
	});
	it("waits for the page to finish loading, and not after it has gone", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const readyState = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
		const register = vi.fn(async () => ({}));
		vi.stubGlobal("navigator", { serviceWorker: { register, getRegistrations: async () => [] } });

		const gone = render(<SwRegister />);
		gone.unmount();
		window.dispatchEvent(new Event("load"));
		expect(register).not.toHaveBeenCalled();

		render(<SwRegister />);
		expect(register).not.toHaveBeenCalled();
		window.dispatchEvent(new Event("load"));
		window.dispatchEvent(new Event("load"));
		expect(register).toHaveBeenCalledOnce();
		readyState.mockRestore();
	});
});
