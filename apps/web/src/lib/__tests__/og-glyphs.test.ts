// @vitest-environment node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
	familyCoverage,
	fontCoverage,
	hasUndrawnLetters,
	supportedName,
	supportedText,
} from "../og-glyphs";
import { loadOgFonts, OG_IMAGE_SIZE, renderOgTemplate } from "../og-template";

let fonts: Awaited<ReturnType<typeof loadOgFonts>>;
let faces: ReadonlySet<number>[];
beforeAll(async () => {
	fonts = await loadOgFonts(
		async (file) =>
			new Uint8Array(await readFile(path.join(process.cwd(), "apps/web/public/og-fonts", file)))
				.buffer,
	);
	faces = familyCoverage(fonts);
});

describe("familyCoverage", () => {
	it("counts a character only when every weight of its family has it", () => {
		const geist = fonts.filter(({ name }) => name === "Geist");
		const omega = "ω".codePointAt(0) ?? 0;
		// The premise: only the regular weight has this letter, and names are bold.
		expect(geist.map(({ weight, data }) => [weight, fontCoverage(data).has(omega)])).toEqual([
			[400, true],
			[700, false],
		]);
		expect(faces.some((face) => face.has(omega))).toBe(false);
		expect(supportedName("aω Wolf", faces)).toBe("Wolf");
	});
});

describe("supportedText", () => {
	it("keeps every script the bundled fonts draw", () => {
		for (const text of ["Zoë Žižek Привет", "Nguyễn Wolf", "Wolf™ © 2026 – “links”"])
			expect(supportedText(text, faces)).toBe(text);
		// A separate accent is joined to its letter first.
		expect(supportedText("Zoe\u0308", faces)).toBe("Zoë");
	});

	it.each([
		["Wolf 🐺 東京", "Wolf"],
		["Streamer 🐺🏳️‍🌈 and 1️⃣ maker", "Streamer and 1 maker"],
		["👩🏽‍💻 שלום مرحبا 🇩🇪", ""],
		// Not every face that has "x" has this accent, and the renderer needs both in one.
		["x\u20d7y", "xy"],
		// Punctuation left at the start goes with the words before it; typed first, it stays.
		["مرحبا بالعالم. Short bio.", "Short bio."],
		["🐺 - Hi", "Hi"],
		["🐺 | Streamer", "Streamer"],
		["🐺 • Streamer", "Streamer"],
		// A sign that is part of the next word stays.
		["🐺 .NET dev", ".NET dev"],
		["🐺 -5 C", "-5 C"],
		["🐺 - .NET dev", ".NET dev"],
		["مرحبا.", ""],
		["- Hi", "- Hi"],
		["…and 🐺 more", "…and more"],
	])("removes what they cannot draw from %j", (text, expected) => {
		expect(supportedText(text, faces)).toBe(expected);
	});

	it("allows only printable ASCII when the fonts are missing", () => {
		expect(supportedText("Zoe  Žižek\n(Wolf) 🐺")).toBe("Zoe iek (Wolf)");
	});
});

describe("supportedName", () => {
	it("also drops letters whose capital cannot be drawn as an initial", () => {
		expect(supportedText("µ ƒ/2.8", faces)).toBe("µ ƒ/2.8");
		expect(supportedName("µ Wolf 🐺", faces)).toBe("Wolf");
		expect(supportedName("Zoe\u0308 Straße Привет", faces)).toBe("Zoë Straße Привет");
	});

	it.each([
		["Ελένη", ""],
		["Ana 🐺 محمد 日本", "Ana"],
		["Wolf 🐺", "Wolf"],
		["Nguyễn Wolf", "Nguyễn Wolf"],
		// A sign or number left over from a name is a scrap too, but a name may be one.
		["花子 & 太郎 2", ""],
		["42 & 7", "42 & 7"],
	])("keeps only whole words of %j", (name, expected) => {
		expect(supportedName(name, faces)).toBe(expected);
	});
});

describe("hasUndrawnLetters", () => {
	it.each(["山田 花子", "ليلى حسن", "דנה לוי", "Ελένη", "김민준", "Ana 日本"])(
		"agrees with the font files that %j is not drawn whole",
		(name) => {
			expect(hasUndrawnLetters(name)).toBe(true);
			expect(supportedName(name, faces)).not.toBe(name);
		},
	);

	it.each(["Nguyễn Wolf", "Їжак Ґанна", "Łukasz Żółć", "Wolf 🐺"])(
		"agrees with the font files that %j keeps every letter",
		(name) => {
			expect(hasUndrawnLetters(name)).toBe(false);
			expect(supportedName(name, faces)).toBe(name.replace(" 🐺", ""));
		},
	);
});

describe("the real renderer", () => {
	it("asks for nothing over the network once the text is filtered", async () => {
		// Its own font and WebAssembly files are read with file: URLs.
		const original = globalThis.fetch;
		const requested: string[] = [];
		vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input instanceof Request ? input.url : input);
			if (!/^https?:/.test(url)) return original(input, init);
			requested.push(url);
			throw new Error("Blocked");
		});
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const { ImageResponse } = await import("next/og");
		const draw = (name: string, bio: string) =>
			new ImageResponse(
				renderOgTemplate({ template: "profile", name, bio, theme: "#123456" }, ""),
				{ ...OG_IMAGE_SIZE, fonts },
			)
				.arrayBuffer()
				.catch(() => undefined);
		const name = "µ aω Wolf 🐺 東京 x\u20d7";
		const bio = "Streamer 🐺🏳️‍🌈 and 1️⃣ maker™ שלום";
		expect(
			(await draw(supportedName(name, faces), supportedText(bio, faces)))?.byteLength,
		).toBeGreaterThan(1000);
		expect(requested).toEqual([]);
		// Every character the filter lets through, so a font update cannot open a gap.
		const covered = [...new Set(faces.flatMap((face) => [...face]))]
			.map((code) => String.fromCodePoint(code))
			.join(" ");
		expect(covered.length).toBeGreaterThan(1000);
		await draw(supportedName(covered, faces), supportedText(covered, faces));
		expect(requested).toEqual([]);
		// The guard sees the requests that unfiltered text causes.
		await draw(name, bio);
		expect(requested.length).toBeGreaterThan(0);
		log.mockRestore();
		vi.unstubAllGlobals();
	}, 30_000);
});
