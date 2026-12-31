// @vitest-environment node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("reset-password arguments", () => {
	// The invalid address keeps the script from reaching a database even if the
	// flag were accepted.
	it.each([["--password", "hunter2-secret"], ["--password=hunter2-secret"], ["--password"]])(
		"refuses a password on the command line (%s)",
		(...flag) => {
			const run = spawnSync(
				"bun",
				[
					"--no-install",
					path.join(process.cwd(), "scripts/reset-password.ts"),
					"--email",
					"not-an-email",
					...flag,
				],
				{ encoding: "utf8", timeout: 20_000 },
			);
			expect(run.status, run.stderr).toBe(1);
			expect(run.stderr).toContain("--password is not supported");
			expect(run.stderr).toContain("Use the prompt. A script can use");
			expect(run.stdout + run.stderr).not.toContain("hunter2-secret");
		},
		25_000,
	);

	// Too short, so the script stops before it reaches a database.
	it("says when the password comes from the variable", () => {
		const run = spawnSync(
			"bun",
			[
				"--no-install",
				path.join(process.cwd(), "scripts/reset-password.ts"),
				"--email",
				"owner@example.com",
			],
			{
				encoding: "utf8",
				timeout: 20_000,
				env: { ...process.env, LINKDEN_RESET_PASSWORD: "short" },
			},
		);
		expect(run.status, run.stderr).toBe(1);
		expect(run.stderr).toContain("Using the password from LINKDEN_RESET_PASSWORD.");
	}, 25_000);
});
