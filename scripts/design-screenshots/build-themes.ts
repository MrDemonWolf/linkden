// ─── Build the sample page in every theme ────────────────────────────────────
// bun scripts/design-screenshots/build-themes.ts [work-dir]
//
// Step 1 of the landing page's theme captures (README.md, section 4). Renders the
// profile in fixture.json with the real static page builder, once per preset, into
// <work-dir>/<preset>/. No server and no database. Needs Bun (the builder does) and
// ImageMagick. Without a folder it makes a temporary one and prints it.

import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildPublicSite } from "../../apps/public/build";
import { themePresets } from "../../packages/ui/src/themes";
import fixture from "./fixture.json";
import { applyImage, generateImage } from "./seed";
import { THEME_PAGE_ORIGIN } from "./theme-page";

const workDir = process.argv[2]
	? resolve(process.argv[2])
	: mkdtempSync(join(tmpdir(), "linkden-themes-"));
const imageDir = join(workDir, "images");
mkdirSync(imageDir, { recursive: true });

const data = structuredClone(fixture.data);
const uploads = new Map<string, Uint8Array<ArrayBuffer>>();
for (const [index, image] of fixture.seedImages.entries()) {
	const key = `${image.purpose}/00000000-0000-4000-8000-00000000000${index}.png`;
	uploads.set(key, new Uint8Array(generateImage(image.id, imageDir)));
	for (const target of image.targets) applyImage(data, target, `/api/images/${key}`);
}

async function readUpload(key: string): Promise<Response> {
	const bytes = uploads.get(key);
	if (!bytes) return new Response(null, { status: 404 });
	return new Response(bytes, {
		headers: { "content-type": "image/png", "content-length": String(bytes.length) },
	});
}

for (const theme of themePresets) {
	const { destination } = await buildPublicSite(
		{
			schemaVersion: 1,
			revision: theme.name,
			publicOrigin: THEME_PAGE_ORIGIN,
			builtAt: "2026-12-24T12:00:00.000Z",
			profile: {
				name: fixture.account.name,
				image: null,
				bio: data.settings.bio,
				isVerified: true,
			},
			settings: {
				...data.settings,
				theme_preset: theme.name,
				consent_banner_enabled: "false",
				contact_form_enabled: "false",
			},
			// The first few blocks, without the featured link at position 1: its cover fills the screen.
			blocks: data.blocks
				.filter((block) => block.position < 6 && block.position !== 1)
				.map((block) => ({ ...block, createdAt: null })),
			socialNetworks: data.socialNetworks,
		},
		workDir,
		undefined,
		{ media: { origins: [THEME_PAGE_ORIGIN], read: readUpload } },
	);
	console.log(destination);
}
console.log(
	`\nNext: bunx --package=tsx tsx scripts/design-screenshots/shoot-themes.ts ${workDir} [output-dir]`,
);
