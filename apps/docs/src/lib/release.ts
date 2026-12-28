import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** Reads a repository file while the page is built. turbo.json lists each one as a build input. */
function repositoryFile(name: string): string {
	// `next dev` and `next build` run from apps/docs; tests run from the repository root.
	const found = [path.join(process.cwd(), "../..", name), path.join(process.cwd(), name)].find(
		(candidate) => existsSync(candidate),
	);
	if (!found) throw new Error(`Cannot find ${name} from ${process.cwd()}`);
	return readFileSync(found, "utf8");
}

/** "August 21, 2026" from a heading like `## 0.5.0 — 2026-08-21`. Undefined without a full date. */
export function releaseDate(version: string, changelog: string): string | undefined {
	for (const line of changelog.split("\n")) {
		const [, name, date] = line.match(/^## (\S+)\s.*?(\d{4}-\d{2}-\d{2})/) ?? [];
		if (name !== version || !date) continue;
		return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(
			new Date(`${date}T00:00:00Z`),
		);
	}
}

/** The version in this repository, and its release date when the changelog has one. */
export function currentRelease(): { version: string; date?: string } {
	const { version } = JSON.parse(repositoryFile("version.json")) as { version: string };
	return { version, date: releaseDate(version, repositoryFile("CHANGELOG.md")) };
}
