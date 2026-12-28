import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PublicPagePreview } from "../public-page-preview";
import { allowSlowImports, block, everyBlock, pageData } from "./page-fixture";

allowSlowImports();
afterEach(() => {
	cleanup();
	localStorage.clear();
});

describe("PublicPagePreview", () => {
	it("follows no link: a picture, a link block, a map", () => {
		render(
			<PublicPagePreview
				mode="light"
				data={pageData({}, [
					block("image", {
						title: "Gallery",
						url: "https://example.com/gallery",
						config: { src: "https://pictures.test/wolf.png" },
					}),
					block("link", { title: "Site", url: "https://example.com/" }),
					block("location", { title: "Chicago", config: { linkType: "google" } }),
				])}
			/>,
		);
		const links = screen.getAllByRole("link");
		expect(links).toHaveLength(3);
		for (const link of links) {
			const click = createEvent.click(link);
			fireEvent(link, click);
			expect(click.defaultPrevented).toBe(true);
		}
		// A picture the owner saved from another site still loads.
		expect(screen.getByRole("img", { name: "Gallery" })).toHaveAttribute(
			"src",
			"https://pictures.test/wolf.png",
		);
	});

	it.each(["turnstile", "recaptcha", "hcaptcha", "without a key"] as const)(
		"shows a form's fields and starts nothing (%s)",
		async (service) => {
			localStorage.setItem(
				"linkden-consent",
				JSON.stringify({ functional: true, v: 3, ts: Date.now() }),
			);
			const { container } = render(
				<PublicPagePreview
					mode="dark"
					data={pageData(
						{
							captchaProvider: service === "without a key" ? "turnstile" : service,
							captchaSiteKey: service === "without a key" ? null : "key",
						},
						everyBlock(),
					)}
				/>,
			);
			expect(await screen.findByLabelText("First name")).toBeTruthy();
			await act(async () => {});
			expect(document.querySelector("script, iframe")).toBeNull();
			expect(screen.queryByRole("group", { name: "Spam check" })).toBeNull();
			expect(screen.queryByRole("alert")).toBeNull();
			expect(screen.queryByRole("button", { name: "Cookie settings" })).toBeNull();
			expect(container.querySelector("#ld-portal, #ld-privacy-text, #main-content")).toBeNull();
		},
	);

	it("marks a picture that failed, as the page's inline script does", () => {
		render(
			<PublicPagePreview
				mode="light"
				data={pageData({}, [], { image: "https://example.com/ada.png" })}
			/>,
		);
		const photo = document.querySelector("img")!;
		fireEvent.error(photo);
		expect(photo).toHaveAttribute("data-ld-failed");
	});

	it("draws icons it has no drawing for, and says what a link still needs", async () => {
		const { container } = render(
			<PublicPagePreview
				mode="light"
				data={pageData({}, [
					block("link", { title: "Site", url: "https://example.com/", icon: "brand:github" }),
					block("link", { id: "soon", title: "Soon", url: " " }),
				])}
			/>,
		);
		expect(screen.getByText("Add an address to show this link")).toBeTruthy();
		await expect
			.poll(() => container.querySelector(".ld-link-block .h-11 svg"), { timeout: 15_000 })
			.not.toBeNull();
	});
});
