// @vitest-environment node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let directory: string;
beforeAll(async () => {
	directory = await mkdtemp(path.join(os.tmpdir(), "linkden-static-og-"));
});
afterAll(async () => {
	await rm(directory, { recursive: true, force: true });
});
const origin = "https://profile.example.test";
const png =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const code = `
import { generateStaticOgImage } from ${JSON.stringify(path.join(process.cwd(), "apps/public/og.ts"))};
const input = await Bun.stdin.json();
const files = new Map((input.media ?? []).map(row => [row.path, Buffer.from(row.base64, "base64")]));
try {
  const result = await generateStaticOgImage(input.page, input.origin, {files, bundled: input.media ?? []}, {anyName: input.anyName});
  await Bun.write(input.output, result.bytes);
  console.log(JSON.stringify({path:result.path,sha256:result.sha256,width:result.width,height:result.height,template:result.template,avatar:result.avatar}));
} catch (error) { console.error(error.message); process.exitCode = 1; }
`;
function render(
	template: string,
	options: {
		name?: string;
		bio?: string;
		image?: string;
		origin?: string;
		anyName?: boolean;
		media?: { path: string; contentType: string; base64: string }[];
	} = {},
) {
	const output = path.join(directory, crypto.randomUUID());
	const run = spawnSync("bun", ["--no-install", "-e", code], {
		cwd: process.cwd(),
		encoding: "utf8",
		timeout: 30_000,
		input: JSON.stringify({
			output,
			origin: options.origin ?? origin,
			page: {
				profile: {
					name: options.name ?? "Blue Wolf",
					bio: options.bio ?? "My public links",
					image: options.image ?? null,
				},
				settings: { seoOgTemplate: template, customPrimary: "#123456" },
			},
			media: options.media,
			anyName: options.anyName,
		}),
	});
	return { ...run, output };
}

const fontCode = `
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { generateStaticOgImage } from ${JSON.stringify(path.join(process.cwd(), "apps/public/og.ts"))};
import { ogContentFromPage } from ${JSON.stringify(path.join(process.cwd(), "apps/web/src/lib/og-params.ts"))};
import { loadOgFonts, OG_IMAGE_SIZE, renderOgTemplate } from ${JSON.stringify(path.join(process.cwd(), "apps/web/src/lib/og-template.tsx"))};
const { ImageResponse } = await import(createRequire(${JSON.stringify(path.join(process.cwd(), "apps/web/package.json"))}).resolve("next/og"));
const page = { profile: { name: "Nguyễn Wolf", bio: "My links" }, settings: { customPrimary: "#123456", seoOgTemplate: "bold" } };
const { params } = ogContentFromPage(page, null, "${origin}", new Set());
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const draw = async fonts => sha(new Uint8Array(await new ImageResponse(renderOgTemplate(params, ""), { ...OG_IMAGE_SIZE, ...(fonts && { fonts }) }).arrayBuffer()));
const fonts = await loadOgFonts(async file => new Uint8Array(await readFile("apps/web/public/og-fonts/" + file)).buffer);
const offline = await generateStaticOgImage(page, "${origin}", { files: new Map(), bundled: [] });
const thin = fonts.filter(({ name, weight }) => name !== "Geist" || weight === 400);
console.log(JSON.stringify({ offline: offline.sha256, live: await draw(fonts), thin: await draw(thin), fallback: await draw() }));
`;

type Pixel = (red: number, green: number, blue: number) => boolean;
const differsFrom = (ground: string): Pixel => {
	const [red, green, blue] = Buffer.from(ground.slice(1), "hex");
	return (r, g, b) => r !== red || g !== green || b !== blue;
};

/** The box around every pixel `isInk` accepts, from column `fromX` on. */
function inkBox(png: Buffer, isInk: Pixel, fromX = 0) {
	const idat: Buffer[] = [];
	for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12)
		if (png.toString("latin1", at + 4, at + 8) === "IDAT")
			idat.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
	expect([png[24], png[25]]).toEqual([8, 6]); // 8-bit RGBA
	const raw = inflateSync(Buffer.concat(idat));
	const stride = 1200 * 4;
	let previous = new Uint8Array(stride);
	const box = { left: 1200, right: -1, top: 630, bottom: -1 };
	for (let y = 0; y < 630; y++) {
		const start = y * (stride + 1);
		const filter = raw[start]!;
		const row = Uint8Array.from(raw.subarray(start + 1, start + 1 + stride));
		for (let i = 0; i < stride; i++) {
			const a = i >= 4 ? row[i - 4]! : 0;
			const b = previous[i]!;
			const c = i >= 4 ? previous[i - 4]! : 0;
			const p = a + b - c;
			const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
			const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			row[i]! += [0, a, b, (a + b) >> 1, paeth][filter]!;
		}
		for (let x = fromX; x < 1200; x++)
			if (isInk(row[x * 4]!, row[x * 4 + 1]!, row[x * 4 + 2]!)) {
				box.left = Math.min(box.left, x);
				box.right = Math.max(box.right, x);
				box.top = Math.min(box.top, y);
				box.bottom = y;
			}
		previous = row;
	}
	return box;
}

describe("offline static OG images", () => {
	const hashes = new Set<string>();
	it.each(["minimal", "gradient", "bold", "profile", "doorway"])(
		"renders an actual %s PNG with the expected dimensions",
		async (template) => {
			const result = render(template);
			expect(result.status, result.stderr).toBe(0);
			const metadata = JSON.parse(result.stdout);
			const bytes = await readFile(result.output);
			expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
			expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
			expect(metadata.template).toBe(template);
			expect(metadata.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
			expect(hashes.has(metadata.sha256)).toBe(false);
			hashes.add(metadata.sha256);
		},
		30_000,
	);

	it("draws both renderers' cards from the same font files", async () => {
		const result = spawnSync("bun", ["--no-install", "-e", fontCode], {
			cwd: process.cwd(),
			encoding: "utf8",
			timeout: 30_000,
			env: { ...process.env, NODE_ENV: "production" },
		});
		expect(result.status, result.stderr).toBe(0);
		const hashes = JSON.parse(result.stdout);
		// The live route's call (shared template, shared files) gives the same bytes.
		expect(hashes.offline).toBe(hashes.live);
		// Without the files the renderer falls back to another face, so they were used.
		expect(hashes.offline).not.toBe(hashes.fallback);
		// Sora lacks the ễ in this name: it comes from Geist Bold, not Geist Regular.
		expect(hashes.offline).not.toBe(hashes.thin);
	}, 30_000);

	it.each<[string, Pixel, number]>([
		["minimal", differsFrom("#fafafa"), 0],
		// The ground and its circles are dark for this theme; only the text is light.
		["gradient", (r, g, b) => Math.min(r, g, b) > 0x80, 0],
		// Bold's bar and Doorway's arch touch the edges they stand on, by design: skip them.
		["bold", differsFrom("#0a0a0a"), 24],
		// The white card itself, on its tinted page.
		["profile", (r, g, b) => r + g + b === 765, 0],
		["doorway", differsFrom("#123456"), 510],
	])(
		"keeps mid-length and full-length text inside the %s card",
		async (template, isInk, fromX) => {
			// Unbroken wide letters are the worst case for wrapping. 50 and 300 are the app's
			// own limits; the others sit just under the points where the text steps down.
			// The two with spaces fill the most lines beside Profile's large photo.
			const words = (text: string, length: number) => text.repeat(60).slice(0, length).trim();
			for (const [name, bio] of [
				["W".repeat(18), "W".repeat(28)],
				["W".repeat(32), "W".repeat(28)],
				["W".repeat(18), "W".repeat(90)],
				["W".repeat(32), "W".repeat(45)],
				["W".repeat(18), "W".repeat(180)],
				["W".repeat(32), "W".repeat(180)],
				["W".repeat(50), "W".repeat(180)],
				["W".repeat(32), "W".repeat(300)],
				["W".repeat(50), "W".repeat(300)],
				["WWWWWWW WWWWWWW", words("bold ", 135)],
				["W".repeat(32), words("bold ", 90)],
			] as const) {
				const result = render(template, { name, bio });
				expect(result.status, result.stderr).toBe(0);
				const box = inkBox(await readFile(result.output), isInk, fromX);
				const size = `${name.length}/${bio.length}`;
				expect(box.top, size).toBeGreaterThanOrEqual(28);
				expect(box.bottom, size).toBeLessThanOrEqual(601);
				expect(box.right, size).toBeLessThanOrEqual(1155);
				expect(box.left, size).toBeGreaterThanOrEqual(fromX + 44);
				if (template === "minimal" || template === "profile")
					expect(Math.abs(box.left - (1199 - box.right)), size).toBeLessThan(12);
			}
		},
		60_000,
	);

	it("uses only approved bundled avatar bytes and retains the initials fallback for remote avatars", async () => {
		const asset = { path: "assets/media-avatar.png", contentType: "image/png", base64: png };
		const approved = render("profile", { image: `${origin}/${asset.path}`, media: [asset] });
		expect(approved.status, approved.stderr).toBe(0);
		expect(JSON.parse(approved.stdout).avatar).toBe("bundled");
		const external = render("profile", { image: "https://unapproved.example.test/private.png" });
		expect(external.status, external.stderr).toBe(0);
		expect(JSON.parse(external.stdout).avatar).toBe("initials");
		expect(JSON.parse(external.stdout).sha256).not.toBe(JSON.parse(approved.stdout).sha256);
	}, 30_000);

	it.each(["image/webp", "image/x-icon"])(
		"retains the live initials fallback for unsupported %s avatars",
		(contentType) => {
			const asset = { path: "assets/media-unsupported", contentType, base64: png };
			const result = render("profile", { image: `${origin}/${asset.path}`, media: [asset] });
			expect(result.status, result.stderr).toBe(0);
			expect(JSON.parse(result.stdout).avatar).toBe("initials");
		},
		30_000,
	);

	it.each([
		["an emoji", "Streamer 🐺🏳️‍🌈 and 1️⃣ maker", "Streamer and 1 maker"],
		["an emoji-only", "🐺", ""],
		["a mixed-script", "Designer 東京", "Designer"],
		["a non-Latin", "東京の配信者 🐺", ""],
	])(
		"still renders the card for %s bio, without the unsupported text",
		(_, bio, shown) => {
			const result = render("minimal", { bio });
			expect(result.status, result.stderr).toBe(0);
			const expected = render("minimal", { bio: shown });
			expect(JSON.parse(result.stdout).sha256).toBe(JSON.parse(expected.stdout).sha256);
		},
		30_000,
	);

	it("draws the drawable part of a name, else the site address, when no template was chosen", () => {
		const sha = (options: Parameters<typeof render>[1]) => {
			const result = render("minimal", options);
			expect(result.status, result.stderr).toBe(0);
			return JSON.parse(result.stdout).sha256;
		};
		expect(sha({ name: "דוד לוי", bio: "שלום", anyName: true })).toBe(
			sha({ name: "profile.example.test", bio: "" }),
		);
		expect(sha({ name: "Wolf 🐺", bio: "hi", anyName: true })).toBe(
			sha({ name: "Wolf", bio: "hi" }),
		);
		// A hostname can be longer than a name may be: it is cut, not refused.
		const host = `${"a".repeat(60)}.${"b".repeat(60)}.example.test`;
		expect(sha({ name: "דוד", anyName: true, origin: `https://${host}` })).toBe(
			sha({ name: host.slice(0, 100) }),
		);
	}, 30_000);

	it("rejects missing emoji assets without leaking text or attempting a provider connection", () => {
		const result = render("minimal", { name: "PRIVATE_MARKER 🐺" });
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("outside the bundled font");
		expect(result.stderr).not.toContain("PRIVATE_MARKER");
	}, 30_000);

	it("stops for an unsupported name only when the owner saved a template", async () => {
		const build = (
			settings: Record<string, string>,
			name = "Wolf 🐺",
			revision: string = crypto.randomUUID(),
		) =>
			spawnSync(
				"bun",
				[
					"--no-install",
					"-e",
					`import { buildStaticSnapshot } from ${JSON.stringify(path.join(process.cwd(), "apps/public/build.ts"))};
import { createPublicationSnapshot } from ${JSON.stringify(path.join(process.cwd(), "packages/validators/src/publication.ts"))};
const { snapshot, output } = await Bun.stdin.json();
try { await buildStaticSnapshot(createPublicationSnapshot(snapshot), output); }
catch (error) { console.error(error.message); process.exitCode = 1; }`,
				],
				{
					cwd: process.cwd(),
					encoding: "utf8",
					timeout: 60_000,
					input: JSON.stringify({
						output: path.join(directory, "build"),
						snapshot: {
							revision,
							publicOrigin: origin,
							builtAt: "2026-11-05T12:00:00.000Z",
							profile: { name, image: null, bio: null, isVerified: false },
							settings,
							blocks: [],
							socialNetworks: [],
						},
					}),
				},
			);
		// The SEO form saves only the changed key, so a picked template has no seo_og_mode.
		const chosen = build({ seo_og_template: "bold" });
		expect(chosen.status).toBe(1);
		expect(chosen.stderr).toContain("outside the bundled font");
		const page = (revision: string) =>
			readFile(path.join(directory, "build", revision, "index.html"), "utf8");
		// With no template saved the page is published, and with its picture.
		const untouchedRevision = crypto.randomUUID();
		const untouched = build({}, undefined, untouchedRevision);
		expect(untouched.status, untouched.stderr).toBe(0);
		expect(await page(untouchedRevision)).toContain(
			`property="og:image" content="${origin}/assets/og-`,
		);
		// A card that is published says how big it is and what it shows, like the live page.
		const namedRevision = crypto.randomUUID();
		const named = build({}, "Ada", namedRevision);
		expect(named.status, named.stderr).toBe(0);
		const html = await page(namedRevision);
		expect(html).toContain('property="og:image:width" content="1200"');
		expect(html).toContain('property="og:image:height" content="630"');
		expect(html).toContain('property="og:image:alt" content="Ada"');
		expect(html).toContain('name="description" content="Links from Ada, all on one page."');
	}, 130_000);
});
