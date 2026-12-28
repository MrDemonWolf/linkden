import { createHash } from "node:crypto";
import {
	copyFile,
	lstat,
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	resolveOgImageSettings,
	resolvePageMetadata,
} from "../../packages/validators/src/public-settings";
import {
	createPublicationArtifactFromSnapshot,
	createPublicationSnapshot,
} from "../../scripts/lib/public-artifacts";
import { renderStaticDocument } from "../web/src/components/public/static-document";
import { publicManifest } from "../web/src/lib/public-manifest";
import { prepareStaticPublicPage } from "../web/src/lib/static-public-page";
import { bundleReferencedPublicMedia, type PublicMediaSource } from "./media";
import { generateStaticOgImage, StaticOgError } from "./og";
import { createStaticSecurityFiles, embedSources } from "./security";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const web = path.join(repo, "apps/web");
const webRequire = createRequire(path.join(web, "package.json"));
const tailwindPath = webRequire.resolve("@tailwindcss/postcss");
const postcss = createRequire(tailwindPath)("postcss");
const tailwind = webRequire("@tailwindcss/postcss");
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

/** Default icons at the live site's URLs; static-document.tsx links them without a custom favicon. */
const DEFAULT_ICONS: Record<string, string> = {
	"favicon.ico": "src/app/favicon.ico",
	"favicon/apple-touch-icon.png": "public/favicon/apple-touch-icon.png",
	"favicon/favicon-96x96.png": "public/favicon/favicon-96x96.png",
	// Named by manifest.webmanifest.
	"favicon/web-app-manifest-192x192.png": "public/favicon/web-app-manifest-192x192.png",
	"favicon/web-app-manifest-512x512.png": "public/favicon/web-app-manifest-512x512.png",
	"favicon/web-app-manifest-maskable-512x512.png":
		"public/favicon/web-app-manifest-maskable-512x512.png",
	"favicon/web-app-manifest-monochrome-512x512.png":
		"public/favicon/web-app-manifest-monochrome-512x512.png",
	"logo.svg": "public/logo.svg",
};

/** The owner's 404 page: plain, self-contained, and without LinkDen's name or look. */
const NOT_FOUND_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found</title>
<style>
:root { color-scheme: light dark; --ground: #f5f6f8; --text: #16181d; --muted: #4d5461; }
@media (prefers-color-scheme: dark) { :root { --ground: #111318; --text: #f1f5f9; --muted: #a8b1c0; } }
* { box-sizing: border-box; margin: 0; }
body { min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 40px 24px; background: var(--ground); color: var(--text); font: 16px/1.5 system-ui, sans-serif; text-align: center; -webkit-text-size-adjust: 100%; }
h1 { font-size: 28px; line-height: 1.2; letter-spacing: -0.02em; text-wrap: balance; }
p { max-width: 44ch; margin-top: 12px; color: var(--muted); text-wrap: pretty; }
a { display: inline-flex; align-items: center; min-height: 44px; margin-top: 24px; padding: 8px 20px; border: 1px solid transparent; border-radius: 8px; background: var(--text); color: var(--ground); font-weight: 500; text-decoration: none; }
a:hover { text-decoration: underline; text-underline-offset: 3px; }
a:active { opacity: 0.85; }
a:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
</style>
</head>
<body>
<main>
<h1>Page not found</h1>
<p>There's no page at this address. The link may be old, or the address may have a typo.</p>
<a href="/">Go to the home page</a>
</main>
</body>
</html>
`;

export interface PublicBuildOptions {
	media?: PublicMediaSource;
}

/** Project authoring data once; frozen publication jobs use buildStaticSnapshot directly. */
export function buildPublicSite(
	input: unknown,
	outputRoot: string,
	contactAction?: string,
	options?: PublicBuildOptions,
) {
	return buildStaticSnapshot(createPublicationSnapshot(input), outputRoot, contactAction, options);
}

/** Build the exact frozen revision. No authoring rereads, schedule filtering, or deployment. */
export async function buildStaticSnapshot(
	input: unknown,
	outputRoot: string,
	contactAction?: string,
	options?: PublicBuildOptions,
) {
	const artifacts = createPublicationArtifactFromSnapshot(input);
	const destination = path.resolve(outputRoot, artifacts.snapshot.revision);
	await mkdir(outputRoot, { recursive: true });
	try {
		await lstat(destination);
		throw new Error("A static publication revision already exists");
	} catch (error) {
		if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
	}
	const temporary = `${destination}.building-${crypto.randomUUID()}`;
	await mkdir(temporary);
	try {
		const media = await bundleReferencedPublicMedia(artifacts.snapshot, options?.media);
		const { payload, files } = await prepareStaticPublicPage(media.snapshot, contactAction);
		const { seo_og_mode, seo_og_template, seo_og_image } = media.snapshot.settings;
		// The SEO form saves only what changed, so either key means the owner chose a template.
		const chosen = seo_og_mode !== "custom" && !!(seo_og_mode || seo_og_template);
		// "Upload image" with nothing uploaded still shares a picture: the template card.
		const og =
			resolveOgImageSettings(media.snapshot.settings).mode === "template" || !seo_og_image
				? await generateStaticOgImage(payload.data, media.snapshot.publicOrigin, media, {
						// A template nobody chose must not block publishing a name its fonts can't draw.
						anyName: !chosen,
					})
				: null;
		if (og) payload.data.settings.seoOgImage = `${media.snapshot.publicOrigin}/${og.path}`;
		// The document's fallbacks, resolved exactly as the live page's metadata.
		const metadata = resolvePageMetadata(payload.data.settings, payload.data.profile);
		payload.data.settings.seoTitle = metadata.title;
		payload.data.settings.seoDescription = metadata.description;
		const binaryFiles = new Map(media.files);
		if (og) binaryFiles.set(og.path, og.bytes);
		const assetsDir = path.join(temporary, "assets");
		await mkdir(assetsDir);
		for (const [file, bytes] of binaryFiles)
			await writeFile(path.join(temporary, file), bytes, { flag: "wx" });
		const fonts = await readdir(path.join(web, "public/fonts"));
		await mkdir(path.join(temporary, "fonts"));
		for (const file of fonts)
			await copyFile(path.join(web, "public/fonts", file), path.join(temporary, "fonts", file));
		await mkdir(path.join(temporary, "favicon"));
		for (const [file, source] of Object.entries(DEFAULT_ICONS))
			await copyFile(path.join(web, source), path.join(temporary, file));
		const cssSource = path.join(web, "src/index.css");
		const css = (
			await postcss([tailwind({ base: web, optimize: true })]).process(
				await readFile(cssSource, "utf8"),
				{ from: cssSource },
			)
		).css as string;
		const cssPath = `assets/profile-${hash(css).slice(0, 20)}.css`;
		await writeFile(path.join(temporary, cssPath), css);
		const bundle = await Bun.build({
			entrypoints: [path.join(web, "src/components/public/static-client.tsx")],
			outdir: assetsDir,
			target: "browser",
			format: "esm",
			tsconfig: path.join(web, "tsconfig.json"),
			minify: true,
			splitting: true,
			naming: {
				entry: "profile-[hash].[ext]",
				chunk: "chunk-[hash].[ext]",
				asset: "asset-[hash].[ext]",
			},
			define: {
				"process.env.NODE_ENV": JSON.stringify("production"),
				"process.env.NEXT_PUBLIC_SERVER_URL": JSON.stringify(""),
			},
			plugins: [
				{
					name: "public-only",
					setup(build) {
						build.onResolve(
							{
								filter:
									/^(?:@\/utils\/trpc|@\/lib\/auth-client|@linkden\/(?:db|auth|env)|next(?:\/|$))/,
							},
							() => {
								throw new Error("Private application dependency reached the public bundle");
							},
						);
					},
				},
				{
					// Bun writes one file for each group of parts that share code, and has no setting to
					// merge them. A part loaded on demand that also imports the page shares all of the
					// page's code, so a first visit asks for a few files instead of eleven.
					name: "one-shared-chunk",
					setup(build) {
						build.onLoad(
							{
								filter:
									/[\\/]components[\\/]public[\\/](?:consent-banner|contact-dialog|contact-form|privacy-dialog|share-menu)\.tsx$/,
							},
							async ({ path: file }) => ({
								contents: `${await readFile(file, "utf8")}\nimport "./static-page";\n`,
								loader: "tsx",
							}),
						);
					},
				},
			],
		});
		if (!bundle.success) throw new Error("Static browser bundle failed");
		const entry = bundle.outputs.find((file) => file.kind === "entry-point");
		if (!entry) throw new Error("Static browser entry is missing");
		const script = `/${path.relative(temporary, entry.path).split(path.sep).join("/")}`;
		files.set(
			"index.html",
			await renderStaticDocument(media.snapshot, payload, {
				script,
				stylesheet: `/${cssPath}`,
			}),
		);
		files.set("404.html", NOT_FOUND_HTML);
		// The web app manifest. `manifest.json` is taken: it is this build's private receipt.
		// The payload's settings are complete (resolvePublicPageSettings); its type is only looser.
		files.set(
			"manifest.webmanifest",
			JSON.stringify(publicManifest(payload.data as Parameters<typeof publicManifest>[0])),
		);
		const { publicOrigin, builtAt } = media.snapshot;
		files.set("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${publicOrigin}/sitemap.xml\n`);
		files.set(
			"sitemap.xml",
			`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${publicOrigin}/</loc><lastmod>${builtAt}</lastmod></url>\n</urlset>\n`,
		);
		for (const [file, contents] of createStaticSecurityFiles({
			html: files.get("index.html")!,
			contactAction: payload.contactEndpoint,
			captchaProvider: media.snapshot.settings.captcha_provider,
			imageOrigins: media.externalMediaOrigins,
			customCss: media.snapshot.settings.custom_css,
			embedSources: embedSources(payload.data.blocks),
		}))
			files.set(file, contents);
		for (const [file, contents] of files)
			await writeFile(path.join(temporary, file), contents, { flag: "wx" });
		const outputFiles = [
			...files.keys(),
			...binaryFiles.keys(),
			...fonts.map((file) => `fonts/${file}`),
			...Object.keys(DEFAULT_ICONS),
			cssPath,
			...bundle.outputs.map((file) =>
				path.relative(temporary, file.path).split(path.sep).join("/"),
			),
		];
		const manifest = {
			...artifacts.manifest,
			status: "local-static-renderer-only",
			deployable: false,
			nextVisibilityBoundary: artifacts.snapshot.nextVisibilityBoundary,
			pending: [
				...(media.dependencies.some((dependency) => dependency.kind === "unresolved-upload")
					? ["referenced-media-bundle"]
					: []),
				...(media.dependencies.some((dependency) => dependency.kind === "local-non-upload")
					? ["unresolved-local-media"]
					: []),
				...(media.dependencies.some((dependency) => dependency.kind === "external")
					? ["external-media-dependencies"]
					: []),
				...(media.externalHttpReview ? ["external-http-media-review"] : []),
				...(media.customCssReview ? ["custom-css-media-review"] : []),
				...(og ? [] : ["template-og-image"]),
				"scheduled-publication",
				"publication-controller",
				"service-worker-upgrade",
				"staging-routing-proof",
				"public-contact-integration",
				"static-security-policy",
			],
			media: {
				bundled: media.bundled,
				dependencies: media.dependencies,
			},
			og: og
				? {
						path: og.path,
						sha256: og.sha256,
						width: og.width,
						height: og.height,
						template: og.template,
						avatar: og.avatar,
					}
				: null,
			files: await Promise.all(
				[...new Set(outputFiles)].sort().map(async (file) => ({
					path: file,
					sha256: hash(await readFile(path.join(temporary, file))),
				})),
			),
		};
		await writeFile(
			path.join(temporary, "manifest.json"),
			`${JSON.stringify(manifest, null, 2)}\n`,
			{ flag: "wx" },
		);
		await rename(temporary, destination);
		return { destination, manifest };
	} catch (error) {
		await rm(temporary, { recursive: true, force: true });
		throw error;
	}
}

if (import.meta.main) {
	const [inputPath, outputRoot, contactAction] = process.argv.slice(2);
	if (!inputPath || !outputRoot || process.argv.length > 5) {
		console.error(
			"Usage: bun apps/public/build.ts <input.json> <output-root> [public-contact-action]",
		);
		process.exitCode = 1;
	} else {
		try {
			if ((await stat(inputPath)).size > 4 * 1024 * 1024)
				throw new Error("Publication input exceeds 4 MiB");
			const result = await buildPublicSite(
				JSON.parse(await readFile(inputPath, "utf8")),
				outputRoot,
				contactAction,
			);
			console.log(`Created local static renderer: ${result.destination}`);
			console.log(
				"Not deployable: read manifest.json for media, scheduling, and integration gates.",
			);
		} catch (error) {
			console.error(
				error instanceof StaticOgError
					? error.message
					: "Static build failed. Check validated input, contact/CAPTCHA configuration, and revision uniqueness.",
			);
			process.exitCode = 1;
		}
	}
}
