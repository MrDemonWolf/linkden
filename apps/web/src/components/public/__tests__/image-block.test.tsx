import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ImageBlock } from "../image-block";

const block = { id: "image-1", title: "Wolf logo", url: null };
const src = "https://example.com/logo.svg";

function picture(config: Record<string, unknown>) {
	return <ImageBlock block={block} config={{ src, ...config }} />;
}

afterEach(cleanup);

describe("ImageBlock", () => {
	it.each(["16:9", "1:1", "4:5"])(
		"fits the whole image inside a responsive %s frame by default",
		(aspect) => {
			render(picture({ aspect }));
			const image = screen.getByRole("img", { name: "Wolf logo" });
			expect(getComputedStyle(image).objectFit).toBe("contain");
			expect(image.parentElement?.style.aspectRatio).toBe(aspect.replace(":", " / "));
		},
	);

	it("keeps Original at its natural aspect and defaults invalid fit values to contain", () => {
		const { rerender } = render(picture({ aspect: "auto", fit: "fill" }));
		expect(screen.getByRole("img").parentElement?.style.aspectRatio).toBe("");
		expect(getComputedStyle(screen.getByRole("img")).objectFit).toBe("contain");
		rerender(picture({ aspect: "constructor" }));
		expect(screen.getByRole("img").parentElement?.style.aspectRatio).toBe("");
	});

	it("reserves an Original image's box from its recorded size", () => {
		const { rerender } = render(picture({ width: 1200, height: 800 }));
		const size = () =>
			["width", "height"].map((name) => screen.getByRole("img").getAttribute(name));
		expect(size()).toEqual(["1200", "800"]);
		rerender(picture({ width: 1200 }));
		expect(size()).toEqual([null, null]);
		rerender(picture({ width: "1200", height: -1 }));
		expect(size()).toEqual([null, null]);
	});

	it("reserves a common ratio that a failed picture gives up, but keeps the owner's ratio", () => {
		const { rerender } = render(picture({}));
		const image = () => screen.getByRole<HTMLImageElement>("img");
		expect(image().style.aspectRatio).toBe("auto 4 / 3");
		// The page's inline script marks a failure; a picture that is out of view
		// takes no room, but keeps its name for screen readers.
		expect(image()).toHaveAttribute("data-ld-img");
		expect(image()).toHaveClass("peer", "data-ld-failed:sr-only");
		rerender(picture({ aspect: "1:1" }));
		expect(image().style.aspectRatio).toBe("");
		expect(image().parentElement?.style.aspectRatio).toBe("1 / 1");
	});

	it("supports an explicit crop without losing alt text, captions or outbound links", () => {
		render(
			<ImageBlock
				block={{ ...block, url: "https://example.com/work" }}
				config={{ src, alt: "Blue wolf", caption: "My artwork", aspect: "16:9", fit: "cover" }}
			/>,
		);
		const image = screen.getByRole("img", { name: "Blue wolf" });
		expect(getComputedStyle(image).objectFit).toBe("cover");
		// The same corner as a featured picture and an embed.
		expect(image.parentElement).toHaveClass("rounded-2xl");
		expect(screen.getByRole("link")).toHaveClass("rounded-2xl");
		expect(screen.getByText("My artwork").tagName).toBe("FIGCAPTION");
		expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.com/work");
	});

	it("skips missing or unsafe image sources", () => {
		const { rerender } = render(picture({ src: "" }));
		expect(screen.queryByRole("img")).toBeNull();
		rerender(picture({ src: "javascript:alert(1)" }));
		expect(screen.queryByRole("img")).toBeNull();
	});
});

describe("ImageBlock uploaded and legacy sources", () => {
	it("renders an origin-relative uploaded image path", () => {
		render(picture({ src: "/api/images/block_image/abc-123.webp" }));
		expect(screen.getByRole("img").getAttribute("src")).toBe(
			"/api/images/block_image/abc-123.webp",
		);
	});

	it("reduces a legacy absolute upload URL to its path and drops non-image paths", () => {
		const { rerender } = render(
			picture({ src: "https://linkden-api.me.workers.dev/api/images/block_image/abc.png" }),
		);
		expect(screen.getByRole("img").getAttribute("src")).toBe("/api/images/block_image/abc.png");
		rerender(picture({ src: "/etc/passwd" }));
		expect(screen.queryByRole("img")).toBeNull();
	});
});

describe("ImageBlock names (WCAG 1.1.1, 2.4.4)", () => {
	// The picture's frame is a block, so browsers put the space in; jsdom has no styles.
	const outside = (name: string) => new RegExp(`^${name} ?\\(opens in new tab\\)$`);
	const linked = (config: Record<string, unknown>) => (
		<ImageBlock
			block={{ id: "b1", title: null, url: "https://shop.test/x" }}
			config={{ src: "/api/images/block_image/a.png", ...config }}
		/>
	);

	it("says that a picture has no description; spaces count as none", () => {
		render(<ImageBlock block={{ ...block, title: " " }} config={{ src, alt: "  " }} />);
		expect(screen.getByRole("img", { name: "Picture with no description" })).toBeTruthy();
	});

	it("names an image-only link from its alt text", () => {
		render(linked({ alt: "My shop" }));
		expect(screen.getByRole("link", { name: outside("My shop") })).toBeTruthy();
	});

	it("falls back to the caption, then the destination host, without alt text", () => {
		const { rerender } = render(linked({ caption: "New drop" }));
		expect(screen.getByRole("link", { name: outside("New drop") })).toBeTruthy();
		rerender(linked({}));
		expect(screen.getByRole("link", { name: outside("Open shop.test") })).toBeTruthy();
	});

	it("a failed picture has words in its place", () => {
		const { container, rerender } = render(linked({}));
		const says = (text: string) => {
			const words = container.querySelector("img")!.nextElementSibling;
			expect(words).toHaveAttribute("aria-hidden", "true");
			expect(words).toHaveClass("hidden", "peer-data-ld-failed:block");
			expect(words?.textContent).toBe(text);
		};
		says("Open shop.test");
		rerender(linked({ caption: "New drop" }));
		says("New drop");
		rerender(linked({ alt: "My shop" }));
		says("My shop");
		rerender(<ImageBlock block={{ ...block, title: null }} config={{ src }} />);
		says("Picture with no description");
	});
});
