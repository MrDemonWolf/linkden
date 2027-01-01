/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { getContrastRatio, hexToRgb } from "../color-contrast";
import { DenScene, type DenSceneName } from "../den-scene";

const css = readFileSync(resolve(process.cwd(), "packages/ui/src/den-scene.css"), "utf8");
const scenes: DenSceneName[] = ["trail", "lights-out", "line-down", "signpost"];

afterEach(cleanup);

describe("DenScene", () => {
	it.each(scenes)("%s is hidden from assistive tech and stays under 5 KB", (scene) => {
		const markup = renderToStaticMarkup(<DenScene scene={scene} className="extra" />);
		expect(markup).toMatch(/^<svg [^>]*aria-hidden="true" focusable="false"/);
		expect(markup).toContain('class="den-scene extra"');
		// An id could collide with one on the page around it.
		expect(markup).not.toMatch(/\sid=|<text|<title/);
		expect(new TextEncoder().encode(markup).length).toBeLessThanOrEqual(5_120);
	});

	it("gives the raised paw its toes, only on the 404", () => {
		const paws = scenes.map((scene) => {
			const { container } = render(<DenScene scene={scene} />);
			const count = [".den-paw", ".den-paw > .den-toes"].map(
				(selector) => container.querySelectorAll(selector).length,
			);
			cleanup();
			return count;
		});
		expect(paws).toEqual([
			[1, 1],
			[0, 0],
			[0, 0],
			[0, 0],
		]);
	});

	it("can show the finished picture at once", () => {
		const start = css.indexOf("@media (prefers-reduced-motion: no-preference) {");
		const block = css.slice(start, css.indexOf("\n}", start));
		// Last in the block, because it weighs the same as the rules it turns off.
		expect(block).toMatch(/\.den-late \{[\s\S]*\.den-still \* \{\s*animation: none;\s*\}$/);
	});

	it("lets the light on the snow go out from its own strength", () => {
		expect(css).toMatch(/\.den-glow\.den-dying \{\s*fill-opacity: var\(--den-glow-opacity\);/);
	});

	it("means one thing with the den's light", () => {
		const parts = (scene: DenSceneName) => {
			const { container } = render(<DenScene scene={scene} />);
			const count = (selector: string) => container.querySelectorAll(selector).length;
			const result = {
				lit: count(".den-core"),
				dark: count(".den-room"),
				wolf: count(".den-wolf"),
				prints: count(".den-track"),
				loose: count(".den-loose"),
				link: count(".den-link"),
				boards: count(".den-board"),
				// Only the wolf and the post stand on the snow; the den sits in it.
				shade: count(".den-shade"),
			};
			cleanup();
			return result;
		};
		const none = { lit: 0, dark: 0, wolf: 0, prints: 0, loose: 0, link: 0, boards: 0, shade: 0 };
		expect(parts("trail")).toEqual({ ...none, lit: 1, wolf: 1, prints: 7, link: 1, shade: 1 });
		expect(parts("lights-out")).toEqual({ ...none, dark: 1, prints: 2 });
		expect(parts("line-down")).toEqual({ ...none, lit: 1, wolf: 1, loose: 2, shade: 1 });
		expect(parts("signpost")).toEqual({
			...none,
			lit: 1,
			wolf: 1,
			prints: 3,
			boards: 2,
			shade: 2,
		});
	});

	const positions = (scene: DenSceneName, selector: string) => {
		const { container } = render(<DenScene scene={scene} />);
		const found = [...container.querySelectorAll(selector)].map((part) =>
			(part.getAttribute("transform")?.match(/translate\((-?[\d.]+) (-?[\d.]+)\)/) ?? [])
				.slice(1)
				.map(Number),
		);
		cleanup();
		return found as [number, number][];
	};

	it("leads the 404's prints to the broken link, then to the wolf", () => {
		const prints = positions("trail", ".den-track");
		const [[link]] = positions("trail", ".den-link") as [[number, number]];
		const [[wolf]] = positions("trail", ".den-wolf") as [[number, number]];
		// The last print stops short of the link, and the message panel covers what is lower than 212.
		for (const [x, y] of prints) {
			expect(x).toBeLessThanOrEqual(284);
			expect(y).toBeLessThanOrEqual(212);
		}
		expect(link).toBeGreaterThan(prints.at(-1)![0]);
		expect(wolf).toBeGreaterThan(link);
	});

	it("places the signpost scene where the docs 404 expects it", () => {
		expect(positions("signpost", ".den-track")).toEqual([
			[246, 205],
			[284, 212],
			[322, 204],
		]);
		const { container } = render(<DenScene scene="signpost" />);
		const wolf = container.querySelector(".den-wolf")!;
		expect(wolf.getAttribute("transform")).toBe("translate(112 208) scale(0.86)");
		expect(wolf.querySelector("[transform^=rotate]")?.getAttribute("transform")).toBe(
			"rotate(14 0 -46)",
		);
		expect(container.querySelector("[transform='translate(420 184) scale(0.6)']")).toBeTruthy();
	});

	it("fills the sky above the drawing, so a tall window has no empty third", () => {
		const { container } = render(<DenScene scene="trail" />);
		const stars = container.querySelector(".den-star")!.getAttribute("d")!;
		const heights = [...stars.matchAll(/(-?\d+)h/g)].map(([, y]) => Number(y));
		expect(Math.min(...heights)).toBeLessThan(-150);
	});

	it("lets another app set the ground colour from outside, in dark mode too", () => {
		// The docs give the snow their own card colour, so these rules must weigh nothing.
		const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
		const setters = [...rules.matchAll(/([^{}]+)\{[^{}]*--den-ground:/g)].map(([, selector]) =>
			selector!.trim(),
		);
		expect(setters).toEqual([":where(.den-scene)", ":where(.dark .den-scene)"]);
		expect(css).not.toContain("!important");
	});

	it("ends every movement by 2.6 seconds", () => {
		const { container } = render(<DenScene scene="trail" />);
		const last = Math.max(
			...[...container.querySelectorAll<SVGElement>(".den-track")].map((print) =>
				Number(print.style.getPropertyValue("--i")),
			),
		);
		expect(200 + last * 90 + 240).toBeLessThanOrEqual(2600);
		for (const [, first, second] of css.matchAll(
			/^\s*(?:animation: )?den-[\w-]+ (\d+)ms (?:linear|cubic-bezier\([^)]*\))(?: (\d+)ms)?/gm,
		))
			expect(Number(first) + Number(second ?? 0)).toBeLessThanOrEqual(2600);
	});

	it("moves only for people who have not asked for less motion, and never loops", () => {
		const outside = css.replace(/@media [^{]*no-preference\) \{[\s\S]*?\n\}/g, "");
		expect(css).toMatch(/animation:/);
		expect(outside).not.toMatch(/\b(?:animation|transition)(?:-\w+)?:/);
		expect(css).not.toContain("infinite");
	});

	it("keeps the night prints 3:1 in the light from the door, at rest and turned up", () => {
		const block = (selector: string) => css.slice(css.indexOf(selector)).split("}")[0] ?? "";
		const night = block(":where(.dark .den-scene)");
		const read = (name: string, from = night) =>
			new RegExp(`${name}: ([^;]+);`).exec(from)?.[1] ?? "";
		/** The light at `alpha` over the snow, as the browser paints it. */
		const lit = (alpha: number) => {
			const light = hexToRgb(read("--den-glow"));
			const snow = hexToRgb(read("--den-ground"));
			if (!light || !snow) throw new Error("the night block has no light or no ground");
			const mix = (a: number, b: number) =>
				Math.round(a * alpha + b * (1 - alpha))
					.toString(16)
					.padStart(2, "0");
			return `#${mix(light.r, snow.r)}${mix(light.g, snow.g)}${mix(light.b, snow.b)}`;
		};
		const rest = Number(read("--den-glow-opacity"));
		const up = rest * Number(read("--den-glow-lift"));
		const hovered = read("--den-track", block(".dark :has([data-home]:hover) > .den-scene"));
		// A color that is missing would count as white and pass.
		expect([read("--den-track"), hovered]).toEqual([
			expect.stringMatching(/^#[0-9a-f]{6}$/),
			expect.stringMatching(/^#[0-9a-f]{6}$/),
		]);
		expect(getContrastRatio(read("--den-track"), lit(rest))).toBeGreaterThanOrEqual(3);
		expect(getContrastRatio(hovered, lit(up))).toBeGreaterThanOrEqual(3);
	});

	it("styles every class the scenes use, and sets every colour in both modes", () => {
		const used = new Set(
			scenes.flatMap((scene) =>
				[...renderToStaticMarkup(<DenScene scene={scene} />).matchAll(/class="([^"]+)"/g)].flatMap(
					([, names]) => (names ?? "").split(" "),
				),
			),
		);
		for (const name of used) expect(css).toMatch(new RegExp(`\\.${name}\\b`));
		const names = (selector: string) =>
			[
				...css
					.slice(css.indexOf(selector))
					.split("}")[0]!
					.matchAll(/(--den-[\w-]+):/g),
			].map(([, name]) => name);
		// Eyes, nose and claws are Brand Navy on an Ice mask in both modes.
		expect(names(":where(.dark .den-scene)")).toEqual(
			names(":where(.den-scene)").filter((name) => name !== "--den-ink"),
		);
	});
});
