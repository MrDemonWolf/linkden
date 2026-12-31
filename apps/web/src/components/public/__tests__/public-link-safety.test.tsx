import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LinkBlock } from "../link-block";
import { LocationBlock } from "../location-block";
import { resolvePrivacyNotice } from "../privacy-notice";
import { ProfileSocialIcons } from "../profile-social-icons";

afterEach(cleanup);

describe("stored public link safety", () => {
	it("renders safe HTTP(S) social links and skips invalid stored URLs", () => {
		const urls = [
			"https://example.com/profile",
			"http://example.com/profile",
			"javascript:alert(1)",
			"data:text/html,example",
			"/admin/settings",
			"not a URL",
		];
		const networks = urls.map((url, i) => ({
			slug: `network-${i}`,
			name: `Network ${i}`,
			url,
			hex: "",
			svgPath: "",
		}));
		const { container, rerender } = render(<ProfileSocialIcons networks={networks} fills={{}} />);
		expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(
			urls.slice(0, 2),
		);
		expect(screen.getByRole("link", { name: "Network 0 (opens in new tab)" })).toBeTruthy();
		// None left: no empty row of icons.
		rerender(<ProfileSocialIcons networks={networks.slice(2)} fills={{}} />);
		expect(container.innerHTML).toBe("");
	});

	it("draws each icon with the fill worked out for it", () => {
		const { container } = render(
			<ProfileSocialIcons
				networks={["linkedin", "youtube"].map((slug) => ({
					slug,
					name: slug,
					hex: "",
					url: "https://example.com",
					svgPath: "M0 0h24v24H0z",
				}))}
				fills={{ linkedin: "var(--pt-cardFg)" }}
			/>,
		);
		expect([...container.querySelectorAll("path")].map((p) => p.getAttribute("fill"))).toEqual([
			"var(--pt-cardFg)",
			"currentColor",
		]);
	});

	it("gives a link with an unusable address no href at all", () => {
		render(
			<LinkBlock
				block={{ id: "l", title: "Site", url: "javascript:alert(1)", icon: null }}
				config={{}}
			/>,
		);
		expect(screen.getByText("Site").closest("a")).not.toHaveAttribute("href");
	});

	it("shows a long title whole, in a row and on a featured picture", () => {
		const title = "Long".repeat(50);
		const draw = (config: object) => {
			cleanup();
			render(
				<LinkBlock
					block={{ id: "l", title, url: "https://example.com", icon: null }}
					config={{ ...config }}
				/>,
			);
			const words = screen.getByText(title);
			expect(words.className).not.toMatch(/truncate|line-clamp|whitespace-nowrap/);
			return words;
		};
		draw({});
		// A pill-shaped card that grows must not cut its corners into the words.
		expect(draw({ borderRadius: "full" }).closest("a")).toHaveClass("rounded-[42px]");
		const pill = draw({
			variant: "featured",
			thumbnail: "https://example.com/a.png",
			description: "What it is",
		}).parentElement!;
		// In the flow, so it grows down and goes under the picture on paper.
		expect(pill).not.toHaveClass("absolute");
		expect(pill).toHaveClass("print:mt-2", "rounded-md", "ms-3", "border", "px-[15px]");
		// The caption starts under the title's words: 1px border + 15px = px-4.
		expect(document.querySelector(".mt-5")).toHaveClass("mx-3", "px-4");
		expect(document.querySelector('[class*="line-clamp"]')).toBeNull();
	});

	it("takes a policy link before a written one, and nothing unsafe or empty", () => {
		expect(resolvePrivacyNotice("https://ada.test/p", "Text")).toEqual({
			kind: "url",
			url: "https://ada.test/p",
		});
		expect(resolvePrivacyNotice("javascript:alert(1)", "Text")).toEqual({ kind: "text" });
		expect(resolvePrivacyNotice(null, " \n")).toBeNull();
	});

	it("keeps a custom-map address readable without an unsafe anchor", () => {
		render(
			<LocationBlock
				block={{ id: "location", title: "Chicago" }}
				config={{ linkType: "custom", customLinkUrl: "javascript:alert(1)" }}
			/>,
		);
		expect(screen.getByText("Chicago")).toBeTruthy();
		expect(screen.queryByRole("link")).toBeNull();
	});
});
