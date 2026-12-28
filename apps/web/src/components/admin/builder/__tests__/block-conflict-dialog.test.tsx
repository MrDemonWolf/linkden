import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockConflictDialog } from "../block-conflict-dialog";

afterEach(cleanup);

function open(fields?: string[]) {
	const answers = { onKeepEditing: vi.fn(), onUseOther: vi.fn(), onSaveMine: vi.fn() };
	render(<BlockConflictDialog open fields={fields} {...answers} />);
	return answers;
}
const description = () => {
	const id = screen.getByRole("alertdialog").getAttribute("aria-describedby") ?? "";
	return [...(document.getElementById(id)?.children ?? [])].map((line) => line.textContent);
};

describe("BlockConflictDialog", () => {
	it("asks what to keep, with Keep editing first and focused", async () => {
		const answers = open(["Title", "Links"]);
		expect(
			screen.getByRole("alertdialog", { name: "This block changed somewhere else" }),
		).toBeTruthy();
		expect(description()).toEqual([
			"It was saved in another tab or on another device after you opened it. Your changes are still here.",
			"Changed in both places: Title, Links.",
			'"Use the other version" drops your changes. You can undo that until your next edit or save.',
			'"Save my version" replaces only what you changed here.',
		]);
		const names = screen.getAllByRole("button").map((button) => button.textContent);
		expect(names).toEqual(["Keep editing", "Use the other version", "Save my version"]);
		const keep = screen.getByRole("button", { name: "Keep editing" });
		await waitFor(() => expect(document.activeElement).toBe(keep));
		fireEvent.keyDown(keep, { key: "Escape" });
		expect(answers.onKeepEditing).toHaveBeenCalledOnce();
	});

	it("passes on the two other answers", () => {
		const answers = open();
		expect(description()).toHaveLength(3);
		fireEvent.click(screen.getByRole("button", { name: "Use the other version" }));
		expect(answers.onUseOther).toHaveBeenCalledOnce();
		fireEvent.click(screen.getByRole("button", { name: "Save my version" }));
		expect(answers.onSaveMine).toHaveBeenCalledOnce();
		expect(answers.onKeepEditing).not.toHaveBeenCalled();
	});
});
