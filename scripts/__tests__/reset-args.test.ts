// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { checkFlags, getArg, requireRemoteForTarget, wranglerRemoteFile } from "../lib/d1";

vi.mock("node:child_process", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:child_process")>()),
	execFileSync: vi.fn(),
}));

// The functions, never the scripts: a failing run must not reach a local database.
describe("reset script arguments", () => {
	it.each([[["--db", "--remote"]], [["--db"]], [["--db="]], [["--db", " "]]])(
		"refuses a flag without a value (%j)",
		(args) => {
			expect(() => getArg(args, "db")).toThrow("--db needs a value.");
		},
	);

	it("reads both forms and leaves an absent flag undefined", () => {
		expect(getArg(["--db", "x"], "db")).toBe("x");
		expect(getArg(["--db=x"], "db")).toBe("x");
		expect(getArg([], "db")).toBeUndefined();
	});

	it("refuses a named database without --remote", () => {
		expect(() => requireRemoteForTarget(["--confirm", "--db", "x"])).toThrow(
			"--db only works with --remote. Nothing was changed.",
		);
		expect(() => requireRemoteForTarget(["--confirm", "--confirm-db=x"])).toThrow(
			"--confirm-db only works with --remote. Nothing was changed.",
		);
		expect(() => requireRemoteForTarget(["--remote", "--db", "x"])).not.toThrow();
		expect(() => requireRemoteForTarget(["--confirm"])).not.toThrow();
	});
});

describe("checkFlags", () => {
	const check = (args: string[]) => () =>
		checkFlags(args, {
			confirm: "boolean",
			remote: "boolean",
			db: "string",
			"confirm-db": "string",
		});

	it.each([
		[["--confirm", "--remtoe"], "Unknown option"],
		[["--remote", "--bd", "qa"], "Unknown option"],
		[["--remote", "--db", "a", "--db=b"], "--db is there twice"],
		[["--confirm", "extra"], "Unexpected argument"],
	])("refuses %j", (args, message) => {
		expect(check(args)).toThrow(message);
	});

	it("takes every known flag once, in both forms", () => {
		expect(check(["--confirm", "--remote", "--db", "x", "--confirm-db=x"])).not.toThrow();
	});

	it.each(["factory-reset.ts", "reset-password.ts"])("%s checks before it resets", (script) => {
		const source = readFileSync(new URL(`../${script}`, import.meta.url), "utf8");
		const main = source.slice(source.indexOf("async function main()"));
		const checked = main.indexOf("checkFlags(args");
		expect(checked).toBeGreaterThan(-1);
		expect(checked).toBeLessThan(main.search(/await (resetRemote|resetLocal|readPassword)\(/));
	});
});

describe("wranglerRemoteFile", () => {
	it.each([false, true])(
		"passes statements in a private file and removes it (wrangler fails: %s)",
		(fails) => {
			let file = "";
			vi.mocked(execFileSync).mockImplementationOnce((_bin, args) => {
				expect(args?.join(" ")).not.toContain("salt:key");
				file = args?.at(-1) ?? "";
				expect(readFileSync(file, "utf8")).toBe("UPDATE a SET b = 'salt:key';\nDELETE FROM c;\n");
				expect(statSync(file).mode & 0o777).toBe(0o600);
				if (fails) throw new Error("exit 1");
				return "";
			});
			const run = () =>
				wranglerRemoteFile("my-db", ["UPDATE a SET b = 'salt:key'", "DELETE FROM c"]);
			if (fails) expect(run).toThrow("wrangler d1 execute failed.");
			else run();
			expect(file).not.toBe("");
			expect(existsSync(file)).toBe(false);
		},
	);

	it.each([false, true])(
		"outlives an interrupt until the file is removed (wrangler fails: %s)",
		(fails) => {
			const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
			const counts = () => signals.map((signal) => process.listenerCount(signal));
			const before = counts();
			let during: number[] = [];
			vi.mocked(execFileSync).mockImplementationOnce(() => {
				during = counts();
				if (fails) throw new Error("SIGINT");
				return "";
			});
			const run = () => wranglerRemoteFile("my-db", ["DELETE FROM c"]);
			if (fails) expect(run).toThrow("wrangler d1 execute failed.");
			else run();
			expect(during).toEqual(before.map((count) => count + 1));
			expect(counts()).toEqual(before);
		},
	);
});
