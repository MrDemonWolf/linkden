import { cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { ActionButtonLabel, actionButtonProps } from "../action-button";
import { sendButtonClasses } from "../contact-form-layout";
import { LinkBlock } from "../link-block";
import { modePair, palette } from "../page-colors";
import { inkFor, pageColors } from "../page-palette";
import { VCardBlock } from "../vcard-block";
import { pageData } from "./page-fixture";

afterEach(cleanup);
const ink = inkFor(pageColors(pageData().settings));

describe("action button", () => {
	it("keeps an edge on a filled button in forced colours", () => {
		for (const classes of [actionButtonProps({}).className, sendButtonClasses])
			expect(classes.split(" ")).toContain("forced-colors:border");
	});

	it("picks readable text for a custom background without custom text", () => {
		const style = (config: Record<string, unknown>) => actionButtonProps(config, ink).style;
		expect(style({ customBgColor: "#ffffff" }).color).toBe("#000000");
		expect(style({ customBgColor: "#101010" }).color).toBe("#ffffff");
		expect(style({ customBgColor: "#ffffff", customTextColor: "#123456" }).color).toBe("#123456");
		// Too faint on its own background: the readable one again.
		expect(style({ customBgColor: "#ffffff", customTextColor: "#eeeeee" }).color).toBe("#000000");
	});

	it("takes the page's colors without custom ones", () => {
		expect(actionButtonProps({}).style).toMatchObject({
			border: `1px solid ${palette.primaryEdge}`,
			backgroundColor: palette.primary,
			color: palette.onPrimary,
		});
		// Nothing is painted, so its text stands on the page and not on a card.
		expect(actionButtonProps({ isOutlined: true }).style.color).toBe(palette.fg);
	});

	it("applies custom text without a custom background, in the modes where it can be read", () => {
		// Dark blue on the light page; not on the dark one, and not on the dark blue button.
		expect(
			actionButtonProps({ customTextColor: "#123456", isOutlined: true }, ink).style.color,
		).toBe(modePair("#123456", palette.fg));
		expect(actionButtonProps({ customTextColor: "#ffffff" }, ink).style.color).toBe(
			modePair("#ffffff", palette.onPrimary),
		);
		const html = (config: object) =>
			renderToStaticMarkup(
				<LinkBlock
					block={{ id: "l", title: "Site", url: "https://example.com", icon: null }}
					config={{ customTextColor: "#123456", ...config }}
					inkFor={ink}
				/>,
			);
		expect(html({})).toContain(`color:${modePair("#123456", palette.cardFg)}`);
		// An outlined card paints nothing: its own background color doesn't count.
		expect(html({ customBgColor: "#ffffff", isOutlined: true })).toContain(
			`color:${modePair("#123456", palette.fg)}`,
		);
	});

	it("maps every radius the block schema accepts and defaults to the page's button corner", () => {
		const className = (borderRadius?: string) =>
			actionButtonProps({ borderRadius }).className.split(" ");
		for (const radius of ["none", "sm", "md", "lg", "xl", "2xl", "full"])
			expect(className(radius)).toContain(`rounded-${radius}`);
		expect(className()).toContain("rounded-md");
	});

	it("puts the emoji on the chosen side and out of the accessible name", () => {
		const { container, rerender } = render(
			<ActionButtonLabel config={{ buttonEmoji: "📇" }}>Save</ActionButtonLabel>,
		);
		expect(container.textContent).toBe("📇Save");
		rerender(
			<ActionButtonLabel config={{ buttonEmoji: "📇", buttonEmojiPosition: "right" }}>
				Save
			</ActionButtonLabel>,
		);
		expect(container.textContent).toBe("Save📇");
		expect(screen.getByText("📇").getAttribute("aria-hidden")).toBe("true");
	});

	it("renders the vCard block with the shared button", () => {
		render(
			<VCardBlock
				block={{ id: "v", title: "Save my contact" }}
				config={{ customBgColor: "#ffffff" }}
				href="/card"
			/>,
		);
		const link = screen.getByRole("link", { name: "Save my contact" });
		expect(link.style.color).toBe("rgb(0, 0, 0)");
		expect(link.className).toContain("rounded-md");
		expect(link).toHaveAttribute("download", "contact.vcf");
	});
});

describe("link names", () => {
	it("says when a link opens a new tab, and names one without a title by its host", () => {
		const { rerender } = render(
			<LinkBlock
				block={{ id: "l", title: null, url: "https://shop.test/x", icon: null }}
				config={{}}
			/>,
		);
		// The title is a block, so browsers put the space in; jsdom has no styles.
		expect(screen.getByRole("link", { name: /^Visit shop\.test ?\(opens in new tab\)$/ })).toBe(
			document.querySelector("a"),
		);
		rerender(
			<LinkBlock
				block={{ id: "l", title: "Shop", url: "https://shop.test/x", icon: null }}
				config={{ newTab: false }}
			/>,
		);
		expect(screen.getByRole("link", { name: "Shop" })).not.toHaveAttribute("target");
	});

	it("shows its edge in the primary color on hover, or keeps it when highlighted, without a glow", () => {
		// A full address: a path of its own is refused, and the link is then drawn as a plain row.
		const featured = { variant: "featured", thumbnail: "https://a.test/a.png" };
		const plain = [palette.border, palette.primary];
		const highlighted = [palette.primaryEdge, palette.primaryEdge];
		for (const [config, edges] of [
			[{}, plain],
			[{ isHighlighted: true }, highlighted],
			[featured, plain],
			[{ ...featured, isHighlighted: true }, highlighted],
		] as const) {
			cleanup();
			render(
				<LinkBlock
					block={{ id: "l", title: "Shop", url: "https://shop.test/x", icon: null }}
					config={config}
				/>,
			);
			const link = screen.getByRole("link");
			expect(link.outerHTML).not.toContain("ld-glow");
			// An inline border color would beat the hover class.
			expect(link.outerHTML).not.toMatch(/style="[^"]*border-color/);
			expect(link.outerHTML).toContain("border-(--ld-card-edge) ");
			expect(link.outerHTML).toContain("hover:border-(--ld-card-edge-hover)");
			// Only the featured layout has a picture, whose edge follows the pointer on the link.
			expect(link.outerHTML.includes("group-hover:border-(--ld-card-edge-hover)")).toBe(
				"variant" in config,
			);
			expect(
				["--ld-card-edge", "--ld-card-edge-hover"].map((name) => link.style.getPropertyValue(name)),
			).toEqual(edges);
			// The owner's custom CSS reads this name as the main color.
			expect(link.style.getPropertyValue("--ld-primary")).toBe(palette.primary);
		}
	});
});
