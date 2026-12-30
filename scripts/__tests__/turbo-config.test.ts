// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// web and api read version.json from outside their packages, so Turbo only
// notices a version bump when the file is a global dependency.
it("rebuilds when version.json changes", () => {
	const turbo = JSON.parse(readFileSync(new URL("../../turbo.json", import.meta.url), "utf8"));
	expect(turbo.globalDependencies).toContain("version.json");
});

// Turbo drops a name that is not listed, and the deploy would run without it.
it("passes every setting of the deploy step on", () => {
	const text = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
	const step = text("../../.github/workflows/deploy.yml")
		.split(/\n(?= {6}- )/)
		.find((part) => part.includes("name: Deploy with Alchemy"))!;
	const names = [...step.matchAll(/^ {10}([A-Z_]+): \$\{\{/gm)].map((match) => match[1]);
	expect(names).toContain("DEPLOY_SHA");
	expect(JSON.parse(text("../../turbo.json")).tasks.deploy.passThroughEnv).toEqual(
		expect.arrayContaining(names),
	);
});

// scripts/ is not a workspace, so Turbo never visits it.
it("type-checks the root scripts in CI", () => {
	const text = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
	const checkTypes = JSON.parse(text("../../package.json")).scripts["check-types"].split(" && ");
	expect(checkTypes).toContain("tsc --noEmit -p scripts");
	expect(checkTypes).toContain("tsc --noEmit -p scripts/design-screenshots");
	expect(text("../../.github/workflows/ci.yml")).toContain("bun run check-types");
});

// The two Next apps wrote their own compiler options and so missed the shared strict flags.
it.each(["apps/web", "apps/docs"])("%s takes the shared strict TypeScript flags", (app) => {
	const text = readFileSync(new URL(`../../${app}/tsconfig.json`, import.meta.url), "utf8");
	expect(text).toContain('"extends": "../../packages/config/tsconfig.base.json"');
	for (const flag of [
		"noUncheckedIndexedAccess",
		"noUnusedLocals",
		"noUnusedParameters",
		"noFallthroughCasesInSwitch",
	])
		expect(text).not.toContain(`"${flag}": false`);
});
