import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ isOut: false }));
vi.mock("@/hooks/use-admin-session", () => ({ useSignedOut: () => session.isOut }));

import { OfflineNotice } from "../offline-notice";

const OFFLINE = "You're offline. Changes can't be saved right now.";
const SIGNED_OUT = "You're signed out. Your changes are still here.";
let isOnline = true;
const text = () => screen.getByRole("status").textContent;
const connect = (value: boolean) =>
	act(() => {
		isOnline = value;
		window.dispatchEvent(new Event(value ? "online" : "offline"));
	});

beforeEach(() => {
	vi.useFakeTimers();
	isOnline = true;
	session.isOut = false;
	vi.spyOn(navigator, "onLine", "get").mockImplementation(() => isOnline);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it("keeps an empty status in the page while all is well", () => {
	render(<OfflineNotice />);
	expect(text()).toBe("");
	expect(screen.getAllByRole("status")).toHaveLength(1);
});

it("says so while offline, then 'Back online' for 3 seconds", () => {
	render(<OfflineNotice />);
	connect(false);
	expect(text()).toBe(OFFLINE);
	connect(true);
	expect(text()).toBe("Back online");
	act(() => vi.advanceTimersByTime(2_900));
	expect(text()).toBe("Back online");
	act(() => vi.advanceTimersByTime(100));
	expect(text()).toBe("");
});

it("offers to sign in beside this tab, then says that worked for 3 seconds", () => {
	session.isOut = true;
	const { rerender } = render(<OfflineNotice />);
	expect(text()).toContain(SIGNED_OUT);
	const link = screen.getByRole("link", { name: /^Sign in/ });
	expect(link.getAttribute("href")).toBe("/admin/login?tab=1");
	expect(link.getAttribute("target")).toBe("_blank");
	session.isOut = false;
	rerender(<OfflineNotice />);
	expect(text()).toBe("You're signed in again");
	act(() => vi.advanceTimersByTime(3_000));
	expect(text()).toBe("");
});

it("shows only the offline line when both are true, then the other one", () => {
	session.isOut = true;
	render(<OfflineNotice />);
	connect(false);
	expect(text()).toBe(OFFLINE);
	connect(true);
	expect(text()).toContain(SIGNED_OUT);
	expect(text()).not.toContain("Back online");
});
