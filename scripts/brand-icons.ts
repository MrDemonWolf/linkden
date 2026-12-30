// ─── Brand icons ─────────────────────────────────────────────────────────────
// bunx --package=tsx tsx scripts/brand-icons.ts
//
// Makes every LinkDen icon from the masters in packages/ui/brand. Needs
// rsvg-convert and ImageMagick 7 (`brew install librsvg imagemagick`). The output
// is committed, so builds and CI need neither tool. A second run writes the same
// bytes. Each PNG carries its master's SHA-256, which
// apps/web/src/lib/__tests__/brand-icons.test.ts checks.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const master = (name: string) => path.join(root, "packages/ui/brand", `${name}.svg`);
const work = mkdtempSync(path.join(tmpdir(), "linkden-icons-"));

const NAVY = "#0A1633";
const SKY = "#3AAEE3";
const ICE = "#EFF7FF";
const VIEW_BOX = "0 0 64 64";

/** Every path in a master. rsvg-convert skips a path with no `d` without an error, so stop here. */
function readPaths(name: string) {
	const svg = readFileSync(master(name), "utf8");
	return [...svg.matchAll(/<path\b[^>]*>/g)].map(([tag]) => {
		const d = tag.match(/\sd="([^"]*)"/)?.[1];
		if (!d?.trim()) throw new Error(`${name}.svg has a path with no d`);
		return { fill: tag.match(/\sfill="([^"]+)"/)?.[1], d };
	});
}

/** The two paths of a large mark: the Sky Blue one, then the one filled with `second`. */
function markPaths(name: string, second: string) {
	const paths = readPaths(name);
	if (paths.map(({ fill }) => fill).join() !== `${SKY},${second}`)
		throw new Error(`${name}.svg must have two paths: Sky Blue ${SKY}, then ${second}`);
	return paths.map(({ d }) => d);
}

function checkMaster(name: string, viewBox: string) {
	if (!readFileSync(master(name), "utf8").includes(` viewBox="${viewBox}"`))
		throw new Error(`${name}.svg must have viewBox="${viewBox}"`);
	readPaths(name);
}

const staged: string[] = [];

/** Every file is made in `work` first and copied at the end, so a failure changes no icon. */
function stage(target: string): string {
	const file = path.join(work, "out", target);
	mkdirSync(path.dirname(file), { recursive: true });
	staged.push(target);
	return file;
}

function render(name: string, size: number): string {
	const file = path.join(work, `${name}-${size}.png`);
	execFileSync("rsvg-convert", ["-w", `${size}`, "-h", `${size}`, "-o", file, master(name)]);
	return file;
}

/** `canvas` centres a smaller render on a transparent square; `opaque` drops the alpha channel. */
function png(
	target: string,
	name: string,
	size: number,
	{ canvas = size, opaque = false }: { canvas?: number; opaque?: boolean } = {},
) {
	const hash = createHash("sha256")
		.update(readFileSync(master(name)))
		.digest("hex");
	execFileSync("magick", [
		render(name, size),
		...["-background", opaque ? NAVY : "none", "-gravity", "center"],
		...["-extent", `${canvas}x${canvas}`],
		...(opaque ? ["-alpha", "remove", "-alpha", "off"] : []),
		// Only the hash goes in: dates would change the file on every run.
		...["-define", "png:exclude-chunk=bKGD,cHRM,gAMA,tIME"],
		...["+set", "date:create", "+set", "date:modify", "+set", "date:timestamp"],
		...["-set", "master", hash],
		`${opaque ? "PNG24" : "PNG32"}:${stage(target)}`,
	]);
}

const favicons = "apps/web/public/favicon";

try {
	// Check before writing anything. BrandMark draws one pair of paths and colours them for the
	// ground, so the light and dark masters must hold the same two, in the same order.
	const [sky, navy] = markPaths("mark", NAVY);
	const [darkSky, ice] = markPaths("mark-on-dark", ICE);
	if (darkSky !== sky || ice !== navy)
		throw new Error("mark-on-dark.svg must have the same two paths as mark.svg");
	for (const name of ["mark", "mark-on-dark", "mark-mono", "app-icon-small"])
		checkMaster(name, VIEW_BOX);
	for (const name of ["app-icon", "app-icon-rounded"]) checkMaster(name, "0 0 1024 1024");

	// Android crops the maskable icon to a circle. Paint that circle navy: anything left over is
	// artwork that would be cut off, or a tile that is not a full navy square.
	const outside = execFileSync("magick", [
		render("app-icon", 1024),
		...["-fill", NAVY, "-draw", "circle 512,512 512,103"],
		...["-format", "%k %[hex:u.p{0,0}]", "info:"],
	]).toString();
	if (!/^1 0A1633(FF)?$/.test(outside))
		throw new Error(
			"app-icon.svg must be a full navy square with its artwork within 409 units of the centre",
		);

	// Browser tabs: the small tile stays readable at 16 px and on light and dark tab bars.
	copyFileSync(master("app-icon-small"), stage("apps/web/public/logo.svg"));
	copyFileSync(master("app-icon-small"), stage("apps/docs/public/favicon.svg"));
	// Not in apps/web/src/app: Next would put it before the owner's own icon on every page.
	for (const ico of ["apps/web/public/favicon.ico", "apps/docs/public/favicon.ico"])
		execFileSync("magick", [
			render("app-icon-small", 16),
			render("app-icon-small", 32),
			render("app-icon-rounded", 48),
			"-strip",
			stage(ico),
		]);

	png(`${favicons}/favicon-96x96.png`, "app-icon-rounded", 96);
	png(`${favicons}/web-app-manifest-192x192.png`, "app-icon-rounded", 192);
	png(`${favicons}/web-app-manifest-512x512.png`, "app-icon-rounded", 512);

	// iOS and Android cut their own corners, so these are full, opaque squares.
	png(`${favicons}/apple-touch-icon.png`, "app-icon", 180, { opaque: true });
	png("apps/docs/public/apple-touch-icon.png", "app-icon", 180, { opaque: true });
	png(`${favicons}/web-app-manifest-maskable-512x512.png`, "app-icon", 512, { opaque: true });

	// Only the shape of a monochrome icon is used. Launchers mask it like the maskable icon, and at
	// 360 px the ear tips stay inside the safe circle (a radius of 40% of the icon).
	png(`${favicons}/web-app-manifest-monochrome-512x512.png`, "mark-mono", 360, { canvas: 512 });

	// The web app's inline mark.
	writeFileSync(
		stage("packages/ui/src/brand-mark.generated.ts"),
		`// Written by scripts/brand-icons.ts from packages/ui/brand/mark.svg. Do not edit.
export const BRAND_MARK_VIEW_BOX = "${VIEW_BOX}";
/** The part that is Sky Blue on every ground. */
export const BRAND_MARK_SKY =
	${JSON.stringify(sky)};
/** The part that is navy on light grounds and Ice on dark ones. */
export const BRAND_MARK_NAVY =
	${JSON.stringify(navy)};
`,
	);

	for (const target of staged)
		copyFileSync(path.join(work, "out", target), path.join(root, target));
} finally {
	rmSync(work, { recursive: true, force: true });
}
