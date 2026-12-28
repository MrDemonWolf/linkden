// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// web and api read version.json from outside their packages, so Turbo only
// notices a version bump when the file is a global dependency.
it("rebuilds when version.json changes", () => {
	const turbo = JSON.parse(readFileSync(new URL("../../turbo.json", import.meta.url), "utf8"));
	expect(turbo.globalDependencies).toContain("version.json");
});
