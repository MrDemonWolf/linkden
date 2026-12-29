// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveResourceNames } from "../../packages/infra/deploy-config";

// Text checks on the GitHub workflows: a YAML parser is not a root dependency.
const dir = new URL("../../.github/workflows/", import.meta.url);
const names = readdirSync(dir).filter((name) => name.endsWith(".yml"));
const read = (name: string) => readFileSync(new URL(name, dir), "utf8");

/** The indented block under a key, up to the next line indented as much or less. */
function block(source: string, key: string): string {
	const lines = source.split("\n");
	const start = lines.findIndex((line) => line.trim() === key);
	expect(start, `${key} not found`).toBeGreaterThan(-1);
	const indent = lines[start]!.search(/\S/);
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => line.trim() !== "" && line.search(/\S/) <= indent);
	return rest.slice(0, end === -1 ? undefined : end).join("\n");
}

const steps = (source: string) => source.split(/\n(?= {6}- )/).slice(1);

/** Runs a step's script the way Actions does (`bash -e`), with stub commands and no retry delay. */
function runStep(
	workflow: string,
	stepName: string,
	stubs: Record<string, string>,
	env: Record<string, string>,
) {
	const step = steps(read(workflow)).find((text) => text.includes(`name: ${stepName}`))!;
	const script = block(step, "run: |").replace(/^ {10}/gm, "");
	const cwd = mkdtempSync(join(tmpdir(), "linkden-workflow-"));
	try {
		for (const [path, body] of Object.entries(stubs)) {
			mkdirSync(dirname(join(cwd, path)), { recursive: true });
			writeFileSync(join(cwd, path), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
		}
		writeFileSync(join(cwd, "calls"), "");
		const result = spawnSync("bash", ["-e", "-c", script.replace(/sleep \d+/g, "sleep 0")], {
			cwd,
			encoding: "utf8",
			env: {
				PATH: `${cwd}/bin:${process.env.PATH}`,
				GITHUB_STEP_SUMMARY: join(cwd, "summary"),
				...env,
			},
		});
		return {
			status: result.status,
			output: result.stdout + result.stderr,
			calls: readFileSync(join(cwd, "calls"), "utf8").trim().split("\n"),
		};
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

describe("workflows that publish from main wait for CI", () => {
	it.each([
		["release.yml", "release:"],
		["deploy-docs.yml", "build:"],
	])("%s runs only for a commit that passed CI, or by hand from main", (name, job) => {
		const source = read(name);
		const triggers = block(source, "on:");
		expect(triggers).not.toMatch(/^ {2}push:/m);
		expect(triggers).toMatch(
			/^ {2}workflow_run:\n {4}workflows: \["CI"\]\n {4}branches: \[main\]/m,
		);
		const condition = block(block(source, "jobs:"), job).split("runs-on:")[0]!.replace(/\s+/g, " ");
		expect(condition).toContain(
			"(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main') || " +
				"(github.event.workflow_run.conclusion == 'success' && " +
				"github.event.workflow_run.event == 'push' && " +
				"github.event.workflow_run.head_branch == 'main' && " +
				"github.event.workflow_run.head_repository.full_name == github.repository)",
		);
		expect(source).toContain("github.event.workflow_run.head_sha || github.sha");
	});

	it("tags the tested commit, not the tip of main", () => {
		const source = read("release.yml");
		expect(source).toMatch(/ref: \$\{\{ env\.RELEASE_SHA \}\}/);
		expect(source).toContain('--target "$RELEASE_SHA"');
		expect(source).not.toContain("$GITHUB_SHA");
	});

	it("checks CI before a manual release", () => {
		const source = read("release.yml");
		const check = source.indexOf('--commit "$RELEASE_SHA" --status success');
		expect(check).toBeGreaterThan(-1);
		expect(check).toBeLessThan(source.indexOf("gh release create"));
	});

	it.each([
		["the first release", "v1.1.0", "", "--latest"],
		["a newer version", "v1.10.0", "v1.9.0 v1.2.0", "--latest"],
		["an older version whose CI finished late", "v1.1.0", "v1.2.0 v1.0.0", "--latest=false"],
		["a pre-release", "v2.0.0-beta.1", "v1.2.0", "--prerelease"],
	])("marks %s correctly", (_case, tag, published, flag) => {
		const { status, output, calls } = runStep(
			"release.yml",
			"Create the release (idempotent)",
			{
				"bin/gh": `echo "$*" >> calls
case "$2" in
view) exit 1 ;;
list) for tag in $PUBLISHED_TAGS; do echo "$tag"; done ;;
esac`,
			},
			{
				TAG: tag,
				PRERELEASE: String(tag.includes("-")),
				PUBLISHED_TAGS: published,
				GITHUB_REPOSITORY: "owner/repo",
				RELEASE_SHA: "abc",
			},
		);
		expect(status, output).toBe(0);
		const create = calls.find((call) => call.startsWith(`release create ${tag} `))!;
		expect(create.split(" ").filter((arg) => /^--(latest|prerelease)/.test(arg))).toEqual([flag]);
	});
});

describe("deploy restore point", () => {
	it("stops the deploy on a failed read and looks the database up first", () => {
		const source = read("deploy.yml");
		const step = steps(source).find((text) => text.includes("name: Record D1 restore point"))!;
		expect(step).not.toContain("continue-on-error");
		const list = step.indexOf("d1 list --json");
		expect(list).toBeGreaterThan(-1);
		expect(list).toBeLessThan(step.indexOf("d1 time-travel info"));
		expect(step.match(/::error/g)).toHaveLength(2);
	});

	const restorePoint = (dbName: string, env: Record<string, string> = {}) =>
		runStep(
			"deploy.yml",
			"Record D1 restore point",
			{
				"apps/server/node_modules/.bin/wrangler": `echo "$*" >> calls
[ "$2" != "$FAIL" ] || exit 1
case "$2" in
list) echo '[{"name":"linkden-db"},{"name":"linkden-database-runner"}]' ;;
*) echo '{"bookmark":"b1"}' ;;
esac`,
			},
			{ DB_NAME: dbName, FAIL: "", ...env },
		);

	it.each([
		"linkden-database-runner",
		" linkden-database-runner ",
		"linkden-database-runner\n",
		"",
		"  ",
	])("records the database the deploy migrates for LINKDEN_DB_NAME=%j", (value) => {
		const { status, output, calls } = restorePoint(value);
		const { db } = resolveResourceNames("prod", { LINKDEN_DB_NAME: value });
		expect(status, output).toBe(0);
		expect(calls).toEqual(["d1 list --json", `d1 time-travel info ${db} --json`]);
	});

	it("skips only a database that does not exist yet", () => {
		const { status, output, calls } = restorePoint("brand-new");
		expect(status).toBe(0);
		expect(output).toContain("::warning title=No restore point::");
		expect(calls).toEqual(["d1 list --json"]);
	});

	it.each(["list", "time-travel"])("stops the deploy when d1 %s keeps failing", (command) => {
		const { status, output, calls } = restorePoint("linkden-db", { FAIL: command });
		expect(status).toBe(1);
		expect(output).toContain("::error title=No restore point::");
		expect(calls.filter((call) => call.startsWith(`d1 ${command}`))).toHaveLength(3);
	});
});

describe("an older commit never replaces a newer one", () => {
	it.each([
		["the newest commit that passed CI", "new", "identical", 0],
		["a commit newer than the last green one", "new", "ahead", 0],
		["an older commit", "new", "behind", 1],
		["a commit no longer on main", "new", "diverged", 1],
		["an empty list of CI runs", "", "identical", 1],
		["a failed comparison", "new", "", 1],
	])("handles %s", (_case, newest, position, expected) => {
		for (const workflow of ["deploy.yml", "deploy-docs.yml"]) {
			const { status, output } = runStep(
				workflow,
				"Refuse a superseded commit",
				{
					"bin/gh": `if [ "$1" = run ]; then echo "$NEWEST"; else [ -n "$POSITION" ] && echo "$POSITION"; fi`,
				},
				{
					NEWEST: newest,
					POSITION: position,
					DEPLOY_SHA: "abc",
					GITHUB_REPOSITORY: "owner/repo",
				},
			);
			expect(status, output).toBe(expected);
			if (expected) expect(output).toContain("::error title=");
		}
	});

	it("checks before the code is deployed or published", () => {
		const deploy = read("deploy.yml");
		const docs = read("deploy-docs.yml");
		const guard = "name: Refuse a superseded commit";
		expect(deploy).toContain(guard);
		expect(docs).toContain(guard);
		expect(deploy.indexOf(guard)).toBeLessThan(deploy.indexOf("name: Checkout"));
		expect(docs.indexOf(guard)).toBeLessThan(docs.indexOf("uses: actions/deploy-pages@"));
	});

	it.each(["deploy.yml", "deploy-docs.yml", "release.yml"])(
		"%s keeps every waiting run",
		(name) => {
			// The default queue lets a late older run cancel a waiting newer one.
			const concurrency = block(read(name), "concurrency:");
			expect(concurrency).toContain("queue: max");
			expect(concurrency).toContain("cancel-in-progress: false");
		},
	);
});

describe("the database copy", () => {
	const source = read("backup-db.yml");

	it("runs by hand only", () => {
		// The whole block: any other trigger would send the database through GitHub unasked.
		expect(block(source, "on:").trim()).toBe("workflow_dispatch:");
	});

	it("never writes over a nightly copy", () => {
		const uploads = [...source.matchAll(/r2 object put "([^"]+)"/g)].map((match) => match[1]);
		expect(uploads).toEqual(["linkden-backups/d1/manual-$(date -u +%F).sql"]);
	});

	it("is the only workflow that exports the database", () => {
		expect(names.filter((name) => /\bd1 export\b/.test(read(name)))).toEqual(["backup-db.yml"]);
	});
});

describe.each(names)("%s", (name) => {
	const source = read(name);

	it("sets top-level permissions", () => {
		expect(source).toMatch(/^permissions:$/m);
	});

	it("never leaves the token in git config", () => {
		for (const step of steps(source).filter((text) => text.includes("uses: actions/checkout@")))
			expect(step).toContain("persist-credentials: false");
	});

	it("pins Node when it runs wrangler", () => {
		if (!source.includes("node_modules/.bin/wrangler")) return;
		const setup = steps(source).find((text) => text.includes("uses: actions/setup-node@"));
		expect(setup).toContain("node-version-file: .node-version");
	});
});
