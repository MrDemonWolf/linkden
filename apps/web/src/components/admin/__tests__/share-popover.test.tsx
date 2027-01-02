import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ clipboard: vi.fn(), qr: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://public.example" } }));
vi.mock("qrcode", () => ({ default: { toDataURL: api.qr } }));
vi.mock("sonner", () => ({ toast }));

import { SharePopover } from "../share-popover";

function setShare(share?: () => Promise<void>) {
	if (share) Object.defineProperty(navigator, "share", { configurable: true, value: share });
	else Reflect.deleteProperty(navigator, "share");
}
async function open() {
	render(<SharePopover />);
	fireEvent.click(screen.getByRole("button", { name: "Share your page" }));
	return screen.findByRole("dialog", { name: "Share your page" });
}
const press = (name: string) =>
	act(async () => {
		fireEvent.click(screen.getByRole("button", { name }));
	});

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	api.clipboard.mockResolvedValue(undefined);
	api.qr.mockResolvedValue("data:image/png;base64,AA==");
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText: api.clipboard },
	});
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(navigator, "clipboard");
	setShare();
});

it("holds the address, Copy link, View page, Share… and the QR code, in that order", async () => {
	setShare(async () => {});
	const popup = await open();
	const address = screen.getByRole("textbox", { name: "Page address" }) as HTMLInputElement;
	expect([address.value, address.readOnly]).toEqual(["https://public.example", true]);
	const image = await screen.findByRole("img", { name: "QR code linking to your page" });
	const link = screen.getByRole("link", { name: /^View page ?\(opens in new tab\)$/ });
	expect(link.getAttribute("target")).toBe("_blank");
	const order = [
		address,
		screen.getByRole("button", { name: "Copy link" }),
		link,
		screen.getByRole("button", { name: "Share…" }),
		image,
		screen.getByText("Scan this code with a phone camera to open your page."),
	];
	const all = [...popup.querySelectorAll("*")];
	const places = order.map((element) => all.indexOf(element));
	expect(places).toEqual([...places].sort((a, b) => a - b));
});

it("draws the same icon size as the rest of the header", () => {
	render(<SharePopover />);
	const icon = screen.getByRole("button", { name: "Share your page" }).querySelector("svg");
	expect([...(icon?.classList ?? [])]).toEqual(
		expect.arrayContaining(["size-[20px]", "md:size-4"]),
	);
});

/** A drawing that answers when the test says so. */
function heldDrawing() {
	const held: { answer: (image: string) => void; fail: (error: Error) => void } = {
		answer: () => {},
		fail: () => {},
	};
	api.qr.mockImplementationOnce(
		() =>
			new Promise((resolve, reject) => {
				held.answer = resolve;
				held.fail = reject;
			}),
	);
	return held;
}

it("says so when the QR code can't be made", async () => {
	const drawing = heldDrawing();
	const popup = await open();
	const status = screen.getByRole("status");
	expect(popup.contains(status)).toBe(true);
	expect(status.textContent).toBe("");
	await act(async () => drawing.fail(new Error("no canvas")));
	expect(screen.getByRole("status")).toBe(status);
	expect(status.textContent).toBe("Couldn't make the QR code. Copy the link instead.");
	expect(screen.queryByRole("img")).toBeNull();
	expect(screen.queryByText(/Scan this code/)).toBeNull();
});

it("starts a failed drawing over when Share opens again", async () => {
	const SORRY = "Couldn't make the QR code. Copy the link instead.";
	const skeleton = () => document.querySelector('[data-slot="skeleton"]');
	const first = heldDrawing();
	await open();
	await act(async () => first.fail(new Error("no canvas")));
	expect(screen.getByRole("status").textContent).toBe(SORRY);
	expect(skeleton()).toBeNull();
	const trigger = screen.getByRole("button", { name: "Share your page", hidden: true });
	fireEvent.click(trigger);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

	const second = heldDrawing();
	fireEvent.click(trigger);
	await screen.findByRole("dialog", { name: "Share your page" });
	const status = screen.getByRole("status");
	expect(status.textContent).toBe("");
	expect(skeleton()).toBeTruthy();
	await act(async () => second.fail(new Error("no canvas")));
	expect(screen.getByRole("status")).toBe(status);
	expect(status.textContent).toBe(SORRY);
});

it("ignores a drawing that answers after a close", async () => {
	const first = heldDrawing();
	await open();
	const trigger = screen.getByRole("button", { name: "Share your page", hidden: true });
	fireEvent.click(trigger);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	fireEvent.click(trigger);
	const image = await screen.findByRole("img", { name: "QR code linking to your page" });
	await act(async () => first.fail(new Error("late")));
	expect(image.isConnected).toBe(true);
	expect(screen.getByRole("status").textContent).toBe("");
});

it("has no Share… button where the device has no share sheet", async () => {
	await open();
	expect(screen.queryByRole("button", { name: "Share…" })).toBeNull();
});

it("says what to do when copying or sharing fails, and nothing when sharing is closed", async () => {
	const abort = Object.assign(new Error("closed"), { name: "AbortError" });
	const share = vi.fn().mockRejectedValueOnce(abort).mockRejectedValueOnce(new Error("no"));
	setShare(share);
	api.clipboard.mockRejectedValue(new Error("denied"));
	await open();
	await press("Copy link");
	expect(toast.error).toHaveBeenLastCalledWith(
		"Couldn't copy. Select the address and copy it yourself.",
		expect.anything(),
	);
	await press("Share…");
	expect(toast.error).toHaveBeenCalledTimes(1);
	await press("Share…");
	expect(toast.error).toHaveBeenLastCalledWith(
		"Couldn't open sharing. Copy the link instead.",
		expect.anything(),
	);
});
