import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PassZone } from "@/components/admin/wallet-pass-preview";
import { PassFieldEditor } from "../pass-field-editor";
import type { PassRow } from "../wallet-form";

afterEach(cleanup);

const row = (key: string, label: string): PassRow => ({ id: `0:${key}`, key, label, value: "" });
const PHONE = row("phone", "Phone");
const EMAIL = row("email", "Email");
const SITE = row("site", "Site");

const changed = vi.fn();
function Editor({ zone = "back", start }: { zone?: PassZone; start: PassRow[] }) {
	const [rows, setRows] = useState(start);
	return (
		<PassFieldEditor
			zone={zone}
			rows={rows}
			onChange={(next) => {
				changed(next.map((field) => field.key));
				setRows(next);
			}}
		/>
	);
}

const menuButton = (label: string) =>
	screen.getByRole("button", { name: `More actions for ${label}` });
const choose = async (label: string, action: string) => {
	const button = menuButton(label);
	button.focus();
	fireEvent.click(button);
	fireEvent.click(await screen.findByRole("menuitem", { name: action }));
};

it("keeps a row mounted when fields are reordered, so keyboard focus survives", () => {
	const { rerender } = render(
		<PassFieldEditor zone="back" rows={[PHONE, EMAIL]} onChange={vi.fn()} />,
	);
	const handle = screen.getByRole("button", { name: "Reorder Phone" });
	handle.focus();
	rerender(<PassFieldEditor zone="back" rows={[EMAIL, PHONE]} onChange={vi.fn()} />);
	expect(document.activeElement).toBe(handle);
	expect(screen.getByRole("button", { name: "Reorder Phone" })).toBe(handle);
});

it("renders every row when stored fields repeat a key", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const blank = { key: "field", label: "", value: "" };
	const rows = [
		{ ...blank, id: "0:field" },
		{ ...blank, id: "1:field" },
	];
	render(<PassFieldEditor zone="back" rows={rows} onChange={vi.fn()} />);
	expect(screen.getAllByRole("button", { name: /^Reorder Back of pass field \d$/ })).toHaveLength(
		2,
	);
	expect(error).not.toHaveBeenCalled();
	error.mockRestore();
});

it("names a field without a label by its group and number", () => {
	render(<Editor zone="primary" start={[row("name", "  ")]} />);
	expect(screen.getByRole("button", { name: "Reorder Main field 1" })).toBeTruthy();
	expect(menuButton("Main field 1")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Add Main field" })).toHaveAttribute(
		"aria-disabled",
		"true",
	);
});

it("keeps the handle and the menu level with the input", () => {
	render(<Editor start={[PHONE]} />);
	for (const button of [
		screen.getByRole("button", { name: "Reorder Phone" }),
		menuButton("Phone"),
	]) {
		expect(button).toHaveClass("mt-7");
		expect(button).not.toHaveClass("mt-6.5");
	}
});

it("the handle has the width of a block row's handle", () => {
	render(<Editor start={[PHONE]} />);
	expect(screen.getByRole("button", { name: "Reorder Phone" })).toHaveClass(
		"w-7",
		"pointer-coarse:w-11",
		"h-(--control-height)",
	);
});

describe("the More actions menu", () => {
	it.each([
		["Move up", "Email", ["email", "phone", "site"], 1],
		["Move down", "Email", ["phone", "site", "email"], 3],
		["Move to top", "Site", ["site", "phone", "email"], 1],
		["Move to bottom", "Phone", ["email", "site", "phone"], 3],
	])("%s moves a field, keeps focus and says the place", async (action, label, order, place) => {
		render(<Editor start={[PHONE, EMAIL, SITE]} />);
		await choose(label, action);
		expect(changed).toHaveBeenLastCalledWith(order);
		expect(
			screen
				.getByText(`${label} moved to position ${place} of 3.`)
				.closest('[role="status"].sr-only'),
		).toBeTruthy();
		await waitFor(() => expect(document.activeElement).toBe(menuButton(label)));
	});

	it("puts the same words in again when two fields without a label are deleted", async () => {
		const blank = (id: string) => ({ id, key: id, label: "", value: "" });
		render(<Editor start={[blank("a"), blank("b"), blank("c")]} />);
		const words = () => screen.getByText("Back of pass field 1 deleted.");
		await choose("Back of pass field 1", "Delete");
		const first = words();
		await choose("Back of pass field 1", "Delete");
		expect(words()).not.toBe(first);
	});

	it("turns off the moves that lead nowhere", async () => {
		render(<Editor start={[PHONE, EMAIL]} />);
		fireEvent.click(menuButton("Phone"));
		const off = async (name: string) =>
			(await screen.findByRole("menuitem", { name })).getAttribute("aria-disabled");
		expect(await off("Move up")).toBe("true");
		expect(await off("Move to top")).toBe("true");
		expect(await off("Move down")).not.toBe("true");
	});

	it("moves focus to the next row after Delete, then the previous one, then Add", async () => {
		render(<Editor start={[PHONE, EMAIL, SITE]} />);
		await choose("Email", "Delete");
		await waitFor(() => expect(document.activeElement).toBe(menuButton("Site")));
		await choose("Site", "Delete");
		await waitFor(() => expect(document.activeElement).toBe(menuButton("Phone")));
		await choose("Phone", "Delete");
		const add = screen.getByRole("button", { name: "Add Back of pass field" });
		await waitFor(() => expect(document.activeElement).toBe(add));
		expect(screen.getByText("No fields yet. Use Add to make one.")).toBeTruthy();
	});
});

it("puts focus in the label of a new field", async () => {
	render(<Editor start={[PHONE]} />);
	fireEvent.click(screen.getByRole("button", { name: "Add Back of pass field" }));
	const labels = screen.getAllByRole("textbox", { name: "Label" });
	expect(labels).toHaveLength(2);
	await waitFor(() => expect(document.activeElement).toBe(labels[1]));
	expect(labels[1]).toHaveValue("");
});
