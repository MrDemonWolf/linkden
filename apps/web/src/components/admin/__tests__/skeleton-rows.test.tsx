import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LoadingRegion, SettingsSkeleton, SkeletonRows } from "../skeleton-rows";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const busy = () => document.querySelector('[aria-busy="true"]') as HTMLElement;
const bones = () => document.querySelectorAll('[data-slot="skeleton"]').length;

it("has one status, outside the busy part, and waits 150ms before it speaks or shows", () => {
	render(
		<LoadingRegion label="Loading blocks…">
			<SkeletonRows rows={5} variant="panel" />
			<SettingsSkeleton cards={1} />
		</LoadingRegion>,
	);
	const statuses = document.querySelectorAll('[role="status"]');
	expect(statuses).toHaveLength(1);
	expect(busy().contains(statuses[0] ?? null)).toBe(false);
	expect(busy().getAttribute("aria-hidden")).toBe("true");
	expect(statuses[0]?.textContent).toBe("");
	expect(busy().className).toContain("invisible");
	act(() => vi.advanceTimersByTime(150));
	expect(statuses[0]?.textContent).toBe("Loading blocks…");
	expect(busy().className).not.toContain("invisible");
});

it("keeps the placeholders of a settings card inside a narrow card", () => {
	render(<SettingsSkeleton cards={1} />);
	expect(document.querySelector(".w-36, .w-28")).toBeNull();
	expect(document.querySelectorAll(".w-full.max-w-36")).toHaveLength(1);
	expect(document.querySelectorAll(".w-full.max-w-28")).toHaveLength(2);
});

it("brings a status of its own when used alone", () => {
	render(<SkeletonRows rows={4} />);
	act(() => vi.advanceTimersByTime(150));
	expect(screen.getByRole("status").textContent).toBe("Loading…");
	expect(bones()).toBe(4);
	expect(document.querySelectorAll(".h-14")).toHaveLength(4);
});
