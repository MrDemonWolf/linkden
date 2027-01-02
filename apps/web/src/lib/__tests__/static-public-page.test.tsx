import { act, cleanup, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it } from "vitest";
import { createPublicationArtifacts } from "../../../../../scripts/lib/public-artifacts";
import { publicPayloadJson, renderStaticDocument } from "../../components/public/static-document";
import { StaticPage } from "../../components/public/static-page";
import { prepareStaticPublicPage } from "../static-public-page";

function input() {
	const rows = [
		{ type: "header", title: "My work", config: { layout: "list" } },
		{
			type: "link",
			title: "Website",
			icon: "lucide:link",
			url: "https://example.com/",
			config: {},
		},
		{ type: "text", config: { body: "Profile notes" } },
		{
			type: "embed",
			title: "Video",
			embedType: "youtube",
			embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
			config: {},
		},
		{ type: "connect", title: "Connect With Me", config: {} },
		{ type: "vcard", title: "Save contact", config: { fullName: "Ada Example", phone: "+1234" } },
		{ type: "location", title: "Chicago", config: { address: "Chicago", linkType: "google" } },
		{
			type: "image",
			title: "Gallery",
			config: { src: "https://example.com/image.png", alt: "Landscape" },
		},
		{ type: "divider", config: {} },
	];
	return {
		revision: "static-test",
		publicOrigin: "https://profile.example.test",
		builtAt: "2026-11-05T12:00:00.000Z",
		profile: { name: "Ada", image: null, bio: "Hello", isVerified: false },
		settings: {
			theme_preset: "default",
			contact_form_enabled: "true",
			captcha_provider: "turnstile",
			captcha_site_key: "public-site-key",
			vcard_enabled: "true",
			email_api_key: "PRIVATE_SECRET",
		},
		blocks: rows.map((row, position) => ({
			...row,
			id: `block-${position}`,
			position,
			isEnabled: true,
			status: "published",
			config: JSON.stringify(row.config),
		})),
		socialNetworks: [{ slug: "github", url: "https://github.com/ada", isActive: true }],
	};
}

afterEach(cleanup);

describe("shared static profile renderer", () => {
	it("renders all nine existing block types, static vCards, social icons and gated embeds", async () => {
		const artifacts = createPublicationArtifacts(input());
		const { payload, files } = await prepareStaticPublicPage(
			artifacts.snapshot,
			"https://api.example.test/api/contact",
		);
		const html = await renderStaticDocument(artifacts.snapshot, payload, {
			script: "/assets/client.js",
			stylesheet: "/assets/style.css",
		});
		const document = new DOMParser().parseFromString(html, "text/html");
		// The only place HTML allows a style inside noscript.
		expect(document.querySelectorAll("head > noscript > style")).toHaveLength(1);
		expect(document.querySelector("body noscript style")).toBeNull();
		for (const text of [
			"My work",
			"Website",
			"Profile notes",
			"Video",
			// The button has no words of its own: the title is the dialog's.
			"Contact me",
			"Save contact",
			"Chicago",
			"Load YouTube",
		])
			expect(document.getElementById("public-profile")?.textContent).toContain(text);
		expect(payload.data.blocks).toHaveLength(9);
		expect(payload.data.blocks[1]?.iconSvg?.kind).toBe("lucide");
		expect(document.querySelector(".ld-divider-block")).not.toBeNull();
		expect(document.querySelector('nav[aria-label="Social links"]')).not.toBeNull();
		expect(document.querySelector<HTMLImageElement>('img[alt="Landscape"]')?.style.objectFit).toBe(
			"contain",
		);
		expect(html).not.toContain("<iframe");
		expect(html).not.toContain("PRIVATE_SECRET");
		expect(html).not.toContain("/trpc");
		expect(html).not.toContain("get-session");
		expect(html).not.toContain("/api/vcard");
		expect([...files.values()].join("\n")).toContain("FN:Ada Example");
		expect(payload.blockVcardHrefs["block-5"]).toMatch(/^\/assets\/contact-[a-f0-9]+\.vcf$/);
	});

	it.each([
		[undefined, "#0b6e4f", ["/logo.svg", "/favicon/favicon-96x96.png"]],
		["https://profile.example.test/assets/media-icon.png", undefined, null],
	])(
		"sends the live page's head metadata with favicon %s",
		async (favicon, customPrimary, defaults) => {
			const raw = input();
			Object.assign(raw.settings, {
				default_color_mode: "dark",
				...(favicon ? { branding_favicon_url: favicon } : {}),
				...(customPrimary ? { custom_primary: customPrimary } : {}),
			});
			const { snapshot } = createPublicationArtifacts(raw);
			const { payload } = await prepareStaticPublicPage(
				snapshot,
				"https://api.example.test/api/contact",
			);
			const html = await renderStaticDocument(snapshot, payload, {
				script: "/assets/client.js",
				stylesheet: "/assets/style.css",
			});
			const {
				documentElement: root,
				head,
				body,
			} = new DOMParser().parseFromString(html, "text/html");
			const hrefs = (rel: string) =>
				[...head.querySelectorAll(`link[rel="${rel}"]`)].map((link) => link.getAttribute("href"));
			expect(hrefs("icon")).toEqual(defaults ?? [favicon]);
			expect(hrefs("apple-touch-icon")).toEqual([favicon ?? "/favicon/apple-touch-icon.png"]);
			expect(hrefs("manifest")).toEqual(["/manifest.webmanifest"]);
			expect(head.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toMatch(
				customPrimary ?? /^#[0-9a-f]{6}$/i,
			);
			expect(body.className).toBe("public-scope antialiased");
			// Native controls follow the same attribute as the pre-paint script and the toggle.
			expect(root.dataset.ldMode).toBe("dark");
			expect(head.querySelector(":scope > style")?.textContent).toBe(
				"html{color-scheme:light}html[data-ld-mode=dark]{color-scheme:dark}",
			);
		},
	);

	it("prints a written policy once, and a stored text nowhere when a link is in use", async () => {
		const build = async (settings: Record<string, string>) => {
			const raw = input();
			Object.assign(raw.settings, settings);
			const { snapshot } = createPublicationArtifacts(raw);
			const { payload } = await prepareStaticPublicPage(
				snapshot,
				"https://api.example.test/api/contact",
			);
			return renderStaticDocument(snapshot, payload, {
				script: "/assets/client.js",
				stylesheet: "/assets/style.css",
			});
		};
		const text = { branding_pp_mode: "text", branding_pp_text: "WRITTEN POLICY\n\nTwo." };
		const written = new DOMParser().parseFromString(await build(text), "text/html");
		const copies = written.querySelectorAll("#ld-privacy-text");
		expect(copies).toHaveLength(1);
		expect(copies[0]?.textContent).toBe("WRITTEN POLICY\n\nTwo.");
		expect(copies[0]?.closest("details")?.className).toContain("ld-privacy-noscript");
		const linked = await build({
			...text,
			branding_pp_mode: "url",
			branding_pp_url: "https://ada.test/privacy",
		});
		expect(linked).toContain("https://ada.test/privacy");
		expect(linked).not.toContain("WRITTEN POLICY");
	});

	it("tells search engines who the page is about, once, and asks early for its fonts", async () => {
		const { snapshot } = createPublicationArtifacts(input());
		const { payload } = await prepareStaticPublicPage(
			snapshot,
			"https://api.example.test/api/contact",
		);
		const html = await renderStaticDocument(snapshot, payload, {
			script: "/assets/client.js",
			stylesheet: "/assets/style.css",
		});
		const { head, documentElement } = new DOMParser().parseFromString(html, "text/html");
		const facts = documentElement.querySelectorAll('script[type="application/ld+json"]');
		expect(facts).toHaveLength(1);
		expect(JSON.parse(facts[0]!.textContent!).mainEntity).toMatchObject({
			name: "Ada",
			url: "https://profile.example.test/",
			sameAs: ["https://github.com/ada"],
		});
		expect(head.querySelectorAll('link[rel="preload"][as="font"]')).toHaveLength(2);
	});

	it("shows the account name and no bio when the saved ones are only spaces", async () => {
		const raw = input();
		Object.assign(raw.settings, { profile_name: "  ", bio: " \n " });
		raw.profile.bio = "  ";
		const { snapshot } = createPublicationArtifacts(raw);
		const { payload } = await prepareStaticPublicPage(
			snapshot,
			"https://api.example.test/api/contact",
		);
		expect(payload.data.profile).toMatchObject({ name: "Ada", bio: null });
		const html = await renderStaticDocument(snapshot, payload, {
			script: "/assets/client.js",
			stylesheet: "/assets/style.css",
		});
		const { documentElement: doc } = new DOMParser().parseFromString(html, "text/html");
		expect(doc.querySelector("h1")?.textContent).toBe("Ada");
		expect(doc.querySelector(".ld-bio")).toBeNull();
		const facts = doc.querySelector('script[type="application/ld+json"]')!;
		const { mainEntity } = JSON.parse(facts.textContent!);
		expect(mainEntity.name).toBe("Ada");
		expect(mainEntity).not.toHaveProperty("description");
	});

	it("shows toast feedback in the page's current colour mode", async () => {
		const { snapshot } = createPublicationArtifacts(input());
		const { payload } = await prepareStaticPublicPage(
			snapshot,
			"https://api.example.test/api/contact",
		);
		document.documentElement.dataset.ldMode = "dark";
		try {
			render(<StaticPage payload={payload} />);
			// The toasts come with the share menu, which loads on use.
			act(() => screen.getByRole("button", { name: "Share this page" }).click());
			await screen.findByRole("menu", {}, { timeout: 15_000 });
			act(() => void toast.success("Link copied"));
			const toaster = (await screen.findByText("Link copied")).closest("[data-sonner-toaster]");
			expect(toaster?.getAttribute("data-sonner-theme")).toBe("dark");
			// What the page's inline script does on a press of the switch.
			await act(async () => {
				document.documentElement.dataset.ldMode = "light";
			});
			expect(toaster?.getAttribute("data-sonner-theme")).toBe("light");
		} finally {
			delete document.documentElement.dataset.ldMode;
		}
	}, 30_000);

	it.each([
		["he", "he", "rtl"],
		["pt-BR", "pt-BR", "ltr"],
		["not a language", "en", "ltr"],
		["", "en", "ltr"],
	])("sets the document's language and direction for Page language %j", async (tag, lang, dir) => {
		const { snapshot } = createPublicationArtifacts(input());
		const { payload } = await prepareStaticPublicPage(
			snapshot,
			"https://api.example.test/api/contact",
		);
		// The publisher refuses a bad tag before this; the document must not trust that.
		payload.data.settings.siteLanguage = tag;
		const html = await renderStaticDocument(snapshot, payload, {
			script: "/assets/client.js",
			stylesheet: "/assets/style.css",
		});
		const { documentElement: root } = new DOMParser().parseFromString(html, "text/html");
		expect([root.lang, root.dir]).toEqual([lang, dir]);
		expect(root.querySelector(".ld-theme")?.getAttribute("dir")).toBe(dir);
	});

	it("preserves an explicit image crop setting through validation, snapshot and rendering", async () => {
		const raw = input();
		const image = raw.blocks.find((row) => row.type === "image");
		if (!image) throw new Error("Image fixture missing");
		image.config = JSON.stringify({
			src: "https://example.com/image.png",
			alt: "Cropped landscape",
			aspect: "1:1",
			fit: "cover",
		});
		const artifacts = createPublicationArtifacts(raw);
		const { payload } = await prepareStaticPublicPage(
			artifacts.snapshot,
			"https://api.example.test/api/contact",
		);
		const html = await renderStaticDocument(artifacts.snapshot, payload, {
			script: "/assets/client.js",
			stylesheet: "/assets/style.css",
		});
		const document = new DOMParser().parseFromString(html, "text/html");
		const picture = document.querySelector<HTMLImageElement>('img[alt="Cropped landscape"]');
		expect(picture?.style.objectFit).toBe("cover");
		expect(picture?.parentElement?.style.aspectRatio).toBe("1 / 1");
	});

	it("requires explicit public contact and CAPTCHA instead of silently dropping contact forms", async () => {
		const artifacts = createPublicationArtifacts(input());
		await expect(prepareStaticPublicPage(artifacts.snapshot)).rejects.toThrow(
			/explicit public contact/,
		);
	});

	it("keeps scheduled future content out of HTML and safely escapes inert hydration JSON", async () => {
		const raw = input();
		raw.profile.bio = "</script><script>INJECTED</script>";
		const artifacts = createPublicationArtifacts({
			...raw,
			blocks: [
				...raw.blocks,
				{
					id: "future",
					type: "text",
					config: JSON.stringify({ body: "FUTURE_PRIVATE" }),
					position: 20,
					isEnabled: true,
					status: "published",
					scheduledStart: "2026-11-06T00:00:00.000Z",
				},
			],
		});
		const { payload } = await prepareStaticPublicPage(
			artifacts.snapshot,
			"https://api.example.test/api/contact",
		);
		expect(publicPayloadJson(payload)).not.toContain("<");
		const html = await renderStaticDocument(artifacts.snapshot, payload, {
			script: "/client.js",
			stylesheet: "/style.css",
		});
		expect(html).not.toContain("FUTURE_PRIVATE");
		expect(html).not.toContain("<script>INJECTED");
		expect(artifacts.snapshot.nextVisibilityBoundary).toBe("2026-11-06T00:00:00.000Z");
	});
});
