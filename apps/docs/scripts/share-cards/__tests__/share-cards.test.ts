// @vitest-environment node
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { docsCardPath, sitemapEntries } from "../../../src/components/seo/metadata";
import { createCardRenderer, shorten, titleSize } from "../card";
import { generateCards, pagesWithoutCard } from "../generate";
import { type CardPage, readDocsPages } from "../pages";

const contentDir = path.resolve(__dirname, "../../../content/docs");

function pngSize(png: Uint8Array) {
	const view = Buffer.from(png);
	expect(view.toString("latin1", 1, 4)).toBe("PNG");
	return [view.readUInt32BE(16), view.readUInt32BE(20)];
}

/** Reads pixels from the renderer's 8-bit RGBA, non-interlaced PNG. */
function decode(png: Uint8Array) {
	const file = Buffer.from(png);
	expect([...file.subarray(24, 29)]).toEqual([8, 6, 0, 0, 0]);
	const [width = 0, height = 0] = pngSize(png);
	const data: Buffer[] = [];
	for (let at = 8; at < file.length; ) {
		const length = file.readUInt32BE(at);
		if (file.toString("latin1", at + 4, at + 8) === "IDAT")
			data.push(file.subarray(at + 8, at + 8 + length));
		at += length + 12;
	}
	const raw = inflateSync(Buffer.concat(data));
	const stride = width * 4;
	const out = Buffer.alloc(stride * height);
	for (let y = 0; y < height; y += 1) {
		const filter = raw[y * (stride + 1)];
		for (let x = 0; x < stride; x += 1) {
			const i = y * stride + x;
			const left = x >= 4 ? (out[i - 4] ?? 0) : 0;
			const up = y ? (out[i - stride] ?? 0) : 0;
			const corner = x >= 4 && y ? (out[i - stride - 4] ?? 0) : 0;
			const guess = left + up - corner;
			const [dl, du, dc] = [left, up, corner].map((v) => Math.abs(guess - v)) as [
				number,
				number,
				number,
			];
			const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
			const add = [0, left, up, (left + up) >> 1, paeth][filter ?? 0] ?? 0;
			out[i] = (raw[y * (stride + 1) + 1 + x] ?? 0) + add;
		}
	}
	return (x: number, y: number) => out.toString("hex", y * stride + x * 4, y * stride + x * 4 + 3);
}

let pages: CardPage[];
let outDir: string;
let written: string[];

beforeAll(async () => {
	outDir = await mkdtemp(path.join(tmpdir(), "linkden-cards-"));
	pages = await readDocsPages(contentDir);
	written = await generateCards(outDir);
}, 60_000);
afterAll(() => rm(outDir, { recursive: true, force: true }));

describe("share cards", () => {
	it("reads the title and section of every MDX file", async () => {
		const files = await readdir(contentDir, { recursive: true });
		expect(pages).toHaveLength(files.filter((file) => file.endsWith(".mdx")).length);
		const find = (slug: string) => pages.find((page) => page.slugs.join("/") === slug);
		expect(find("guide/blocks")).toMatchObject({ title: "Blocks", section: "Using LinkDen" });
		expect(find("design-system")).toMatchObject({ section: "Documentation" });
		expect(find("")).toMatchObject({ title: "LinkDen documentation" });
	});

	it("gives every guide a description of 70 to 125 characters", () => {
		// The design system and the changelog are for contributors.
		const guides = pages.filter(({ slugs }) => !/^(design-system|changelog)$/.test(slugs[0] ?? ""));
		for (const { slugs, description } of guides) {
			const where = slugs.join("/") || "index";
			expect(description.length, where).toBeGreaterThanOrEqual(70);
			expect(description.length, where).toBeLessThanOrEqual(125);
		}
		const texts = guides.map(({ description }) => description);
		expect(new Set(texts).size).toBe(texts.length);
	});

	it("draws one 1200x630 card for the home page and for each docs page", async () => {
		expect(new Set(written)).toEqual(
			new Set(["/og/home.png", ...pages.map((page) => docsCardPath(page.slugs))]),
		);
		expect(written).toHaveLength(pages.length + 1);
		for (const file of written)
			expect(pngSize(await readFile(path.join(outDir, file)))).toEqual([1200, 630]);
	});

	it("finds exported pages without a card", () => {
		const xml = (entries: { slugs: string[] }[]) =>
			sitemapEntries(entries)
				.map(({ url }) => `<loc>${url}</loc>`)
				.join("");
		expect(pagesWithoutCard(xml(pages), written)).toEqual([]);
		expect(pagesWithoutCard(xml([{ slugs: ["new"] }]), written)).toEqual(["/docs/new"]);
		expect(() => pagesWithoutCard("", written)).toThrow("no docs");
	});

	it("steps long titles down and keeps their pixels in the text column", async () => {
		const longest = pages.reduce((a, b) => (b.title.length > a.title.length ? b : a));
		expect(titleSize("Blocks")).toBe(84);
		expect(titleSize(longest.title)).toBeLessThan(84);
		expect(titleSize("Word ".repeat(60))).toBe(42);

		// Everything outside the text column and the doorway must stay plain navy.
		const render = await createCardRenderer();
		for (const title of [longest.title, "Word ".repeat(60), "W".repeat(120)]) {
			const pixel = decode(
				await render({ title, description: longest.description, section: "Reference" }),
			);
			let stray = 0;
			for (let y = 0; y < 630; y += 1)
				for (let x = 0; x < 772; x += 1)
					if ((x < 70 || x >= 742 || y < 50 || y >= 580) && pixel(x, y) !== "0a1633") stray += 1;
			expect(stray, title).toBe(0);
		}
	}, 30_000);

	it("cuts long descriptions at a word", () => {
		expect(shorten("short text")).toBe("short text");
		expect(shorten("one two, three", 10)).toBe("one two…");
	});

	it.each([
		["a letter in the title", { title: "漢字", description: "" }],
		["an arrow in the description", { title: "Wallet", description: "Go to Settings → Wallet" }],
		["an arrow in the section", { title: "Wallet", description: "", section: "Settings → Wallet" }],
		["an emoji in the title", { title: "Wolf 🐺", description: "" }],
		["an emoji in the description", { title: "Wallet", description: "Wolf 🐺" }],
	])("names the card instead of downloading %s", async (_, card) => {
		const render = await createCardRenderer();
		await expect(render(card)).rejects.toThrow(
			`Share card "${card.title}": the title, section or description has a character outside the bundled Latin fonts`,
		);
	});
});
