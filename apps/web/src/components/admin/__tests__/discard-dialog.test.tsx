import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { type DiscardKind, requestDiscard, useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { DiscardDialogHost } from "../discard-dialog";

function Page() {
	useUnsavedChanges(true);
	return (
		<>
			<DiscardDialogHost />
			<a href="/admin/design">Design</a>
		</>
	);
}

const dialog = () => screen.queryByRole("alertdialog");
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) =>
	act(async () => {
		fireEvent.click(button(name));
	});
function ask(kind?: DiscardKind) {
	let answer: Promise<boolean> | undefined;
	act(() => {
		answer = requestDiscard(kind);
	});
	return answer;
}
const swallow = vi.fn((e: Event) => e.preventDefault());

beforeEach(() => {
	swallow.mockClear();
	document.addEventListener("click", swallow);
	vi.stubGlobal("confirm", vi.fn());
});
afterEach(() => {
	cleanup();
	document.removeEventListener("click", swallow);
	expect(window.confirm).not.toHaveBeenCalled();
	vi.unstubAllGlobals();
});

describe("DiscardDialogHost", () => {
	it.each([
		["page", "Leave without saving?", "Your changes on this page will be lost.", "Leave page"],
		[
			"block",
			"Close this block without saving?",
			"Your changes to it will be lost.",
			"Discard changes",
		],
	] as const)("asks about the %s", async (kind, title, body, leave) => {
		render(<Page />);
		const answer = ask(kind);
		expect(screen.getByRole("heading", { name: title })).toBeTruthy();
		expect(screen.getByText(body)).toBeTruthy();
		expect(screen.getAllByRole("button").map((item) => item.textContent)).toEqual([
			"Keep editing",
			leave,
		]);
		await waitFor(() => expect(document.activeElement).toBe(button("Keep editing")));
		await press(leave);
		await expect(answer).resolves.toBe(true);
		await waitFor(() => expect(dialog()).toBeNull());
	});

	it("keeps editing on Escape and on the first button, and gives focus back", async () => {
		render(<Page />);
		const link = screen.getByText("Design");
		link.focus();
		const first = ask();
		await waitFor(() => expect(document.activeElement).toBe(button("Keep editing")));
		fireEvent.keyDown(button("Keep editing"), { key: "Escape" });
		await expect(first).resolves.toBe(false);
		await waitFor(() => expect(document.activeElement).toBe(link));

		const second = ask();
		await press("Keep editing");
		await expect(second).resolves.toBe(false);
	});

	it("follows a held link once", async () => {
		render(<Page />);
		const link = screen.getByText("Design");
		fireEvent.click(link);
		expect(swallow).not.toHaveBeenCalled();
		expect(dialog()).toBeTruthy();
		await press("Leave page");
		await waitFor(() =>
			expect(swallow.mock.calls.filter(([event]) => event.target === link)).toHaveLength(1),
		);
		expect(push).not.toHaveBeenCalled();
	});
});
