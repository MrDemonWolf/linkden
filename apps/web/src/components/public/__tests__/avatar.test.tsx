import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { Avatar } from "../avatar";
import { PublicPage } from "../public-page";
import { pageData, runtime } from "./page-fixture";

afterEach(cleanup);

describe("Avatar without a photo", () => {
	it.each([
		["Ada King Lovelace", "AL"],
		["🐺", "🐺"],
		["👩‍💻", "👩‍💻"],
		["東京 Ada Lovelace", "東L"],
	])("draws the first and last initial of %s", (name, letters) => {
		render(<Avatar src={null} name={name} />);
		expect(screen.getByRole("img", { name }).textContent).toBe(letters);
	});
});

describe("a picture address from an older row", () => {
	const draw = (...args: Parameters<typeof pageData>) => {
		const page = <PublicPage data={pageData(...args)} initialColorMode="light" runtime={runtime} />;
		return new DOMParser().parseFromString(renderToString(page), "text/html");
	};

	it("reaches the page in its parsed form, or not at all", () => {
		const photo = (image: string) => draw({}, [], { name: "Ada Lovelace", image });
		expect(photo("https:/cdn.test/pic.png").querySelector("img")?.getAttribute("src")).toBe(
			"https://cdn.test/pic.png",
		);
		const unusable = photo("javascript:alert(1)");
		expect(unusable.querySelector("img")).toBeNull();
		expect(unusable.querySelector(".ld-avatar [role=img]")?.textContent).toBe("AL");
	});

	it("draws no cover from an unusable banner address", () => {
		const cover = (bannerCustomUrl: string) =>
			draw({ bannerEnabled: true, bannerMode: "custom", bannerCustomUrl }).querySelector(
				".ld-hero-cover",
			);
		expect(cover("not a url")).toBeNull();
		expect(cover("https:/cdn.test/b.png")?.querySelector("img")?.getAttribute("src")).toBe(
			"https://cdn.test/b.png",
		);
	});
});

describe("Avatar with a photo", () => {
	it("keeps the disc behind it, for CSS to show once the page marks the photo as failed", () => {
		render(<Avatar src="https://example.com/ada.png" name="Ada Lovelace" />);
		const [photo, disc] = screen.getAllByRole("img", { name: "Ada Lovelace" });
		expect(photo).toHaveAttribute("data-ld-img");
		expect(photo).toHaveClass("peer", "data-ld-failed:hidden");
		expect(disc).toHaveClass("hidden", "peer-data-ld-failed:flex");
		expect(disc?.textContent).toBe("AL");
	});
});
