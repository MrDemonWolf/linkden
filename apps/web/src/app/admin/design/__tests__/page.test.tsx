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
	["Primary", "custom_primary"],
	["Secondary", "custom_secondary"],
	["Accent", "custom_accent"],
	["Background", "custom_background"],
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

it("has six cards in order", async () => {
	await open();
	expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
		"Themes",
		"Page layout",
		"Colors",
		"Social icon shape",
		"Check mark",
		"Custom CSS",
	]);
	for (const name of ["Theme", "Page layout", "Color mode for new visitors", "Social icon shape"]) {
		expect(screen.getByRole("radiogroup", { name })).toBeTruthy();
	}
	for (const description of [
		"The look of your page. Each picture shows light and dark. New pages start with Classic.",
		"Light or dark for new visitors, and colors of your own.",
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
	await open();
	for (const [label, hint] of [
		["Primary", "Buttons, highlighted links and the check mark."],
		["Secondary", "The far end of the short line under your name."],
		["Accent", "The second color in the stripe on links and headings."],
		["Background", "The page behind everything."],
	] as const) {
		expect(describedBy(color(label))).toContain(hint);
	}
});

it("says how easy a primary color is to see on the light and the dark background, and still saves", async () => {
	await open();
	type(color("Primary"), "#FFFFFF");
	expect(describedBy(color("Primary"))).toEqual([
		"Buttons, highlighted links and the check mark.",
		"Hard to see on your light background.",
		"Easy to see on your dark background.",
	]);
	type(color("Primary"), "#777777");
	expect(describedBy(color("Primary"))).toContain(
		"Easy to see on your light and dark backgrounds.",
	);
	type(color("Primary"), "#FFFFFF");
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([{ name: "settings", sent: { custom_primary: "#FFFFFF" } }]),
	);
});

it("says when a background makes the page change its text", async () => {
	await open();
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
	await open();
	const hidden =
		"mode, the theme's buttons are hard to see on this background. Pick a Primary color to fix that.";
	type(color("Background"), "#0A1533");
	expect(screen.getByText(`In light ${hidden}`)).toBeTruthy();
	type(color("Background"), "#FFFFFF");
	expect(screen.getByText(`In dark ${hidden}`)).toBeTruthy();
	type(color("Primary"), "#777777");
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
	await open();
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
		await open();
		type(color(label), "#abc", { leave: false });
		pressSave();
		await waitFor(() =>
			expect(server.calls).toEqual([{ name: "settings", sent: { [key]: "#AABBCC" } }]),
		);
		expect(color(label).value).toBe("#AABBCC");
	},
);

it("focuses the first wrong field in page order", async () => {
	await open();
	type(color("Background"), "x");
	type(color("Secondary"), "y");
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(color("Secondary")));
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

	theme("Classic").focus();
	fireEvent.click(theme("Ocean Blue"));
	expect(
		screen.getByText("Custom colors cleared so you can see Ocean Blue as designed."),
	).toBeTruthy();
	expect(color("Primary").value).toBe("");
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
	expect([color("Primary").value, color("Accent").value]).toEqual(["#FF0000", "#00FF00"]);
	expect(theme("Classic").getAttribute("aria-checked")).toBe("true");
	expect(document.activeElement).toBe(theme("Classic"));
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
	type(color("Accent"), "#123456");
	expect(screen.queryByText(CLEARED)).toBeNull();

	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	pick();
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(screen.queryByText(CLEARED)).toBeNull();
	expect(color("Primary").value).toBe("#FF0000");

	pick();
	pressSave();
	await waitFor(() => {
		expect(server.settings.custom_primary).toBe("");
		expect(screen.queryByText(CLEARED)).toBeNull();
	});
});

it("keeps the Undo line when the save fails", async () => {
	await open();
	type(color("Primary"), "#123456");
	fireEvent.click(theme("Ocean Blue"));
	server.failNext.settings = new Error("down");
	pressSave();
	await screen.findByRole("button", { name: "Try again" });
	expect(screen.getByText(CLEARED)).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Undo" }));
	expect(color("Primary").value).toBe("#123456");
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
	type(color("Primary"), "#abc", { leave: false });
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
