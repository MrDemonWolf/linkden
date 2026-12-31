// @vitest-environment node
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: GitHub expressions, not templates
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { TestSpecification, Vitest } from "vitest/node";
import { resolveResourceNames } from "../../packages/infra/deploy-config";

// Text checks on the GitHub workflows: a YAML parser is not a root dependency.
const dir = new URL("../../.github/workflows/", import.meta.url);
/** GitHub runs both endings. */
const isWorkflow = (name: string) => /\.ya?ml$/.test(name);
const names = readdirSync(dir).filter(isWorkflow);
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

/** Every action from outside this repository, except those pinned to a full commit. */
const unpinned = (source: string) =>
	[...source.matchAll(/uses:[ \t]+(\S+)/g)]
		.map((match) => match[1]!)
		.filter((use) => !use.startsWith("./") && !/@[0-9a-f]{40}$/.test(use));

const steps = (source: string) => source.split(/\n(?= {6}- )/).slice(1);
const jobOf = (source: string, job: string) => block(block(source, "jobs:"), `${job}:`);

/**
 * Runs a step's script the way Actions does (`bash -e`), with stub commands and no retry delay.
 * `setup` is bash that runs first in the same folder.
 */
function runStep(
	workflow: string,
	stepName: string,
	stubs: Record<string, string>,
	env: Record<string, string>,
	setup = "",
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
		const run = `${setup}\n${script.replace(/sleep \d+/g, "sleep 0")}`;
		const result = spawnSync("bash", ["-e", "-c", run], {
			cwd,
			encoding: "utf8",
			env: {
				NODE_ENV: "test",
				PATH: `${cwd}/bin:${process.env.PATH}`,
				GITHUB_STEP_SUMMARY: join(cwd, "summary"),
				...env,
			},
		});
		return {
			status: result.status,
			output: result.stdout + result.stderr,
			calls: readFileSync(join(cwd, "calls"), "utf8").trim().split("\n"),
			summary: existsSync(join(cwd, "summary")) ? readFileSync(join(cwd, "summary"), "utf8") : "",
		};
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

describe("the CI gate", () => {
	const source = read("ci.yml");
	const jobs = [...block(source, "jobs:").matchAll(/^ {2}([\w-]+):$/gm)].map((match) => match[1]!);
	const shards = jobOf(source, "test")
		.match(/^ {8}shard: \[(.*)\]$/m)![1]!
		.split(", ")
		.map(Number);

	it("CI OK always runs and needs every other job", () => {
		const gate = jobOf(source, "ci-ok");
		expect(gate).toMatch(/^ {4}name: CI OK$/m);
		expect(gate).toMatch(/^ {4}if: always\(\)$/m);
		const needs = gate.match(/^ {4}needs: \[(.*)\]$/m)![1]!.split(", ");
		expect(jobs.length).toBeGreaterThan(1);
		expect(needs.sort()).toEqual(jobs.filter((job) => job !== "ci-ok").sort());
	});

	it.each([
		["success", 0],
		["failure", 1],
		["skipped", 1],
		["cancelled", 1],
	])("CI OK with one job that ended in %s exits %i", (result, expected) => {
		const needs = { checks: { result: "success" }, test: { result }, build: { result: "success" } };
		const run = runStep(
			"ci.yml",
			"Every job must have succeeded",
			{},
			{ NEEDS: JSON.stringify(needs) },
		);
		expect(run.status, run.output).toBe(expected);
	});

	it("runs every shard of the matrix with the floors off and a report", () => {
		expect(shards).toEqual(shards.map((_, index) => index + 1));
		const test = jobOf(source, "test");
		expect(test).toMatch(/^ {6}shards: \$\{\{ strategy\.job-total \}\}$/m);
		const step = steps(test).find((text) => text.includes("name: Test shard"))!;
		const command = block(step, "run: >-").replace(/\s+/g, " ");
		expect(command).toContain(
			"bun run test:coverage --shard=${{ matrix.shard }}/${{ strategy.job-total }} ",
		);
		expect(command).toContain(" --coverage.thresholds=false ");
		expect(command).toContain(" --reporter=blob ");
		expect(command).toContain("--outputFile.blob=vitest-blobs/blob-${{ matrix.shard }}.json");
	});

	it("enforces the floors on the merged report, after checking the shards", () => {
		const coverage = jobOf(source, "coverage");
		expect(coverage).toContain("SHARDS: ${{ needs.test.outputs.shards }}");
		const merge = coverage.search(/^ {8}run: bun run test:coverage --merge-reports=vitest-blobs$/m);
		expect(merge).toBeGreaterThan(coverage.indexOf("name: Check that every shard reported"));
		expect(coverage).not.toContain("thresholds=false");
	});

	const report = (shard: number) => `vitest-blobs/blob-${shard}.json`;
	it.each([
		["all reports", "", 0],
		["a missing one", `rm ${report(2)}`, 1],
		["a stray one in place of a missing one", `mv ${report(2)} ${report(9)}`, 1],
		["an extra one", `echo x > ${report(9)}`, 1],
		["an empty one", `: > ${report(2)}`, 1],
		["a folder", `rm ${report(2)}; mkdir ${report(2)}`, 1],
		["a link", `rm ${report(2)}; ln -s blob-1.json ${report(2)}`, 1],
		["an unknown shard count", "SHARDS=", 1],
	])("the report check with %s behaves", (_case, change, expected) => {
		const all = shards.map((shard) => `echo x > ${report(shard)}`).join("\n");
		const { status, output } = runStep(
			"ci.yml",
			"Check that every shard reported",
			{},
			{ SHARDS: String(shards.length) },
			`mkdir vitest-blobs\n${all}\n${change}`,
		);
		expect(status === 0, output).toBe(expected === 0);
	});

	it("the weighted split runs every test file exactly once", async () => {
		const files = Array.from({ length: 25 }, (_, index) => `a/${index}.test.ts`);
		files.push("apps/web/src/app/admin/links/page.test.tsx");
		const argv = process.argv;
		process.argv = [...argv, "--shard=1/4"];
		vi.resetModules();
		const { default: config } = await import("../../vitest.config").finally(() => {
			process.argv = argv;
		});
		const Sequencer = config.test!.sequence!.sequencer!;
		const split = await Promise.all(
			shards.map((index) => {
				const ctx = { config: { root: "/repo", shard: { index, count: shards.length } } };
				return new Sequencer(ctx as unknown as Vitest).shard(
					files.map((file) => ({ moduleId: `/repo/${file}` }) as TestSpecification),
				);
			}),
		);
		const ran = split.flat().map((spec) => spec.moduleId.replace("/repo/", ""));
		expect(ran.sort()).toEqual([...files].sort());
		// The slow file outweighs all the others together, so it gets a shard to itself.
		expect(Math.min(...split.map((specs) => specs.length))).toBe(1);
	});
});

describe("workflows that publish from main wait for CI", () => {
	const passedCi =
		"github.event.workflow_run.conclusion == 'success' && " +
		"github.event.workflow_run.event == 'push' && " +
		"github.event.workflow_run.head_branch == 'main' && " +
		"github.event.workflow_run.head_repository.full_name == github.repository";
	const orByHand = `(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main') || (${passedCi})`;
	it.each([
		["deploy.yml", "deploy", passedCi],
		["release.yml", "release", orByHand],
		["deploy-docs.yml", "build", orByHand],
	])("%s runs only for a commit that passed CI, or by hand from main", (name, job, condition) => {
		const source = read(name);
		const triggers = block(source, "on:");
		expect(triggers).not.toMatch(/^ {2}push:/m);
		expect(triggers).toMatch(
			/^ {2}workflow_run:\n {4}workflows: \["CI"\]\n {4}branches: \[main\]/m,
		);
		expect(block(jobOf(source, job), "if: >-").trim().replace(/\s+/g, " ")).toBe(condition);
	});

	const tested = "${{ github.event.workflow_run.head_sha }}";
	const testedOrTip = "${{ github.event.workflow_run.head_sha || github.sha }}";
	it.each([
		["deploy.yml", "name: Refuse a superseded commit", "DEPLOY_SHA", tested],
		["deploy.yml", "uses: actions/checkout@", "ref", tested],
		["deploy.yml", "name: Deploy with Alchemy", "DEPLOY_SHA", tested],
		["deploy.yml", "name: Smoke test production", "DEPLOY_SHA", tested],
		["deploy-docs.yml", "uses: actions/checkout@", "ref", testedOrTip],
		["deploy-docs.yml", "name: Require successful CI", "DEPLOY_SHA", "${{ github.sha }}"],
		["deploy-docs.yml", "name: Refuse a superseded commit", "DEPLOY_SHA", testedOrTip],
		["release.yml", "uses: actions/checkout@", "ref", "${{ env.RELEASE_SHA }}"],
	])("%s, %s: acts on the right commit", (name, title, key, value) => {
		const step = steps(read(name)).find((text) => text.includes(title))!;
		const lines = step.split("\n").map((line) => line.trim());
		expect(lines.filter((line) => line.startsWith(`${key}: `))).toEqual([`${key}: ${value}`]);
	});

	it("tags the tested commit, not the tip of main", () => {
		const source = read("release.yml");
		expect(source.match(/^ *RELEASE_SHA: .*$/gm)).toEqual([`      RELEASE_SHA: ${testedOrTip}`]);
		expect(source).toContain('--target "$RELEASE_SHA"');
		expect(source).not.toContain("$GITHUB_SHA");
	});

	it.each([
		["release.yml", "release", "gh release create"],
		["deploy-docs.yml", "deploy", "uses: actions/deploy-pages@"],
	])("%s needs a green CI run for the exact commit of a manual run", (name, job, publish) => {
		const jobText = jobOf(read(name), job);
		const title = "Require successful CI for this exact main commit";
		expect(jobText).toMatch(/^ {6}actions: read$/m);
		expect(jobText.indexOf(title)).toBeGreaterThan(-1);
		expect(jobText.indexOf(title)).toBeLessThan(jobText.indexOf(publish));
		expect(steps(jobText).find((text) => text.includes(title))).toContain(
			"if: github.event_name == 'workflow_dispatch'",
		);
		for (const [answer, expected] of [
			["echo 1", 0],
			["echo 0", 1],
			["exit 0", 1],
			["exit 1", 1],
		] as const) {
			const { status, output, calls } = runStep(
				name,
				title,
				{ "bin/gh": `echo "$*" >> calls\n${answer}` },
				{ RELEASE_SHA: "abc", DEPLOY_SHA: "abc", GITHUB_REPOSITORY: "owner/repo" },
			);
			expect(status, output).toBe(expected);
			expect(calls).toEqual([
				"run list --repo owner/repo --workflow ci.yml --branch main --event push --commit abc --status success --json headSha --jq length",
			]);
		}
	});

	it.each([
		["1.2.0", 0],
		["1.2.0-beta.1", 0],
		["1.2", 1],
		["", 1],
		["1.2.0\ntag=other", 1],
	])("reading version %j exits %i", (version, expected) => {
		const { status, output } = runStep(
			"release.yml",
			"Read version.json",
			{},
			{ FILE: JSON.stringify({ version }), GITHUB_OUTPUT: "output" },
			`echo "$FILE" > version.json`,
		);
		expect(status, output).toBe(expected);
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

	it.each([
		["on this commit", ["v1.1.0"], "abc", 0],
		["on another commit", ["v1.1.0"], "def", 1],
		["it cannot read", ["v1.1.0"], "", 1],
		["that only starts the same", ["v1.1.0-beta.1"], "def", 0],
	])("with a tag %s and no release behaves", (_case, tags, tagged, expected) => {
		const { status, output, calls } = runStep(
			"release.yml",
			"Create the release (idempotent)",
			{
				"bin/gh": `echo "$*" >> calls
case "$1 $2" in
"release view") exit 1 ;;
"api repos/owner/repo/git/matching-refs/tags/v1.1.0") echo "$REFS" | jq -r "$4" ;;
"api repos/owner/repo/commits/refs/tags/v1.1.0") [ -n "$TAG_COMMIT" ] && echo "$TAG_COMMIT" ;;
esac`,
			},
			{
				TAG: "v1.1.0",
				PRERELEASE: "false",
				REFS: JSON.stringify(tags.map((tag) => ({ ref: `refs/tags/${tag}` }))),
				TAG_COMMIT: tagged,
				GITHUB_REPOSITORY: "owner/repo",
				RELEASE_SHA: "abc",
			},
		);
		expect(status, output).toBe(expected);
		expect(calls.some((call) => call.startsWith("release create"))).toBe(expected === 0);
	});
});

describe("deploy restore point", () => {
	it("stops the deploy on a failed read and looks the database up first", () => {
		const source = read("deploy.yml");
		const step = steps(source).find((text) => text.includes("name: Record D1 restore point"))!;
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
list) echo "$LIST" ;;
*) echo "$INFO" ;;
esac`,
			},
			{
				DB_NAME: dbName,
				FAIL: "",
				LIST: '[{"name":"linkden-db"},{"name":"linkden-database-runner"}]',
				INFO: '{"bookmark":"b1"}',
				...env,
			},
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

	it.each([
		["INFO", "{}"],
		["INFO", '{"bookmark":""}'],
		["INFO", '{"bookmark":null}'],
		["INFO", ""],
		["LIST", "{}"],
		["LIST", '[{"uuid":"x"}]'],
		["LIST", ""],
	])("stops the deploy when wrangler succeeds with %s=%j", (name, value) => {
		const { status, output } = restorePoint("linkden-db", { [name]: value });
		expect(status, output).toBe(1);
		expect(output).toContain("::error title=No restore point::");
	});

	it.each([
		["brand-new", {}],
		["linkden-db", { LIST: "[]" }],
	])("skips only a database that does not exist yet (%s, %j)", (dbName, env) => {
		const { status, output, calls } = restorePoint(dbName, env);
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
	type Run = { sha: string; attempts: (string | null)[] };
	const own: Run = { sha: "abc", attempts: ["success"] };
	const newer = (...attempts: Run["attempts"]): Run => ({ sha: "new", attempts });
	const guard = (workflow: string, runs: Run[], fail = "", answer = "") =>
		runStep(
			workflow,
			"Refuse a superseded commit",
			{
				// Answers like the API, and runs the script's own --jq on it.
				"bin/gh": `set -o pipefail
echo "$*" >> calls
[ "$1 $3" = "api --jq" ] || exit 9
case "$2" in
"$FAIL") [ "$ANSWER" != empty ] || exit 0; echo '{"message":"Not Found"}'; exit 1 ;;
"repos/owner/repo/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=100") echo "$RUNS" ;;
repos/owner/repo/actions/runs/*/attempts/*)
	echo "$RUNS" | jq -e --arg path "$2" '.attempts[$path]' ;;
*) exit 9 ;;
esac | jq -r "$4"`,
			},
			{
				RUNS: JSON.stringify({
					workflow_runs: runs.map(({ sha, attempts }, id) => ({
						id,
						run_attempt: attempts.length,
						conclusion: attempts.at(-1),
						head_sha: sha,
					})),
					attempts: Object.fromEntries(
						runs.flatMap(({ attempts }, id) =>
							attempts.map((conclusion, index) => [
								`repos/owner/repo/actions/runs/${id}/attempts/${index + 1}`,
								{ conclusion },
							]),
						),
					),
				}),
				FAIL: fail,
				ANSWER: answer,
				DEPLOY_SHA: "abc",
				GITHUB_REPOSITORY: "owner/repo",
			},
		);

	const list = "repos/owner/repo/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=100";
	const superseded = "::error title=Superseded::new ";
	const unread = "::error title=Could not check for a newer commit::Could not read";
	it.each<[string, Run[], string, string?]>([
		["the newest commit", [own, { sha: "older", attempts: ["success"] }], ""],
		["a newer commit that passed", [newer("success"), own], superseded],
		["a newer commit that failed", [newer("failure"), own], ""],
		["a newer commit still in its first run", [newer(null), own], ""],
		["a newer commit that passed and is being re-run", [newer("success", null), own], superseded],
		[
			"a newer commit that passed and then failed twice",
			[newer("success", "failure", "failure"), own],
			superseded,
		],
		["a newer commit that failed every time", [newer("failure", "failure"), own], ""],
		[
			"a green commit behind a newer red one",
			[{ sha: "red", attempts: ["failure"] }, newer("success"), own],
			superseded,
		],
		[
			"a commit that is not in the list",
			[{ sha: "red", attempts: ["failure"] }],
			"::error title=Could not check for a newer commit::abc is not among",
		],
		["no CI runs at all", [], unread],
		["a failed list", [own], unread, list],
		[
			"a failed look at an earlier attempt",
			[newer("success", "failure"), own],
			unread,
			"repos/owner/repo/actions/runs/0/attempts/1",
		],
	])("handles %s", (_case, runs, error, fail) => {
		// An empty answer that gh calls a success must stop the job like an error does.
		for (const workflow of ["deploy.yml", "deploy-docs.yml"])
			for (const answer of fail ? ["error", "empty"] : [""]) {
				const { status, output, calls } = guard(workflow, runs, fail, answer);
				expect(status, output).toBe(error ? 1 : 0);
				expect(output).toContain(error || "No newer main commit has passed CI.");
				expect(calls[0]).toContain(`api ${list} --jq `);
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

	it.each([
		["deploy.yml", "deploy"],
		["deploy-docs.yml", "deploy"],
		["release.yml", "release"],
		["publish-public.yml", "publish"],
	])("%s keeps every waiting run", (name, job) => {
		const source = read(name);
		// On the job: a run its `if` skips must not take the place of a waiting one.
		expect(source.match(/^ *concurrency:$/gm)).toEqual(["    concurrency:"]);
		// The default queue lets a late older run cancel a waiting newer one.
		const concurrency = block(jobOf(source, job), "concurrency:");
		expect(concurrency).toContain("queue: max");
		expect(concurrency).toContain("cancel-in-progress: false");
	});
});

describe("the deploy's first and last checks", () => {
	it("names each missing setting as the kind the workflow reads", () => {
		const { status, summary } = runStep(
			"deploy.yml",
			"Preflight — required secrets and variables",
			{},
			{ LINKDEN_SERVING_MODE: "split" },
		);
		expect(status).toBe(1);
		const listed = [...summary.matchAll(/- `(\w+)` \((secret|variable)\)/g)];
		expect(listed).toHaveLength(11);
		for (const [, name, kind] of listed)
			expect(read("deploy.yml")).toContain(
				`${name}: \${{ ${kind === "variable" ? "vars" : "secrets"}.${name} }}`,
			);
	});

	const page = '<html><div class="ld-page flex min-h-dvh flex-col"></div></html>';
	const health = (version: string, commit = "new") =>
		JSON.stringify({ status: "ok", database: "ok", auth: "ok", email: "missing", version, commit });
	it.each<[string, string, string, number, string?, string?]>([
		["the deployed version", health("1.2.0"), "", 0],
		["a site nobody has set up", health("1.2.0"), "", 0, "307 https://links.example/admin/setup"],
		["a redirect elsewhere", health("1.2.0"), "", 1, "302 https://other.example/"],
		[
			"a contact block's line for visitors without JavaScript",
			health("1.2.0"),
			"",
			0,
			"200 ",
			page.replace("</div>", "<noscript>Then load this page again.</noscript></div>"),
		],
		[
			"an answer without the page",
			health("1.2.0"),
			"",
			1,
			"200 ",
			'<html id="__next_error__"></html>',
		],
		["the old commit of the same version at first", health("1.2.0", "old"), "", 0],
		["the old commit of the same version for good", health("1.2.0", "old"), "stale", 1],
		["the old version at first", health("1.1.0"), "", 0],
		["the old version for good", health("1.1.0"), "stale", 1],
		["no health answer", "", "health", 1],
		["a share image cut off after its headers", health("1.2.0"), "og", 1],
		["the old web Worker at first", health("1.2.0"), "web-first", 0],
		["the old web Worker for good", health("1.2.0"), "web", 1],
	])(
		"the smoke test with %s behaves",
		(_case, first, broken, expected, home = "200 ", body = page) => {
			const { status, output } = runStep(
				"deploy.yml",
				"Smoke test production",
				{
					"bin/curl": `url="\${!#}"
echo "$url" >> calls
case "$url" in
*/api/health)
	[ "$BROKEN" != health ] || exit 22
	if [ "$BROKEN" = stale ] || [ "$(grep -c health calls)" = 1 ]; then echo "$FIRST"; else echo "$NEXT"; fi ;;
*/BUILD_ID)
	if [ "$BROKEN" = web ]; then echo old
	elif [ "$BROKEN" = web-first ] && [ "$(grep -c BUILD_ID calls)" = 1 ]; then exit 22
	else echo build-2; fi ;;
*/og*) printf '200 image/png'; [ "$BROKEN" != og ] || exit 18 ;;
*) echo "$HOME_BODY" > home.html; printf '%s' "$HOME_REPLY" ;;
esac`,
				},
				{
					FIRST: first,
					NEXT: health("1.2.0"),
					BROKEN: broken,
					HOME_REPLY: home,
					HOME_BODY: body,
					DEPLOY_SHA: "new",
					SITE_URL: "https://links.example",
					SERVER_URL: "https://links.example",
				},
				`echo '{ "version": "1.2.0" }' > version.json
mkdir -p apps/web/.open-next/assets
printf build-2 > apps/web/.open-next/assets/BUILD_ID`,
			);
			expect(status, output).toBe(expected);
		},
	);

	it("asks the admin site for the build in split mode, and shows the Access token only there", () => {
		const { status, output, calls } = runStep(
			"deploy.yml",
			"Smoke test production",
			{
				"bin/curl": `url="\${!#}"
case "$*" in *"--header @"*) echo "token $url" >> calls ;; *) echo "plain $url" >> calls ;; esac
case "$url" in
*/api/health) echo "$HEALTH" ;;
*/BUILD_ID) echo build-2 ;;
*/og*) printf '200 image/png' ;;
*) echo "$HOME_BODY" > home.html; printf '200 ' ;;
esac`,
			},
			{
				HEALTH: health("1.2.0"),
				HOME_BODY: page,
				DEPLOY_SHA: "new",
				LINKDEN_SERVING_MODE: "split",
				SITE_URL: "https://links.example",
				ADMIN_SITE_URL: "https://admin.example",
				CF_ACCESS_CLIENT_ID: "id",
				CF_ACCESS_CLIENT_SECRET: "secret",
			},
			`echo '{ "version": "1.2.0" }' > version.json
mkdir -p apps/web/.open-next/assets
printf build-2 > apps/web/.open-next/assets/BUILD_ID`,
		);
		expect(status, output).toBe(0);
		expect(calls.map((call) => call.replace(/\?.*/, ""))).toEqual([
			"token https://admin.example/api/health",
			"token https://admin.example/BUILD_ID",
			"plain https://links.example/",
			"token https://admin.example/og",
		]);
	});

	it("looks for the wrapper the public page really draws", () => {
		const source = readFileSync(
			new URL("../../apps/web/src/components/public/public-page-content.tsx", import.meta.url),
			"utf8",
		);
		expect(source).toContain('"ld-page flex min-h-dvh flex-col"');
		expect(read("deploy.yml")).toContain(`grep -q 'class="ld-page' home.html`);
	});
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

	it.each([
		[" linkden-database-runner ", "linkden-database-runner"],
		["", "linkden-db"],
	])("copies the database the deploy migrates when the variable is '%s'", (DB_NAME, expected) => {
		const { status, output, calls } = runStep(
			"backup-db.yml",
			"Export D1 and upload to R2",
			{
				"apps/server/node_modules/.bin/wrangler": `echo "$1 $2 [$3]" >> calls
[ "$1" != d1 ] || echo 'INSERT INTO "user" VALUES(1);' > backup.sql`,
			},
			{ DB_NAME },
		);
		expect(status, output).toBe(0);
		expect(calls[0]).toBe(`d1 export [${expected}]`);
	});

	it("is the only workflow that exports the database", () => {
		expect(names.filter((name) => /\bd1 export\b/.test(read(name)))).toEqual(["backup-db.yml"]);
	});
});

describe("browser tests", () => {
	it("run on every pull request and on pushes, with the signed-in specs on", () => {
		const source = read("e2e.yml");
		const on = block(source, "on:");
		expect(on).toContain("pull_request:");
		expect(on).toContain("branches: [main, dev]");
		for (const name of ["PW_ADMIN_REVIEW", "PW_ADMIN_WRITES", "PW_SEED_ADMIN"])
			expect(source).toContain(`${name}: "1"`);
		const job = jobOf(source, "e2e");
		expect(job).toMatch(/^ {4}name: Playwright$/m);
		expect(job).not.toMatch(/^ {4}if:/m);
		expect(source).toContain('PW_BUILT: "1"');
		expect(source.indexOf("name: Build the web app")).toBeLessThan(source.indexOf("PW_BUILT"));
	});

	it("are switched on by 1 only, and delete only the two blocks they made", () => {
		const e2e = new URL("../../e2e/", import.meta.url);
		const source = (name: string) => readFileSync(new URL(name, e2e), "utf8");
		// PW_ADMIN_WRITES=0 is a string too, and a string counts as true.
		for (const name of readdirSync(e2e).filter((file) => file.endsWith(".ts")))
			expect(source(name), name).not.toMatch(/!process\.env\.PW_/);
		expect(source("main-job.spec.ts")).not.toContain("startsWith(");
	});

	it("fail when a test passes only on a second try", () => {
		const config = readFileSync(new URL("../../playwright.config.ts", import.meta.url), "utf8");
		expect(config).toContain("failOnFlakyTests: !!process.env.CI,");
	});

	it("start the built app when the workflow asks for it", () => {
		const config = readFileSync(new URL("../../playwright.config.ts", import.meta.url), "utf8");
		expect(config).toContain('process.env.PW_BUILT === "1" ? "start" : "dev"');
		expect(config).toContain("next ${NEXT_COMMAND} ");
	});
});

describe("action pins", () => {
	it("reads a workflow with either ending", () => {
		expect(["ci.yml", "ci.yaml", "README.md"].filter(isWorkflow)).toEqual(["ci.yml", "ci.yaml"]);
	});

	it("tells a tag from a commit", () => {
		expect(unpinned("uses: actions/checkout@v6")).toEqual(["actions/checkout@v6"]);
		expect(unpinned("uses:  actions/checkout@v6")).toEqual(["actions/checkout@v6"]);
		expect(unpinned(`uses: actions/checkout@${"a".repeat(40)}`)).toEqual([]);
	});

	it("pins every action of the shared setup to a commit", () => {
		expect(unpinned(read("../actions/setup/action.yml"))).toEqual([]);
	});
});

describe.each(names)("%s", (name) => {
	const source = read(name);

	it("sets top-level permissions", () => {
		expect(source).toMatch(/^permissions:$/m);
	});

	it("lets no step fail quietly, the advisory scan included", () => {
		expect(source).not.toContain("continue-on-error");
	});

	it("pins every action to a commit", () => {
		expect(unpinned(source)).toEqual([]);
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
