import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	canonicalOgSearch,
	normalizeOgAvatar,
	normalizeOgParams,
	ogAllowedOrigins,
	ogDrawsAvatar,
} from "@/lib/og-params";
import { OG_TEMPLATES } from "@/lib/og-templates";
import { ogTemplatePreviewUrl, SeoSection } from "../seo-section";

afterEach(cleanup);

it("offers every template, Doorway last, and reports the chosen id", () => {
	const onSeoOgTemplateChange = vi.fn();
	const noop = () => {};
	render(
		<SeoSection
			fallback={{ title: "Ada", description: "Ada's profile page and links." }}
			seoTitle=""
			seoDescription=""
			seoOgImage=""
			seoOgMode="template"
			seoOgTemplate="minimal"
			onSeoTitleChange={noop}
			onSeoDescriptionChange={noop}
			onSeoOgImageChange={noop}
			onSeoOgModeChange={noop}
			onSeoOgTemplateChange={onSeoOgTemplateChange}
		/>,
	);
	expect(
		screen.getByText(/Templates show the name and bio from your profile, not the title above\./),
	).toBeTruthy();
	expect(OG_TEMPLATES.at(-1)?.id).toBe("doorway");
	const templates = within(screen.getByRole("radiogroup", { name: "Template" }));
	expect(templates.getAllByRole("radio").map((tile) => tile.textContent)).toEqual(
		OG_TEMPLATES.map(({ name }) => name),
	);
	// Each one is drawn, at the size of the real image.
	for (const tile of templates.getAllByRole("radio")) {
		expect(tile.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 1200 630");
	}
	fireEvent.click(templates.getByRole("radio", { name: "Doorway" }));
	expect(onSeoOgTemplateChange).toHaveBeenCalledWith("doorway");
});

it.each([
	["absolute", `${window.location.origin}/api/images/avatar/1.png`],
	// What an upload saves.
	["relative", "/api/images/avatar/1.png"],
])(
	"asks for the card at the URL the route already treats as canonical (%s avatar)",
	(_, avatarUrl) => {
		const { origin } = window.location;
		for (const { id: template } of OG_TEMPLATES) {
			const url = ogTemplatePreviewUrl({
				template,
				profileName: "",
				bio: "",
				primaryColor: "",
				avatarUrl,
			});
			// The route's own steps: normalise the query, then compare it with what was asked for.
			const search = new URL(url, origin).searchParams;
			const params = normalizeOgParams(search);
			const avatar = ogDrawsAvatar(params.template)
				? normalizeOgAvatar(search.get("avatar"), origin, ogAllowedOrigins(origin))
				: "";
			expect(url).toBe(`/og?${canonicalOgSearch(params, avatar)}`);
			expect(search.get("avatar")).toBe(
				template === "profile" || template === "doorway"
					? `${origin}/api/images/avatar/1.png`
					: null,
			);
		}
	},
);

it("leaves out an avatar the route would refuse", () => {
	const url = ogTemplatePreviewUrl({
		template: "profile",
		profileName: "Ada",
		bio: "",
		primaryColor: "",
		avatarUrl: "https://attacker.example.test/api/images/avatar/1.png",
	});
	expect(url).not.toContain("avatar=");
});
