// @vitest-environment node
import { expect, it, vi } from "vitest";
import { source } from "../source";

vi.mock("fumadocs-mdx:collections/server", () => ({
	docs: {
		toFumadocsSource: () => ({
			files: ["self-hosting/deploy.mdx", "index.mdx", "getting-started/installation.mdx"].map(
				(path) => ({ type: "page", path, data: { title: path } }),
			),
		}),
	},
}));

it("lists the pages by path, whatever order the disk gives", () => {
	expect(source.getPages().map(({ url }) => url)).toEqual([
		"/docs/getting-started/installation",
		"/docs",
		"/docs/self-hosting/deploy",
	]);
});
