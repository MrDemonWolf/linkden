import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SearchBoundary } from "../search-unavailable";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

function Lost(): never {
	throw new Error("ChunkLoadError");
}

it("explains a search that could not be downloaded, instead of losing the page", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
		this.dispatchEvent(new Event("close"));
	};
	const onOpenChange = vi.fn();
	render(
		<SearchBoundary open onOpenChange={onOpenChange}>
			<Lost />
		</SearchBoundary>,
	);
	expect(
		screen.getByRole("dialog", {
			name: "Couldn't load search. Check your connection, then reload this page.",
		}),
	).toBeTruthy();
	expect(screen.getByRole("button", { name: "Reload page" })).toBeTruthy();
	// Space, from a reader who is still typing, must not reload the page.
	expect(document.activeElement).toBe(screen.getByRole("dialog"));
	// It must not scroll the page behind the box either. A button keeps its Space.
	expect(fireEvent.keyDown(screen.getByRole("dialog"), { key: " " })).toBe(false);
	expect(fireEvent.keyDown(screen.getByRole("button", { name: "Close" }), { key: " " })).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("stays open in development, where React runs the opening effect twice", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	// Browsers send the close event a moment later, as this does.
	HTMLDialogElement.prototype.close = function () {
		if (!this.open) return;
		this.open = false;
		setTimeout(() => this.dispatchEvent(new Event("close")));
	};
	const onOpenChange = vi.fn();
	const rest = () => act(() => new Promise((done) => setTimeout(done, 10)));
	render(
		<StrictMode>
			<SearchBoundary open onOpenChange={onOpenChange}>
				<Lost />
			</SearchBoundary>
		</StrictMode>,
	);
	await rest();
	expect(onOpenChange).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	await rest();
	expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
});
