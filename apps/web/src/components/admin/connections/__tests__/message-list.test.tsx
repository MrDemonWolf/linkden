import { act, cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MessageList } from "../message-list";
import * as received from "../received";

vi.mock("@/components/admin/analytics/admin-time-zone", () => ({
	useAdminTimeZone: () => "UTC",
	formatInTimeZone: () => "11/5/2026",
}));

const START = Date.parse("2026-11-05T12:00:00.000Z");
const rows = Array.from({ length: 60 }, (_, i) => ({
	id: `m${i}`,
	name: `Sender ${i}`,
	message: "Hello",
	isRead: true,
	createdAt: new Date(START - i * 60_000).toISOString(),
})) as unknown as ComponentProps<typeof MessageList>["rows"];

/** New functions each time, as the page gives them. */
const list = (props: Partial<ComponentProps<typeof MessageList>> = {}) => (
	<MessageList
		rows={rows}
		openId={null}
		onOpen={() => {}}
		onGoToMessage={() => {}}
		onGoToActions={() => {}}
		isSelecting={false}
		isChecked={() => false}
		onCheck={() => {}}
		onFocusedRowGone={() => {}}
		showNew={false}
		isLoadingNew={false}
		onShowNew={() => {}}
		onShowNewGone={() => {}}
		hasPages={false}
		hasOlder={false}
		isLoadingOlder={false}
		olderFailed={false}
		total={60}
		onLoadOlder={() => {}}
		onLastPage={() => {}}
		{...props}
	/>
);

beforeEach(() => {
	vi.useFakeTimers({ now: START });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("says how long messages are kept, also in a short list", () => {
	render(list({ rows: rows.slice(0, 2), hasPages: false }));
	expect(screen.getByText(/^Messages are deleted after 365 days\./)).toBeTruthy();
	expect(screen.getByRole("link", { name: "download a backup in Settings" })).toHaveAttribute(
		"href",
		"/admin/settings/data",
	);
	expect(screen.queryByRole("status")).toBeNull();
});

it("draws again only the rows that changed, and all of them each minute", () => {
	// Each row asks for its label once when it is drawn.
	const label = vi.spyOn(received, "receivedLabel");
	const { rerender } = render(list({ isSelecting: true }));
	expect(label).toHaveBeenCalledTimes(60);
	label.mockClear();
	rerender(list({ isSelecting: true }));
	expect(label).not.toHaveBeenCalled();
	rerender(list({ isSelecting: true, isChecked: (id) => id === "m3" }));
	expect(label).toHaveBeenCalledTimes(1);
	label.mockClear();
	act(() => void vi.advanceTimersByTime(60_000));
	expect(label).toHaveBeenCalledTimes(60);
	expect(document.querySelector("li time")?.textContent).toBe("1 min ago");
});
