import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { OgPreviewCard } from "../og-preview-card";

afterEach(cleanup);

const PROPS = {
	title: "Ada's links",
	description: "Notes on engines",
	imageUrl: "/og?template=minimal",
	siteUrl: "https://links.example.com/x",
};

it("shows the host, title and description once in the search result and once when shared", () => {
	render(<OgPreviewCard {...PROPS} />);
	expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
		"In search results",
		"When shared",
	]);
	for (const text of ["links.example.com", "Ada's links", "Notes on engines"]) {
		expect(screen.getAllByText(text)).toHaveLength(2);
	}
	const images = screen.getAllByRole("img");
	expect(images.map((image) => image.getAttribute("alt"))).toEqual(["Share image for Ada's links"]);
	expect(images[0]?.getAttribute("width")).toBe("1200");
	expect(images[0]?.getAttribute("height")).toBe("630");
});

it("says so when the picture doesn't load, and tries the next one", () => {
	const { rerender } = render(<OgPreviewCard {...PROPS} />);
	fireEvent.error(screen.getByRole("img"));
	expect(screen.queryByRole("img")).toBeNull();
	expect(screen.getByText("The share image didn't load.")).toBeTruthy();
	rerender(<OgPreviewCard {...PROPS} imageUrl="/og?template=bold" />);
	expect(screen.getByRole("img").getAttribute("src")).toBe("/og?template=bold");

	// Coming back to the one that failed asks for it again, and so does the button.
	rerender(<OgPreviewCard {...PROPS} />);
	fireEvent.error(screen.getByRole("img"));
	fireEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(screen.getByRole("img").getAttribute("src")).toBe(PROPS.imageUrl);
	expect(document.activeElement).toBe(screen.getByRole("img").parentElement);
});
