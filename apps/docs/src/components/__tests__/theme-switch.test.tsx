import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RootProvider } from "fumadocs-ui/provider/base";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ThemeSwitch } from "../theme-switch";

const choice = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
const dark = () => document.documentElement.classList.contains("dark");
const show = () =>
	render(
		<RootProvider search={{ enabled: false }}>
			<ThemeSwitch />
		</RootProvider>,
	);

beforeEach(() => {
	vi.stubGlobal("matchMedia", () => ({ matches: false, addListener() {}, removeListener() {} }));
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("marks no choice in the exported page, and the stored one in the browser", () => {
	expect(renderToString(<ThemeSwitch />)).not.toContain("checked");
	localStorage.setItem("theme", "dark");
	show();
	expect(choice("Dark").checked).toBe(true);
});

it("changes the page, remembers the choice and follows another tab", () => {
	show();
	expect(choice("Match device").checked).toBe(true);
	fireEvent.click(choice("Dark"));
	expect(dark()).toBe(true);
	expect(choice("Dark").checked).toBe(true);
	expect(localStorage.getItem("theme")).toBe("dark");
	act(() => {
		localStorage.setItem("theme", "light");
		window.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: "light" }));
	});
	expect(dark()).toBe(false);
	expect(choice("Light").checked).toBe(true);
});

it("keeps a choice it could not store until another tab changes the theme", () => {
	const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new Error("full");
	});
	show();
	fireEvent.click(choice("Dark"));
	write.mockRestore();
	const elsewhere = (key: string, newValue: string) =>
		act(() => {
			localStorage.setItem(key, newValue);
			window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
		});
	elsewhere("other", "1");
	expect([dark(), choice("Dark").checked]).toEqual([true, true]);
	elsewhere("theme", "light");
	expect([dark(), choice("Light").checked]).toEqual([false, true]);
});

it("shows the choice in every switch when the browser refuses storage", () => {
	const refuse = () => {
		throw new Error("refused");
	};
	vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
	// The header and the menu each show one.
	render(
		<RootProvider search={{ enabled: false }}>
			<ThemeSwitch />
			<ThemeSwitch />
		</RootProvider>,
	);
	const choices = (name: string) => screen.getAllByRole<HTMLInputElement>("radio", { name });
	for (const [name, isDark] of [
		["Dark", true],
		["Match device", false],
	] as const) {
		fireEvent.click(choices(name)[0]!);
		expect(dark()).toBe(isDark);
		expect(choices(name).map(({ checked }) => checked)).toEqual([true, true]);
	}
});
