import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBackToClose } from "../use-back-to-close";
import { requestDiscard, useDiscardRequest, useUnsavedChanges } from "../use-unsaved-changes";

function Sheet({ open, onBack }: { open: boolean; onBack: () => boolean | undefined }) {
	useBackToClose(open, onBack);
	return null;
}

/** jsdom moves through history a moment later, as browsers do. */
const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const back = async () => {
	window.history.back();
	await wait();
};
const marks = () =>
	(window.history.state as { ldLayers?: { depth: number } } | null)?.ldLayers?.depth ?? 0;

beforeEach(() => {
	window.history.pushState({ page: "start" }, "", "/admin/links");
});
afterEach(async () => {
	cleanup();
	await wait();
	vi.unstubAllGlobals();
});

describe("useBackToClose", () => {
	it("adds one entry with the same address and calls onBack once on Back", async () => {
		const onBack = vi.fn();
		const before = window.history.length;
		const { rerender } = render(<Sheet open onBack={onBack} />);
		expect(window.history.length).toBe(before + 1);
		expect(window.location.pathname).toBe("/admin/links");
		// The router's own state stays.
		expect(window.history.state).toMatchObject({ page: "start" });
		await back();
		expect(onBack).toHaveBeenCalledOnce();
		rerender(<Sheet open={false} onBack={onBack} />);
		await wait();
		expect(onBack).toHaveBeenCalledOnce();
		expect(marks()).toBe(0);
	});

	it("removes the entry when it closes another way", async () => {
		const onBack = vi.fn();
		const { rerender } = render(<Sheet open onBack={onBack} />);
		expect(marks()).toBe(1);
		rerender(<Sheet open={false} onBack={onBack} />);
		await wait();
		expect(marks()).toBe(0);
		expect(window.history.state).toMatchObject({ page: "start" });
		expect(onBack).not.toHaveBeenCalled();
	});

	it("puts the entry back when onBack returns false", async () => {
		const onBack = vi.fn(() => false);
		render(<Sheet open onBack={onBack} />);
		await back();
		expect(marks()).toBe(1);
		await back();
		expect(onBack).toHaveBeenCalledTimes(2);
		expect(window.location.pathname).toBe("/admin/links");
	});

	it("closes only the top one of two", async () => {
		const lower = vi.fn();
		const upper = vi.fn();
		const { rerender } = render(<Sheet key="lower" open onBack={lower} />);
		rerender(
			<>
				<Sheet key="lower" open onBack={lower} />
				<Sheet key="upper" open onBack={upper} />
			</>,
		);
		await back();
		expect(upper).toHaveBeenCalledOnce();
		expect(lower).not.toHaveBeenCalled();
		await back();
		expect(lower).toHaveBeenCalledOnce();
	});

	it("does not open a closed sheet again on Forward", async () => {
		const onBack = vi.fn();
		render(<Sheet open onBack={onBack} />);
		await back();
		window.history.forward();
		await wait();
		await wait();
		expect(marks()).toBe(0);
		expect(onBack).toHaveBeenCalledOnce();
	});

	it("asks only the block question while text is unsaved", async () => {
		const confirm = vi.fn(() => false);
		vi.stubGlobal("confirm", confirm);
		function Editor() {
			useUnsavedChanges(true);
			const request = useDiscardRequest();
			useBackToClose(true, () => {
				void requestDiscard("block");
				return false;
			});
			return <output>{request?.kind ?? "none"}</output>;
		}
		render(<Editor />);
		await back();
		expect(screen.getByRole("status").textContent).toBe("block");
		expect(marks()).toBe(1);
		expect(confirm).not.toHaveBeenCalled();
	});
});
