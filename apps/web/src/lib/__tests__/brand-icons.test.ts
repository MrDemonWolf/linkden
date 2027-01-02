// @vitest-environment node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import * as brandMark from "@linkden/ui/brand-mark.generated";
import { describe, expect, it, vi } from "vitest";
import { GET as adminManifest } from "../../app/admin/manifest.webmanifest/route";
import publicManifest from "../../app/manifest";

vi.mock("@/lib/public-page", () => ({ getPublicPage: async () => null }));

// If a check here fails after a master changed, run scripts/brand-icons.ts again.
const root = path.resolve(import.meta.dirname, "../../../../..");
const read = (file: string) => readFileSync(path.join(root, file));
const master = (name: string) => read(`packages/ui/brand/${name}.svg`);
const fills = (name: string) =>
	new Set(
		[
			...master(name)
				.toString()
				.matchAll(/fill="([^"]+)"/g),
		].map(([, fill]) => fill),
	);
const shapes = (name: string) =>
	[
		...master(name)
			.toString()
			.matchAll(/ d="([^"]+)"/g),
	].map(([, d]) => d);
const NAVY = [0x0a, 0x16, 0x33];

/** Size, first pixel and the recorded master of an 8-bit RGB or RGBA PNG. */
function readPng(file: string) {
	const png = read(file);
	expect(png.subarray(1, 4).toString()).toBe("PNG");
	const chunks: Record<string, Buffer[]> = {};
	for (let at = 8; at < png.length; ) {
		const end = at + 8 + png.readUInt32BE(at);
		const type = png.toString("latin1", at + 4, at + 8);
		chunks[type] = [...(chunks[type] ?? []), png.subarray(at + 8, end)];
		at = end + 4;
	}
	const header = chunks.IHDR?.[0] ?? Buffer.alloc(0);
	const colorType = header[9];
	expect([2, 6]).toContain(colorType);
	const channels = colorType === 2 ? 3 : 4;
	// Byte 0 is the row filter. With nothing above or to the left, the first pixel is stored as is.
	const pixels = inflateSync(Buffer.concat(chunks.IDAT ?? []));
	return {
		size: [header.readUInt32BE(0), header.readUInt32BE(4)],
		opaque: colorType === 2 && !chunks.tRNS,
		corner: [...pixels.subarray(1, 1 + channels)],
		master: chunks.tEXt?.map((text) => text.toString("latin1").split("\0"))[0],
	};
}

const favicon = "apps/web/public/favicon";
const PNGS: [file: string, size: number, opaque: boolean, master: string][] = [
	[`${favicon}/favicon-96x96.png`, 96, false, "app-icon-rounded"],
	[`${favicon}/web-app-manifest-192x192.png`, 192, false, "app-icon-rounded"],
	[`${favicon}/web-app-manifest-512x512.png`, 512, false, "app-icon-rounded"],
	[`${favicon}/apple-touch-icon.png`, 180, true, "app-icon"],
	["apps/docs/public/apple-touch-icon.png", 180, true, "app-icon"],
	[`${favicon}/web-app-manifest-maskable-512x512.png`, 512, true, "app-icon"],
	[`${favicon}/web-app-manifest-monochrome-512x512.png`, 512, false, "mark-mono"],
];

describe("generated brand icons", () => {
	it.each(PNGS)("%s is %i px, opaque: %s, from %s.svg", (file, size, opaque, source) => {
		const png = readPng(file);
		expect(png.size).toEqual([size, size]);
		expect(png.opaque).toBe(opaque);
		// Opaque icons are navy to the edge. The others are clear in the corner.
		if (opaque) expect(png.corner).toEqual(NAVY);
		else expect(png.corner[3]).toBe(0);
		expect(png.master).toEqual([
			"master",
			createHash("sha256").update(master(source)).digest("hex"),
		]);
	});

	it.each(["apps/web/public/favicon.ico", "apps/docs/public/favicon.ico"])(
		"%s holds the mark at 16, 32 and 48 px",
		(file) => {
			const ico = read(file);
			const entries = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
				const entry = ico.subarray(6 + index * 16, 22 + index * 16);
				const size = entry[0] ?? 0;
				expect([entry[1], entry.readUInt16LE(6)]).toEqual([size, 32]);
				// 32-bit BGRA rows after a 40-byte header, bottom row first.
				const start = entry.readUInt32LE(12) + 40;
				const pixel = (x: number, y: number) =>
					ico.readUInt32LE(start + ((size - 1 - y) * size + x) * 4).toString(16);
				const colors = new Set(
					Array.from({ length: size * size }, (_, i) => pixel(i % size, Math.floor(i / size))),
				);
				return {
					size,
					// Navy tile to the edge, with solid Sky Blue and Ice pixels even at 16 px.
					tile: pixel(size / 2, 0),
					mark: ["ff3aaee3", "ffeff7ff"].filter((color) => colors.has(color)),
				};
			});
			expect(entries).toEqual(
				[16, 32, 48].map((size) => ({
					size,
					tile: "ff0a1633",
					mark: ["ff3aaee3", "ffeff7ff"],
				})),
			);
		},
	);

	it("keeps favicon.ico out of app/, where Next puts it before the owner's own icon", () => {
		expect(existsSync(path.join(root, "apps/web/src/app/favicon.ico"))).toBe(false);
		expect(read("apps/web/src/app/layout.tsx").toString()).toContain(
			'{ url: "/favicon.ico", sizes: "48x48" }',
		);
	});

	it("copies the SVG icons and the inline mark from the masters", () => {
		const small = master("app-icon-small").toString();
		expect(read("apps/web/public/logo.svg").toString()).toBe(small);
		expect(read("apps/docs/public/favicon.svg").toString()).toBe(small);
		for (const name of ["mark", "mark-on-dark"]) {
			expect(master(name).toString()).toContain(`viewBox="${brandMark.BRAND_MARK_VIEW_BOX}"`);
			expect(shapes(name)).toEqual([brandMark.BRAND_MARK_SKY, brandMark.BRAND_MARK_NAVY]);
		}
	});

	it("draws the same mark in the lockups and in each small file", () => {
		for (const name of ["lockup-light", "lockup-dark"])
			expect(shapes(name).slice(0, 2)).toEqual(shapes("mark"));

		const [sky = "", ice = ""] = shapes("mark-small-on-dark");
		const light = shapes("mark-small");
		expect(light).toHaveLength(2);
		expect(light[0]).toBe(sky);
		// Only the light file adds a nose, at the end of its second path.
		expect(light[1]?.startsWith(ice)).toBe(true);

		// The one-colour file is both links in one path. They overlap, so evenodd would cut holes.
		expect(shapes("mark-small-mono")).toEqual([sky + ice]);
		expect(master("mark-small-mono").toString()).toContain('fill-rule="nonzero"');
	});

	it("puts Ice, not navy, on the dark grounds", () => {
		for (const name of ["mark", "mark-small", "lockup-light"])
			expect(fills(name)).toEqual(new Set(["#3AAEE3", "#0A1633"]));
		for (const name of ["mark-on-dark", "mark-small-on-dark", "lockup-dark"])
			expect(fills(name)).toEqual(new Set(["#3AAEE3", "#EFF7FF"]));
		for (const name of ["app-icon", "app-icon-rounded", "app-icon-small"])
			expect(fills(name)).toEqual(new Set(["#0A1633", "#3AAEE3", "#EFF7FF"]));
		for (const name of ["mark-mono", "mark-small-mono"])
			expect(fills(name)).toEqual(new Set(["currentColor"]));
	});
});

describe("scripts/brand-icons.ts", () => {
	// CI has neither rsvg-convert nor ImageMagick, so PATH holds nothing or these stand-ins. They
	// pass the safe circle check, then fail once the first icons are made.
	const LATE_FAILURE = {
		"rsvg-convert": "exit 0",
		magick: `case "$*" in *info:*) printf '1 0A1633';; *) echo late failure >&2; exit 1;; esac`,
	};

	it.each<[string, string, string | RegExp, string, string, Record<string, string>?]>([
		["a mark path has no d", "mark", / d="[^"]+"/, "", "mark.svg has a path with no d"],
		["a tile path has no d", "app-icon", / d="[^"]+"/, "", "app-icon.svg has a path with no d"],
		["a path has an empty d", "mark-mono", / d="[^"]+"/, ' d=" "', "mark-mono.svg has a path"],
		[
			"a viewBox is wrong",
			"app-icon",
			"0 0 1024 1024",
			"0 0 512 512",
			'app-icon.svg must have viewBox="0 0 1024 1024"',
		],
		["the renderer is missing", "app-icon-small", "</svg>", "<!-- new --></svg>", "ENOENT"],
		[
			"a later render fails",
			"app-icon-small",
			"</svg>",
			"<!-- new --></svg>",
			"late failure",
			LATE_FAILURE,
		],
	])("stops and changes no icon when %s", (_case, name, from, to, message, tools = {}) => {
		const copy = mkdtempSync(path.join(tmpdir(), "linkden-brand-test-"));
		try {
			const brand = path.join(copy, "packages/ui/brand");
			const script = path.join(copy, "scripts/brand-icons.ts");
			cpSync(path.join(root, "packages/ui/brand"), brand, { recursive: true });
			cpSync(path.join(root, "scripts/brand-icons.ts"), script);
			const icons = ["apps/web/public/logo.svg", "apps/docs/public/favicon.svg"].map((file) =>
				path.join(copy, file),
			);
			for (const icon of icons) {
				mkdirSync(path.dirname(icon), { recursive: true });
				writeFileSync(icon, "old icon");
			}
			const file = path.join(brand, `${name}.svg`);
			writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
			const bin = path.join(copy, "bin");
			mkdirSync(bin);
			for (const [tool, body] of Object.entries(tools))
				writeFileSync(path.join(bin, tool), `#!/bin/sh\n${body}\n`, { mode: 0o755 });

			const run = spawnSync(process.execPath, [script], {
				encoding: "utf8",
				env: { ...process.env, PATH: bin },
			});
			expect(run.status).not.toBe(0);
			expect(run.stderr).toContain(message);
			for (const icon of icons) expect(readFileSync(icon, "utf8")).toBe("old icon");
		} finally {
			rmSync(copy, { recursive: true, force: true });
		}
	});
});

describe("web app manifests", () => {
	it.each([
		["public", async () => (await publicManifest()).icons],
		["admin", async () => ((await adminManifest().json()) as { icons: unknown }).icons],
	])("the %s manifest gives each icon the right purpose", async (_name, icons) => {
		const listed = ((await icons()) ?? []) as { src: string; sizes: string; purpose?: string }[];
		expect(listed.map(({ src, purpose }) => [src, purpose ?? "any"])).toEqual([
			["/favicon/web-app-manifest-192x192.png", "any"],
			["/favicon/web-app-manifest-512x512.png", "any"],
			["/favicon/web-app-manifest-maskable-512x512.png", "maskable"],
			["/favicon/web-app-manifest-monochrome-512x512.png", "monochrome"],
		]);
		for (const { src, sizes, purpose } of listed) {
			const png = readPng(`apps/web/public${src}`);
			expect(sizes).toBe(png.size.join("x"));
			expect(png.opaque).toBe(purpose === "maskable");
		}
	});

	it("gives the admin app the brand navy", async () => {
		expect(await adminManifest().json()).toMatchObject({
			background_color: "#0A1633",
			theme_color: "#0A1633",
		});
	});
});
