import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LegalTextDialog } from "../legal-text-dialog";
import { palette } from "../page-colors";
import { PrivacyButton } from "../privacy-button";
import { allowSlowImports } from "./page-fixture";

allowSlowImports();
afterEach(cleanup);

it("opens the text the page holds, with its line breaks, in the page's own box", async () => {
	const text = "Line one.\n\nLine two: <b>plain</b>";
	render(
		<>
			<PrivacyButton>Privacy Policy</PrivacyButton>
			<div id="ld-privacy-text">{text}</div>
			<div id="ld-portal" />
		</>,
	);
	const button = screen.getByRole("button", { name: "Privacy Policy" });
	button.focus();
	fireEvent.click(button);
	const dialog = await screen.findByRole("dialog", { name: "Privacy Policy" });
	expect(document.getElementById("ld-portal")).toContainElement(dialog);
	expect(dialog.style.backgroundColor).toBe(palette.card);
	expect(dialog).toHaveClass("rounded-2xl");
	expect(dialog.querySelector(".whitespace-pre-wrap")?.textContent).toBe(text);
	// The hidden copy must not be read out as the dialog's description.
	for (const el of document.querySelectorAll("*"))
		for (const { name, value } of el.attributes)
			if (name.startsWith("aria-")) expect(value).not.toContain("ld-privacy-text");
	fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	await waitFor(() => expect(button).toHaveFocus());
});

it("opens nothing in the editor's preview", () => {
	render(<PrivacyButton isPreview>Privacy Policy</PrivacyButton>);
	fireEvent.click(screen.getByRole("button", { name: "Privacy Policy" }));
	expect(screen.getByRole("button")).not.toHaveAttribute("aria-busy");
	expect(screen.queryByRole("status")).toBeNull();
});

it("the sign-in page's dialog stays under body, in the editor's colors", () => {
	// Here before the dialog, so that one looking for it while it renders would find it.
	render(<div id="ld-portal" />);
	render(<LegalTextDialog open onOpenChange={() => {}} title="Terms" text="Words" />);
	const dialog = screen.getByRole("dialog", { name: "Terms" });
	expect(dialog.closest("#ld-portal")).toBeNull();
	expect(dialog.style.backgroundColor).toBe("");
});

it("only the text scrolls, so the title and Close stay", () => {
	render(<LegalTextDialog open onOpenChange={() => {}} title="Terms" text="Words" />);
	const box = screen.getByRole("region", { name: "Terms" });
	expect(box.textContent).toBe("Words");
	expect(box.tabIndex).toBe(0);
	expect(box).toHaveClass("overflow-y-auto");
	expect(box).not.toContainElement(screen.getByRole("heading", { name: "Terms" }));
	expect(box).not.toContainElement(screen.getByRole("button", { name: "Close" }));
	expect(screen.getByRole("dialog")).toHaveClass("flex", "flex-col");
	expect(screen.getByRole("dialog")).not.toHaveClass("rounded-2xl");
});
