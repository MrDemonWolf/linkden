import { EditorView } from "@codemirror/view";
import { cleanup, createEvent, fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { CustomCssSection } from "./custom-css-section";

// The real code editor and the real save bar: custom-css-section.test.tsx has stand-ins.
const saved = vi.fn();
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

function Page() {
	const [css, setCss] = useState("");
	return (
		<>
			<CustomCssSection customCss={css} onCustomCssChange={setCss} open onOpenChange={() => {}} />
			<StickySaveBar
				isDirty={css !== ""}
				isSaving={false}
				onSave={() => saved(css)}
				onDiscard={() => {}}
			/>
		</>
	);
}

async function openEditor() {
	render(<Page />);
	return waitFor(
		() => {
			const box = document.querySelector<HTMLElement>(".cm-content");
			if (!box) throw new Error("The code editor is still loading");
			return box;
		},
		{ timeout: 5000 },
	);
}

it("Cmd+S right after typing saves the new text", async () => {
	const box = await openEditor();
	EditorView.findFromDOM(box)?.dispatch({ changes: { from: 0, insert: "a{}" } });
	// Sent by hand: `fireEvent` would draw the page first, which is what is tested.
	box.dispatchEvent(
		new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }),
	);
	expect(saved.mock.calls).toEqual([["a{}"]]);
});

it("leaves Escape and then Tab to the browser", async () => {
	const box = await openEditor();
	box.focus();
	fireEvent.keyDown(box, { key: "Escape", keyCode: 27 });
	const tab = createEvent.keyDown(box, { key: "Tab", keyCode: 9 });
	fireEvent(box, tab);
	expect(tab.defaultPrevented).toBe(false);
});

// Two installed copies of @codemirror/view leave every extension of the other packages out, without an error.
it("colors the CSS", async () => {
	const box = await openEditor();
	EditorView.findFromDOM(box)?.dispatch({ changes: { from: 0, insert: "a { color: red; }" } });
	await waitFor(() => expect(box.querySelectorAll(".cm-line span").length).toBeGreaterThan(0));
});
