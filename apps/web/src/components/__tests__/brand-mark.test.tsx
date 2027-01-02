import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { BrandMark } from "../brand-mark";

afterEach(cleanup);

/** The two colours in a master file, in drawing order. */
const fills = (name: string) =>
	[
		...readFileSync(
			path.resolve(import.meta.dirname, `../../../../../packages/ui/brand/${name}.svg`),
			"utf8",
		).matchAll(/fill="(#\w+)"/g),
	].map(([, fill]) => fill);

const classes = (container: HTMLElement) =>
	[...container.querySelectorAll("path")].map((path) => path.getAttribute("class"));

it("is decorative and uses the masters' colours for each ground", () => {
	const light = fills("mark");
	const dark = fills("mark-on-dark");
	expect(light).toEqual(["#3AAEE3", "#0A1633"]);
	expect(dark).toEqual(["#3AAEE3", "#EFF7FF"]);

	const auto = render(<BrandMark className="size-8" />).container;
	const svg = auto.querySelector("svg");
	expect(svg?.getAttribute("aria-hidden")).toBe("true");
	expect(svg?.getAttribute("class")).toBe("size-8");
	expect(svg?.querySelector("title")).toBeNull();
	expect(classes(auto)).toEqual(["fill-[#3AAEE3]", "fill-[#0A1633] dark:fill-[#EFF7FF]"]);

	const navy = render(<BrandMark ground="dark" />).container;
	expect(classes(navy)).toEqual(dark.map((fill) => `fill-[${fill}]`));
});
