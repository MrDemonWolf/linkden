import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OwnerAvatar } from "../avatar";

/** Base UI loads the photo through `new Image()` before it renders one. */
class FakeImage {
	static made: FakeImage[] = [];
	/** What a photo already in the browser's cache looks like. */
	static cached = false;
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	src = "";
	complete = FakeImage.cached;
	naturalWidth = FakeImage.cached ? 1 : 0;
	constructor() {
		FakeImage.made.push(this);
	}
	addEventListener(type: "load" | "error", listener: () => void) {
		if (type === "load") this.onload = listener;
		else this.onerror = listener;
	}
	removeEventListener() {}
}
const addresses = () => FakeImage.made.map((image) => image.src).filter(Boolean);
const finish = (result: "onload" | "onerror") =>
	act(() => {
		FakeImage.made.at(-1)?.[result]?.();
	});

const PHOTO = "/api/images/photo.webp";
const NAME = { name: "Ada Lovelace" };

beforeEach(() => {
	FakeImage.made = [];
	FakeImage.cached = false;
	vi.stubGlobal("Image", FakeImage);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("shows letters at once with no photo and creates no image", () => {
	const { container } = render(<OwnerAvatar src="" {...NAME} />);
	expect(container.textContent).toBe("AL");
	expect(addresses()).toEqual([]);
	expect(container.querySelector("img")).toBeNull();
});

it("uses the second name, then the person icon", () => {
	const { container, rerender } = render(
		<OwnerAvatar src={null} name="🐺" fallbackName="ada@example.com" />,
	);
	expect(container.textContent).toBe("A");
	rerender(<OwnerAvatar src={null} name="🐺" fallbackName="" />);
	expect(container.textContent).toBe("");
	expect(container.querySelector("svg")).not.toBeNull();
});

it("shows no letters while the photo is not known", () => {
	const { container } = render(<OwnerAvatar src={undefined} {...NAME} />);
	expect(container.textContent).toBe("");
	expect(container.querySelector("svg, img")).toBeNull();
});

it("shows only the photo once it loads", () => {
	FakeImage.cached = true;
	const { container } = render(<OwnerAvatar src={PHOTO} {...NAME} />);
	const images = container.querySelectorAll("img");
	expect(images).toHaveLength(1);
	expect(images[0]?.getAttribute("alt")).toBe("");
	expect(images[0]?.getAttribute("src")).toBe(PHOTO);
	expect(container.textContent).toBe("");
});

it("shows letters at once when the photo fails", () => {
	vi.useFakeTimers();
	const { container } = render(<OwnerAvatar src={PHOTO} {...NAME} />);
	act(() => {
		vi.advanceTimersByTime(50);
	});
	expect(container.textContent).toBe("");
	finish("onerror");
	act(() => {
		vi.advanceTimersByTime(0);
	});
	expect(container.textContent).toBe("AL");
});

it("waits 400ms for a slow photo", () => {
	vi.useFakeTimers();
	const { container } = render(<OwnerAvatar src={PHOTO} {...NAME} />);
	act(() => {
		vi.advanceTimersByTime(399);
	});
	expect(container.textContent).toBe("");
	act(() => {
		vi.advanceTimersByTime(1);
	});
	expect(container.textContent).toBe("AL");
});

it("keeps the letters while a newly saved photo loads", () => {
	const { container, rerender } = render(<OwnerAvatar src="" {...NAME} />);
	rerender(<OwnerAvatar src={PHOTO} {...NAME} />);
	expect(container.textContent).toBe("AL");
	finish("onload");
	expect(container.querySelectorAll("img")).toHaveLength(1);
	expect(container.textContent).toBe("");
});

it("shows letters at once while another photo takes its place", () => {
	vi.useFakeTimers();
	const { container, rerender } = render(<OwnerAvatar src={PHOTO} {...NAME} />);
	finish("onload");
	act(() => {
		vi.advanceTimersByTime(1000);
	});
	expect(container.querySelector("img")?.getAttribute("src")).toBe(PHOTO);
	expect(container.textContent).toBe("");

	const next = "/api/images/next.webp";
	rerender(<OwnerAvatar src={next} {...NAME} />);
	expect(container.textContent).toBe("AL");
	expect(container.querySelector("img")).toBeNull();

	finish("onload");
	const images = container.querySelectorAll("img");
	expect(images).toHaveLength(1);
	expect(images[0]?.getAttribute("src")).toBe(next);
	expect(container.textContent).toBe("");
});

it("shows letters again when the photo is removed", () => {
	FakeImage.cached = true;
	const { container, rerender } = render(<OwnerAvatar src={PHOTO} {...NAME} />);
	expect(container.textContent).toBe("");
	rerender(<OwnerAvatar src="" {...NAME} />);
	expect(container.textContent).toBe("AL");
	expect(container.querySelector("img")).toBeNull();
});

it("is hidden from assistive technology", () => {
	render(
		<button type="button">
			<OwnerAvatar src="" {...NAME} />
			Ada Lovelace
		</button>,
	);
	const button = screen.getByRole("button", { name: "Ada Lovelace" });
	expect(button.querySelector('[data-slot="avatar"]')?.getAttribute("aria-hidden")).toBe("true");
});
