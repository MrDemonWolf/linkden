import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ThemeColor } from "../theme-color";

/** The two colors a page sends, as Next writes them. */
function send(light: string, dark: string) {
	for (const [scheme, color] of [
		["light", light],
		["dark", dark],
	] as const) {
		const meta = document.createElement("meta");
		meta.name = "theme-color";
		meta.setAttribute("media", `(prefers-color-scheme: ${scheme})`);
		meta.content = color;
		document.head.append(meta);
	}
}
const colors = () =>
	[...document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(
		(meta) => meta.content,
	);

beforeEach(() => send("#EFF7FF", "#0D1017"));
afterEach(() => {
	cleanup();
	document.head.replaceChildren();
	document.documentElement.className = "";
});

it("sends the color of the site's theme, whatever the device is set to", async () => {
	document.documentElement.className = "dark";
	render(<ThemeColor />);
	expect(colors()).toEqual(["#0D1017", "#0D1017"]);
	document.documentElement.className = "light";
	await waitFor(() => expect(colors()).toEqual(["#EFF7FF", "#EFF7FF"]));
	document.documentElement.className = "dark";
	await waitFor(() => expect(colors()).toEqual(["#0D1017", "#0D1017"]));
});

it("takes the colors of the next page, in the theme that is on", async () => {
	document.documentElement.className = "light";
	render(<ThemeColor />);
	expect(colors()).toEqual(["#EFF7FF", "#EFF7FF"]);
	// A move to the landing page: React writes its light color into the light one.
	document.head.querySelector<HTMLMetaElement>('meta[media*="light"]')!.content = "#0A1633";
	await waitFor(() => expect(colors()).toEqual(["#0A1633", "#0A1633"]));
	document.documentElement.className = "dark";
	await waitFor(() => expect(colors()).toEqual(["#0D1017", "#0D1017"]));
	// Back on a docs page, where the elements are new.
	document.head.replaceChildren();
	send("#EFF7FF", "#0D1017");
	await waitFor(() => expect(colors()).toEqual(["#0D1017", "#0D1017"]));
	document.documentElement.className = "light";
	await waitFor(() => expect(colors()).toEqual(["#EFF7FF", "#EFF7FF"]));
});

it("leaves the page's colors alone when the page sends none for a device", () => {
	document.head.replaceChildren();
	const meta = document.createElement("meta");
	meta.name = "theme-color";
	meta.content = "#0A1633";
	document.head.append(meta);
	render(<ThemeColor />);
	expect(colors()).toEqual(["#0A1633"]);
	// Nor a page with a color for a light device only, in the dark theme.
	cleanup();
	meta.setAttribute("media", "(prefers-color-scheme: light)");
	document.documentElement.className = "dark";
	render(<ThemeColor />);
	expect(colors()).toEqual(["#0A1633"]);
});
