import { configure } from "@testing-library/react";
import { vi } from "vitest";
import type { PageData } from "../page-data";
import type { PageRuntime } from "../page-runtime";

/** For tests that wait for a part to load: the first import() of one is slow on a busy machine. */
export function allowSlowImports() {
	vi.setConfig({ testTimeout: 60_000 });
	configure({ asyncUtilTimeout: 15_000 });
}

type Block = PageData["blocks"][number];

export const runtime: PageRuntime = {
	contact: { kind: "trpc", url: "https://api.linkden.test" },
	vcardHref: (id) => `/card${id ? `/${id}` : ""}`,
};

export const block = (
	type: string,
	{ config, ...rest }: Partial<Omit<Block, "config">> & { config?: object } = {},
): Block => ({
	id: `${type}-1`,
	type,
	title: null,
	url: null,
	icon: null,
	embedType: null,
	embedUrl: null,
	position: 0,
	config: config ? JSON.stringify(config) : null,
	...rest,
});

export const video = block("embed", {
	title: "Clip",
	embedType: "youtube",
	embedUrl: "https://www.youtube.com/watch?v=Ex4mpleVid0",
});

export const pageData = (
	settings: Partial<PageData["settings"]> = {},
	blocks: Block[] = [],
	profile: Partial<PageData["profile"]> = {},
): PageData => ({
	profile: { name: "Ada", image: null, bio: null, isVerified: false, ...profile },
	blocks,
	socialNetworks: [],
	settings: {
		seoTitle: null,
		seoDescription: null,
		seoOgImage: null,
		brandingEnabled: false,
		brandingText: "",
		defaultColorMode: "light",
		vcardEnabled: false,
		contactFormEnabled: false,
		captchaProvider: "none",
		captchaSiteKey: null,
		bannerPreset: null,
		bannerEnabled: false,
		themePreset: "default",
		customPrimary: null,
		customSecondary: null,
		customAccent: null,
		customBackground: null,
		customCss: null,
		socialIconShape: null,
		consentBannerEnabled: true,
		...settings,
	},
});

/** One block of each kind a page can hold. */
export const everyBlock = (): Block[] => [
	block("header", { title: "My work" }),
	block("link", { title: "Site", url: "https://example.com/" }),
	block("text", { config: { body: "Some words" } }),
	block("image", { title: "Wolf", config: { src: "https://example.com/wolf.png" } }),
	block("divider"),
	video,
	block("location", { title: "Chicago", config: { address: "Chicago", linkType: "google" } }),
	block("vcard", { title: "My card" }),
	block("connect", { title: "Write to me", config: { displayMode: "inline" } }),
];
