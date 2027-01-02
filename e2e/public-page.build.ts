/**
 * Builds the pages that public-page.spec.ts opens, as static files, with the
 * real public components and invented content: no server, no database.
 * Run by the spec: bun e2e/public-page.build.ts <folder> <page...>
 */
import path from "node:path";
import { buildPublicSite } from "../apps/public/build";

const link = (title: string, url: string, config = {}) => ({ type: "link", title, url, config });
const links = (from: number, to: number) =>
	Array.from({ length: to - from + 1 }, (_, i) =>
		link(`Link ${from + i}`, `https://example.com/${from + i}`),
	);
const form = (config = {}) => ({
	type: "connect",
	title: "Write to me",
	config: { displayMode: "inline", ...config },
});
const embed = {
	type: "embed",
	title: "Our film",
	embedType: "youtube",
	embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
	config: {},
};

const ENGLISH = "We keep your message until we have answered it.";
const ARABIC = "نحتفظ برسالتك حتى نرد عليها.";
const written = { branding_pp_mode: "text", branding_pp_text: `${ENGLISH}\n\n${ARABIC}` };
const address = { branding_pp_mode: "url", branding_pp_url: "https://example.com/privacy" };
const none = { branding_pp_mode: "url", branding_pp_url: "" };
/** Ten links, the form on the page, two links. */
const formPage = (config = {}) => [...links(1, 10), form(config), ...links(11, 12)];

type Block = { type: string; title?: string; url?: string; config: object };
interface Page {
	blocks: Block[];
	settings?: Record<string, string>;
	profile?: { name?: string; bio?: string };
}

const pages: Record<string, Page> = {
	links: { blocks: links(1, 10), settings: { ...none, contact_form_enabled: "false" } },
	"form-address": { blocks: formPage(), settings: address },
	"form-written": {
		blocks: formPage({ showWhereMet: true }),
		settings: { ...written, captcha_provider: "recaptcha" },
	},
	"form-none": { blocks: formPage(), settings: { ...none, captcha_provider: "hcaptcha" } },
	"form-hebrew": {
		blocks: formPage({ showWhereMet: true }),
		settings: { ...address, site_language: "he" },
		profile: { name: "דוד לוי", bio: "כותב ומצייר" },
	},
	everything: {
		blocks: [
			link("Website", "https://example.com/"),
			embed,
			form(),
			{ type: "connect", title: "Ask a question", config: {} },
			...links(3, 9),
			link("Last link", "https://example.com/last"),
		],
		settings: written,
	},
	arabic: {
		blocks: [
			link("موقعي", "https://example.com/"),
			link("W".repeat(200), `https://example.com/${"a".repeat(280)}`),
			{ type: "text", config: { body: "اكتب إلى ada@example.com في أي وقت." } },
			embed,
			form({ showWhereMet: true }),
		],
		settings: { ...written, site_language: "ar" },
		profile: { name: "ليلى حسن", bio: "كاتبة ومصورة" },
	},
	hebrew: {
		blocks: [
			link("האתר שלי", "https://example.com/"),
			link("W".repeat(200), `https://example.com/${"a".repeat(280)}`),
			embed,
			form({ showWhereMet: true }),
		],
		settings: { ...written, site_language: "he" },
		profile: { name: "דוד לוי", bio: "כותב ומצייר" },
	},
	long: {
		blocks: [
			link("W".repeat(200), `https://example.com/${"a".repeat(280)}`),
			link(`https://example.com/${"b".repeat(180)}`, "https://example.com/b"),
			link("W".repeat(200), "https://example.com/c", {
				variant: "featured",
				description: "W".repeat(200),
			}),
			embed,
			form({ showWhereMet: true }),
		],
		settings: written,
		profile: { name: "N".repeat(100), bio: "W".repeat(160) },
	},
	dark: {
		blocks: [
			link("Website", "https://example.com/site"),
			{ type: "text", config: { body: "Words on a dark page." } },
			embed,
			form(),
			link("Last link", "https://example.com/last", { isHighlighted: true }),
		],
		settings: {
			...written,
			theme_preset: "abyssal",
			default_color_mode: "dark",
			banner_enabled: "true",
			banner_preset: "midnight",
		},
	},
};

const [out, ...names] = process.argv.slice(2);
if (!out || !names.length)
	throw new Error("Usage: bun e2e/public-page.build.ts <folder> <page...>");
for (const name of names) {
	const page = pages[name];
	if (!page) throw new Error(`Unknown page ${name}`);
	await buildPublicSite(
		{
			revision: name,
			publicOrigin: "https://profile.example.test",
			builtAt: "2026-01-01T00:00:00.000Z",
			profile: {
				name: "Ada Lovelace",
				image: null,
				bio: "Writes programs.",
				isVerified: true,
				...page.profile,
			},
			settings: {
				theme_preset: "default",
				contact_form_enabled: "true",
				captcha_provider: "turnstile",
				captcha_site_key: "public-site-key",
				seo_og_mode: "custom",
				...page.settings,
			},
			blocks: page.blocks.map((block, position) => ({
				...block,
				id: `b${position}`,
				position,
				isEnabled: true,
				status: "published",
				config: JSON.stringify(block.config),
			})),
			socialNetworks: [{ slug: "github", url: "https://github.com/ada", isActive: true }],
		},
		path.resolve(out),
		"https://api.example.test/api/contact",
	);
}
