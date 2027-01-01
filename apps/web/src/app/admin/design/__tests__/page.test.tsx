import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	pressSave,
	renderDesignPage,
	resetServer,
	server,
	type,
} from "@/components/admin/appearance/design-test-kit";

vi.mock("@/utils/trpc", async () =>
	(await import("@/components/admin/appearance/design-test-kit")).trpcMock(),
);
vi.mock("sonner", () => ({
	toast: { success: vi.fn(() => "id"), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
// The code editor is tested with its own section; here a plain box stands in for it.
vi.mock("@codemirror/view", () => {
	throw new Error("no code editor in this test");
});

import { notify } from "@/lib/notify";
import DesignThemePage from "../page";

// The countdown of the last toast would outlive the page of this file.
afterAll(() => notify.dismiss("id"));

beforeEach(() => {
	resetServer({ theme_preset: "default" });
	vi.clearAllMocks();
});
afterEach(cleanup);

const COLORS = [
	["Main color", "custom_primary"],
	["Background", "custom_background"],
	["Secondary", "custom_secondary"],
	["Accent", "custom_accent"],
] as const;
const color = (label: string) => screen.getByRole<HTMLInputElement>("textbox", { name: label });
const themes = () => screen.getByRole("radiogroup", { name: "Theme" });
const theme = (name: string) => within(themes()).getByRole("radio", { name });
const CLEARED = /^Custom colors cleared so you can see/;

async function open() {
	const view = renderDesignPage(<DesignThemePage />);
	await screen.findByRole("radiogroup", { name: "Theme" });
	return view;
}

/** Custom, over the saved Minimal, so that a save sends only what a test types. */
async function openCustom() {
	resetServer({ theme_preset: "minimal" });
	const view = await open();
	fireEvent.click(theme("Custom"));
	return view;
}

it("has six cards in order", async () => {
	await open();
	expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
		"Themes",
		"Page layout",
		"Color mode",
		"Social icon shape",
		"Check mark",
		"Custom CSS",
	]);
	for (const name of ["Theme", "Page layout", "Color mode for new visitors", "Social icon shape"]) {
		expect(screen.getByRole("radiogroup", { name })).toBeTruthy();
	}
	for (const description of [
		"The look of your page. Each picture shows light and dark. Custom uses colors of your own.",
		"Every theme has light and dark colors. Visitors can switch on your page.",
		"The shape around the icons under your bio.",
	]) {
		expect(screen.getByText(description)).toBeTruthy();
	}
	expect(
		screen.getByRole("radiogroup", {
			name: "Color mode for new visitors",
			description: "System follows each visitor's device.",
		}),
	).toBeTruthy();
});

it("keeps room for the color samples on a theme tile when the text is large", async () => {
	await open();
	const halves = theme("Classic").querySelector("[aria-hidden=true]")?.firstElementChild?.children;
	expect(halves).toHaveLength(2);
	for (const half of halves ?? []) {
		expect(half.classList).toContain("p-[8px]");
		expect(half.firstElementChild?.classList).toContain("p-[6px]");
	}
});

it("keeps a theme's colors in forced colors", async () => {
	await open();
	const picture = theme("Classic").querySelector("[aria-hidden=true]")?.firstElementChild;
	expect(picture?.classList).toContain("forced-color-adjust-none");
});

const describedBy = (field: HTMLElement) =>
	(field.getAttribute("aria-describedby") ?? "")
		.split(" ")
		.map((id) => document.getElementById(id)?.textContent ?? `missing ${id}`);

it("says what each color is for", async () => {
	await openCustom();
	for (const [label, hint] of [
		["Main color", "Buttons, highlighted links and the check mark."],
		["Secondary", "The far end of the short line under your name."],
		["Accent", "The second color in the stripe on links and headings."],
		["Background", "The page behind everything."],
	] as const) {
		expect(describedBy(color(label))).toContain(hint);
	}
});

it("says how easy a primary color is to see on the light and the dark background, and still saves", async () => {
	await openCustom();
	type(color("Main color"), "#FFFFFF");
	expect(describedBy(color("Main color"))).toEqual([
		"Buttons, highlighted links and the check mark.",
		"Hard to see on your light background.",
		"Easy to see on your dark background.",
		"Buttons keep this color and get a thin edge. Text and small marks change so people can still read them. To make the buttons stand out, pick a darker color.",
	]);
	type(color("Main color"), "#777777");
	expect(describedBy(color("Main color"))).toEqual([
		"Buttons, highlighted links and the check mark.",
		"Easy to see on your light and dark backgrounds.",
	]);
	type(color("Main color"), "#FFFFFF");
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([{ name: "settings", sent: { custom_primary: "#FFFFFF" } }]),
	);
});

it("says when a background makes the page change its text", async () => {
	await openCustom();
	const swap = "text is hard to read on this background, so text on it is black instead.";
	type(color("Background"), "#777777");
	expect(screen.getByText(`The theme's ${swap}`)).toBeTruthy();
	type(color("Background"), "");
	expect(screen.queryByText(/is hard to read on this background/)).toBeNull();
	type(color("Background"), "#FFFFFF");
	expect(screen.getByText(`In dark mode, the theme's ${swap}`)).toBeTruthy();
	expect(color("Background").getAttribute("aria-invalid")).toBeNull();
	pressSave();
	await waitFor(() => expect(server.calls).toHaveLength(1));
});

it("says when a background hides the theme's buttons", async () => {
	await openCustom();
	const hidden =
		"mode, the theme's buttons are hard to see on this background, so they get a thin edge. Pick a main color to make them stand out.";
	type(color("Background"), "#0A1533");
	expect(screen.getByText(`In light ${hidden}`)).toBeTruthy();
	type(color("Background"), "#FFFFFF");
	expect(screen.getByText(`In dark ${hidden}`)).toBeTruthy();
	type(color("Main color"), "#777777");
	expect(screen.queryByText(/buttons are hard to see/)).toBeNull();
});

it("shows an error with a retry when the settings don't load", async () => {
	server.failNext.load = new Error("offline");
	renderDesignPage(<DesignThemePage />);
	expect(await screen.findByText("Couldn't load your theme")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(await screen.findByRole("radiogroup", { name: "Theme" })).toBeTruthy();
});

it.each(COLORS)("refuses a word for %s and sends nothing", async (label) => {
	await openCustom();
	type(color(label), "teal");
	expect(color(label).getAttribute("aria-invalid")).toBe("true");
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color(label)));
	expect(color(label).value).toBe("teal");
	expect(
		screen.getByText("Enter a color code, like #0FACED, or pick a color with the square."),
	).toBeTruthy();
	expect(screen.getByRole("button", { name: "1 field needs fixing" })).toBeTruthy();
	expect(server.calls).toEqual([]);
});

it.each(COLORS)(
	"saves #abc for %s as six digits, also without leaving the field",
	async (label, key) => {
		await openCustom();
		type(color(label), "#abc", { leave: false });
		pressSave();
		await waitFor(() =>
			expect(server.calls).toEqual([{ name: "settings", sent: { [key]: "#AABBCC" } }]),
		);
		expect(color(label).value).toBe("#AABBCC");
	},
);

it("focuses the first wrong field in page order", async () => {
	await openCustom();
	type(color("Accent"), "x");
	type(color("Background"), "y");
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color("Background")));
	expect(screen.getByRole("button", { name: "2 fields need fixing" })).toBeTruthy();
});

it("shows a failed save on the bar, without a toast", async () => {
	await open();
	fireEvent.click(theme("Ocean Blue"));
	server.failNext.settings = new TypeError("Failed to fetch");
	pressSave();
	expect(
		await screen.findByText("Couldn't save. Check your connection. Your changes are still here.", {
			selector: "span.min-w-0",
		}),
	).toBeTruthy();
	expect(toast.error).not.toHaveBeenCalled();
	pressSave();
	await waitFor(() => expect(server.settings.theme_preset).toBe("ocean-blue"));
});

it("undoes a preset pick back to the first theme and its colors, and keeps other edits", async () => {
	resetServer({ theme_preset: "default", custom_primary: "#FF0000", custom_accent: "#00FF00" });
	const { preview } = await open();
	expect(screen.queryByText(CLEARED)).toBeNull();

	// Colors of one's own: Custom is checked, and a line names the theme under them.
	expect(theme("Custom").getAttribute("aria-checked")).toBe("true");
	expect(theme("Classic").getAttribute("aria-checked")).toBe("false");
	expect(
		screen.getByText("Used in light and dark mode. Blank colors come from Classic."),
	).toBeTruthy();

	theme("Custom").focus();
	fireEvent.click(theme("Ocean Blue"));
	expect(
		screen.getByText("Custom colors cleared so you can see Ocean Blue as designed."),
	).toBeTruthy();
	expect(screen.queryByRole("textbox", { name: "Main color" })).toBeNull();
	expect(preview.current?.overrides?.settings).toMatchObject({
		themePreset: "ocean-blue",
		customPrimary: "",
	});

	// The line sticks above the save bar, and isn't taken for the bar by index.css.
	const line = screen.getByText(CLEARED).parentElement;
	expect(line?.classList.contains("sticky")).toBe(true);
	expect(line?.className).not.toContain("bottom-[calc(56px");
	const card = line?.closest('[data-slot="card"]');
	expect(card?.classList.contains("overflow-clip")).toBe(true);
	expect(card?.classList.contains("overflow-hidden")).toBe(false);
	expect(document.activeElement?.getAttribute("role")).toBe("radio");

	// Another pick changes only the name; the snapshot stays.
	fireEvent.click(theme("Sunset"));
	expect(screen.getByText("Custom colors cleared so you can see Sunset as designed.")).toBeTruthy();
	fireEvent.click(screen.getByRole("switch", { name: "Show a check mark by your name" }));

	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(screen.queryByText(CLEARED)).toBeNull();
	expect([color("Main color").value, color("Accent").value]).toEqual(["#FF0000", "#00FF00"]);
	expect(theme("Custom").getAttribute("aria-checked")).toBe("true");
	expect(document.activeElement).toBe(theme("Custom"));
	const mark = screen.getByRole("switch", { name: "Show a check mark by your name" });
	expect(mark.getAttribute("aria-checked")).toBe("true");
});

it("says nothing about cleared colors when there were none", async () => {
	await open();
	fireEvent.click(theme("Ocean Blue"));
	expect(screen.queryByText(CLEARED)).toBeNull();
});

it("drops the Undo line on a typed color, on Save and on Discard", async () => {
	resetServer({ theme_preset: "default", custom_primary: "#FF0000" });
	await open();
	const pick = () => {
		fireEvent.click(theme("Ocean Blue"));
		expect(screen.getByText(CLEARED)).toBeTruthy();
	};
	pick();
	fireEvent.click(theme("Custom"));
	expect(screen.getByText("Your custom colors are cleared.")).toBeTruthy();
	type(color("Accent"), "#123456");
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();

	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	pick();
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	// The page is on Custom again, where a line left over would have other words.
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
	expect(color("Main color").value).toBe("#FF0000");

	pick();
	pressSave();
	await waitFor(() => {
		expect(server.settings.custom_primary).toBe("");
		expect(screen.queryByText(CLEARED)).toBeNull();
	});
});

it("keeps the Undo line when the save fails", async () => {
	await openCustom();
	type(color("Main color"), "#123456");
	fireEvent.click(theme("Ocean Blue"));
	server.failNext.settings = new Error("down");
	pressSave();
	await screen.findByRole("button", { name: "Try again" });
	expect(screen.getByText(CLEARED)).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(color("Main color").value).toBe("#123456");
});

it("moves between themes with the arrow keys", async () => {
	await open();
	act(() => theme("Classic").focus());
	fireEvent.keyDown(theme("Classic"), { key: "ArrowRight" });
	await waitFor(() => expect(theme("Classic").getAttribute("aria-checked")).toBe("false"));
	const checked = within(themes()).getByRole("radio", { checked: true });
	expect(document.activeElement).toBe(checked);
});

it("opens the CSS group on every failed save, also after it was closed", async () => {
	resetServer({ custom_css: "a".repeat(20_001) });
	await open();
	const group = () => screen.getByRole("button", { name: "Edit custom CSS" });
	expect(group().getAttribute("aria-expanded")).toBe("true");
	const box = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Custom CSS" });
	type(box, "b".repeat(20_001));
	for (let attempt = 0; attempt < 2; attempt++) {
		fireEvent.click(group());
		expect(group().getAttribute("aria-expanded")).toBe("false");
		pressSave();
		await waitFor(() => expect(document.activeElement).toBe(box));
		expect(group().getAttribute("aria-expanded")).toBe("true");
	}
	expect(screen.getByText("Shorten this to 20,000 characters or fewer.")).toBeTruthy();
	expect(server.calls).toEqual([]);
});

it("shows unsaved edits in the preview", async () => {
	const { preview } = await open();
	fireEvent.click(screen.getByRole("radio", { name: "Stacked" }));
	fireEvent.click(screen.getByRole("radio", { name: "Rounded square" }));
	fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
	fireEvent.click(theme("Custom"));
	type(color("Main color"), "#abc", { leave: false });
	fireEvent.click(screen.getByRole("button", { name: "Edit custom CSS" }));
	const css = await screen.findByRole("textbox", { name: "Custom CSS" });
	type(css, ".ld-page{}", { leave: false });
	expect(preview.current?.overrides).toMatchObject({
		settings: {
			customCss: ".ld-page{}",
			pageLayout: "stacked",
			socialIconShape: "rounded-square",
			customPrimary: "#AABBCC",
		},
	});
	await waitFor(() => expect(preview.current?.mode).toBe("dark"));
});

it("offers Custom as the last tile, and shows the color fields only while it is checked", async () => {
	const { preview } = await open();
	const tiles = within(themes()).getAllByRole("radio");
	expect(tiles).toHaveLength(9);
	expect(tiles.at(-1)).toBe(theme("Custom"));
	expect(screen.queryByRole("textbox", { name: "Main color" })).toBeNull();

	fireEvent.click(theme("Custom"));
	expect(theme("Custom").getAttribute("aria-checked")).toBe("true");
	expect(
		screen.getByText("Used in light and dark mode. Blank colors come from Minimal."),
	).toBeTruthy();
	// Nothing was cleared, and no theme color is copied into a field.
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
	for (const [label] of COLORS) expect(color(label).value).toBe("");
	expect(preview.current?.overrides?.settings).toMatchObject({
		themePreset: "minimal",
		customPrimary: "",
	});

	fireEvent.click(theme("Forest"));
	expect(theme("Forest").getAttribute("aria-checked")).toBe("true");
	expect(screen.queryByRole("textbox", { name: "Main color" })).toBeNull();
});

it("refuses to save Custom without a color, then saves it with one", async () => {
	await open();
	fireEvent.click(theme("Custom"));
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color("Main color")));
	expect(describedBy(color("Main color"))).toContain("Pick at least one color, or choose a theme.");
	expect(color("Main color").getAttribute("aria-invalid")).toBe("true");
	expect(server.calls).toEqual([]);

	type(color("Main color"), "#F9A8D4");
	expect(screen.queryByText("Pick at least one color, or choose a theme.")).toBeNull();
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([
			{ name: "settings", sent: { theme_preset: "minimal", custom_primary: "#F9A8D4" } },
		]),
	);
	expect(theme("Custom").getAttribute("aria-checked")).toBe("true");
});

it("shows no error on Custom again after a theme was picked in between", async () => {
	await open();
	fireEvent.click(theme("Custom"));
	pressSave();
	await waitFor(() => expect(color("Main color").getAttribute("aria-invalid")).toBe("true"));
	fireEvent.click(theme("Forest"));
	fireEvent.click(theme("Custom"));
	expect(color("Main color").getAttribute("aria-invalid")).toBeNull();
	// The next save is refused again.
	pressSave();
	await waitFor(() => expect(color("Main color").getAttribute("aria-invalid")).toBe("true"));
	expect(server.calls).toEqual([]);
});

it("brings a wrong color back with its error on Undo, also after Custom was picked again", async () => {
	await openCustom();
	const undo = () => fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	const expectError = () => {
		expect(color("Main color").value).toBe("zz");
		expect(color("Main color").getAttribute("aria-invalid")).toBe("true");
	};
	type(color("Main color"), "zz");
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color("Main color")));
	fireEvent.click(theme("Forest"));
	undo();
	expectError();

	fireEvent.click(theme("Forest"));
	fireEvent.click(theme("Custom"));
	expect(color("Main color").getAttribute("aria-invalid")).toBeNull();
	undo();
	expectError();
	expect(server.calls).toEqual([]);
});

it("says which color is wrong when Undo brings it back, the first of two", async () => {
	await openCustom();
	type(color("Secondary"), "zz");
	type(color("Accent"), "zz");
	fireEvent.click(theme("Forest"));
	const said = /^Secondary: Enter a color code/;
	await waitFor(() => expect(screen.queryByText(said)).toBeNull());
	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(await screen.findByText(said)).toBeTruthy();
});

it("says the first wrong color on Undo also after Custom without a color was refused", async () => {
	await openCustom();
	type(color("Main color"), "zz");
	type(color("Accent"), "zz");
	fireEvent.click(theme("Forest"));
	fireEvent.click(theme("Custom"));
	pressSave();
	await waitFor(() => expect(color("Main color").getAttribute("aria-invalid")).toBe("true"));
	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(await screen.findByText(/^Main color: Enter a color code/)).toBeTruthy();
	expect(color("Accent").getAttribute("aria-invalid")).toBe("true");
	expect(server.calls).toEqual([]);
});

it("leaves a good color alone on Undo, so typing in it shows no error before the field is left", async () => {
	resetServer({ custom_primary: "#123456" });
	await open();
	fireEvent.click(theme("Forest"));
	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(color("Main color").value).toBe("#123456");
	type(color("Main color"), "#12345", { leave: false });
	expect(color("Main color").getAttribute("aria-invalid")).toBeNull();
	fireEvent.blur(color("Main color"));
	expect(color("Main color").getAttribute("aria-invalid")).toBe("true");
});

it("starts every color neutral on Custom, so the first typed character shows no error", async () => {
	await openCustom();
	type(color("Secondary"), "zz");
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color("Secondary")));
	expect(color("Secondary").getAttribute("aria-invalid")).toBe("true");
	fireEvent.click(theme("Forest"));
	fireEvent.click(theme("Custom"));
	type(color("Secondary"), "1", { leave: false });
	expect(color("Secondary").getAttribute("aria-invalid")).toBeNull();
});

it("also refuses when the saved colors are emptied by hand", async () => {
	resetServer({ theme_preset: "ocean-blue", custom_accent: "#00FF00" });
	await open();
	type(color("Accent"), "");
	expect(theme("Custom").getAttribute("aria-checked")).toBe("true");
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color("Main color")));
	expect(server.calls).toEqual([]);
});

it("names a theme that is no longer offered, and can go back to it after a pick", async () => {
	resetServer({ theme_preset: "hacker-terminal" });
	const { preview } = await open();
	const note =
		"Your page uses Hacker Terminal, a theme that is no longer offered. It stays as it is until you pick another.";
	expect(screen.getByRole("radiogroup", { name: "Theme", description: note })).toBeTruthy();
	expect(within(themes()).queryByRole("radio", { checked: true })).toBeNull();

	fireEvent.click(theme("Forest"));
	expect(screen.queryByText(note)).toBeNull();
	expect(
		screen.getByText("Hacker Terminal is no longer offered. Undo brings it back."),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(screen.getByText(note)).toBeTruthy();
	expect(preview.current?.overrides?.settings).toMatchObject({ themePreset: "hacker-terminal" });
	expect(document.activeElement).toBe(theme("Classic"));

	// Any other save leaves the old theme alone.
	fireEvent.click(screen.getByRole("radio", { name: "Stacked" }));
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([{ name: "settings", sent: { page_layout: "stacked" } }]),
	);
});

it("can go back to an old theme after a color is typed, one pick at a time", async () => {
	resetServer({ theme_preset: "hellfire" });
	const { preview } = await open();
	const line = "Hellfire is no longer offered. Undo brings it back.";
	const undo = () => fireEvent.click(screen.getByRole("button", { name: "Undo" }));

	fireEvent.click(theme("Custom"));
	type(color("Main color"), "#123456");
	expect(screen.getByText(line)).toBeTruthy();
	// The line sticks over the fields, so the next one scrolls clear of it.
	expect(color("Accent").closest('[class*="--toast-room:7rem"]')).toBeTruthy();

	// The typed color is not lost to the older step.
	fireEvent.click(theme("Forest"));
	expect(screen.getByText(CLEARED)).toBeTruthy();
	undo();
	expect(color("Main color").value).toBe("#123456");

	expect(screen.getByText(line)).toBeTruthy();
	undo();
	expect(screen.getByText(/^Your page uses Hellfire,/)).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
	expect(preview.current?.overrides?.settings).toMatchObject({
		themePreset: "hellfire",
		customPrimary: "",
	});
	expect(server.calls).toEqual([]);
});

it("goes back to a plain old theme when its last color is reset", async () => {
	resetServer({ theme_preset: "hellfire", custom_primary: "#FF0000" });
	const scroll = vi.fn();
	Element.prototype.scrollIntoView = scroll;
	try {
		const { client } = await open();
		fireEvent.click(screen.getByRole("button", { name: "Reset Main color to the theme color" }));
		pressSave();
		await waitFor(() =>
			expect(server.calls).toEqual([{ name: "settings", sent: { custom_primary: "" } }]),
		);
		// The focus is in a field that the load after the save takes away.
		act(() => color("Main color").focus());
		await act(() => client.invalidateQueries());
		expect(await screen.findByText(/^Your page uses Hellfire,/)).toBeTruthy();
		expect(theme("Custom").getAttribute("aria-checked")).toBe("false");
		await waitFor(() => expect(document.activeElement).toBe(theme("Classic")));
		// Safari on a phone does not bring a tile into view when it gets the focus.
		expect(scroll.mock.contexts).toEqual([theme("Classic")]);
	} finally {
		Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	}
});

it("leaves the focus alone when the color fields go and it was not in them", async () => {
	resetServer({ theme_preset: "forest", custom_primary: "#FF0000" });
	await open();
	expect(document.activeElement).toBe(document.body);
	// A click made by the test gives no focus, as a press in Safari gives none.
	fireEvent.click(theme("Forest"));
	await waitFor(() => expect(screen.queryByLabelText("Main color")).toBeNull());
	await act(async () => {});
	expect(document.activeElement).toBe(document.body);
});

it("scrolls to Main color after a press on Custom only when something lies on it", async () => {
	const scroll = vi.fn();
	Element.prototype.scrollIntoView = scroll;
	document.elementFromPoint = () => color("Main color");
	try {
		await open();
		fireEvent.click(theme("Custom"));
		expect(color("Main color")).toBeTruthy();
		expect(scroll).not.toHaveBeenCalled();
		fireEvent.click(theme("Classic"));
		// The save bar lies on the upper edge and the lower one sticks out under it.
		document.elementFromPoint = (_x, y) => (y > 0 ? document.body : color("Main color"));
		theme("Custom").focus();
		fireEvent.click(theme("Custom"));
		expect(scroll.mock.contexts).toEqual([color("Main color")]);
		expect(scroll).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" });
		expect(document.activeElement?.getAttribute("role")).toBe("radio");

		// Only the lower edge lies under the bar: the field's box is at 0 here, so that one is below 0.
		fireEvent.click(theme("Classic"));
		document.elementFromPoint = (_x, y) => (y > 0 ? color("Main color") : document.body);
		vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
		fireEvent.click(theme("Custom"));
		expect(scroll).toHaveBeenCalledTimes(2);
		expect(scroll).toHaveBeenLastCalledWith({ block: "nearest", behavior: "auto" });
	} finally {
		vi.unstubAllGlobals();
		Reflect.deleteProperty(Element.prototype, "scrollIntoView");
		Reflect.deleteProperty(document, "elementFromPoint");
	}
});

it("names an old theme under custom colors", async () => {
	resetServer({ theme_preset: "hellfire", custom_primary: "#123456" });
	await open();
	expect(theme("Custom").getAttribute("aria-checked")).toBe("true");
	expect(
		screen.getByText(/Blank colors come from Hellfire, a theme that is no longer offered\.$/),
	).toBeTruthy();
	expect(screen.queryByText(/^Your page uses/)).toBeNull();
});
