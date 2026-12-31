import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { Toaster } from "@/components/ui/sonner";

/** Selectors in src/index.css that depend on another file's markup. */
const css = readFileSync(resolve(__dirname, "../../../index.css"), "utf8");

it("the public page's root paints a color and no picture", () => {
	const [, rest = ""] = css.split("\n.ld-page {");
	const root = rest.slice(0, rest.indexOf("\n}"));
	expect(root).toContain("background-color: var(--ld-background);");
	expect(root).not.toContain("background-image");
});

describe("index.css hooks", () => {
	it("the toaster's save-bar offset still matches the StickySaveBar", () => {
		const selectors = [...css.matchAll(/body\.admin-scope:has\((.+)\) \[data-sonner-toaster\]/g)]
			.map((m) => m[1] as string)
			.filter((s) => s.includes("calc(56px"));
		// Below md, and above the on-screen keyboard. From md up the offset comes from
		// --save-bar-reach.
		expect(selectors).toHaveLength(2);
		expect(css).toContain("var(--save-bar-reach, 16px)");
		// The save bar grows with its error, so its measured height is used.
		// At the end of a page the bar rests higher than where it is pinned, so its reach counts too.
		expect(css).toMatch(
			/bottom: max\(\s*calc\(3\.5rem \+ env\(safe-area-inset-bottom\) \+ 8px \+ var\(--save-bar-height, 64px\) \+ 8px\),\s*calc\(var\(--save-bar-reach, 16px\) \+ 8px\)\s*\);/,
		);
		expect(css).toContain(
			"bottom: calc(var(--keyboard-inset, 0px) + 8px + var(--save-bar-height, 64px) + 8px);",
		);
		const bar = (isDirty: boolean) => (
			<StickySaveBar isDirty={isDirty} isSaving={false} onSave={vi.fn()} onDiscard={vi.fn()} />
		);
		const { container, rerender } = render(bar(true));
		for (const s of selectors) expect(container.querySelector(s)).not.toBeNull();
		rerender(bar(false));
		for (const s of selectors) expect(container.querySelector(s)).toBeNull();
	});

	it("on a phone a toast sits above the footer of an open sheet", () => {
		const phone = css.slice(css.indexOf("@media (width < 48rem) {"));
		expect(phone.slice(0, phone.indexOf("\n}"))).toContain(
			'html:not([data-keyboard-tight]) body.admin-scope:has([data-slot="bottom-sheet"] [data-save-surface]) [data-sonner-toaster][data-y-position="bottom"] {\n    bottom: calc(var(--save-bar-reach, 16px) + 8px);',
		);
	});

	it("a toast waits under an open dialog, menu or select list", () => {
		const [, open] =
			css.match(
				/\nbody\.admin-scope:has\(([^)]+)\) ol\[data-sonner-toaster\] \{\s*z-index: 45;\s*\}/,
			) ?? [];
		// A sheet measures its own footer, and the share popover raises toasts itself.
		expect(open?.split(", ")).toEqual([
			'[data-slot="dialog-content"]',
			'[data-slot="alert-dialog-content"]',
			'[data-slot="dropdown-menu-content"]',
			'[data-slot="select-content"][data-open]',
		]);
	});

	it("a toast's button is an outline Button, and goes under the words when the text is very large", async () => {
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn() }));
		onTestFinished(() => void vi.unstubAllGlobals());
		render(<Toaster theme="light" />);
		act(() => {
			toast.success("Changes discarded", { action: { label: "Undo", onClick: vi.fn() } });
		});
		const button = await screen.findByRole("button", { name: "Undo" });
		expect(button.className.split(" ")).toEqual(
			expect.arrayContaining(["border-input-border!", "bg-transparent!", "text-foreground!"]),
		);
		expect(button.closest("[data-sonner-toast]")?.className).toContain("max-[18rem]:flex-wrap!");
		expect(button.className).toContain("max-[18rem]:basis-full!");
		expect(screen.getByRole("button", { name: "Dismiss" }).className).toContain(
			"max-[18rem]:order-1!",
		);
		const list = button.closest<HTMLElement>("[data-sonner-toaster]");
		expect(list?.style.getPropertyValue("--width")).toBe("min(22.25rem, calc(100vw - 48px))");
	});

	it("a selected item has a line of its own in forced colours", () => {
		expect(css).toMatch(/outline: 2px solid Highlight;\s*outline-offset: -2px;/);
		// Plain text: the line would run through its letters.
		expect(css).toContain(
			'[aria-current]:not([aria-current="false"], [data-slot="breadcrumb-page"])',
		);
	});

	it("the focus color wins over Tailwind's Firefox reset, and the public page's own over both", async () => {
		const built = await compiled();
		const at = (rule: RegExp) => {
			const found = [...built.matchAll(rule)];
			expect(found, String(rule)).toHaveLength(1);
			return found[0]?.index ?? -1;
		};
		// The same specificity in the same layer, so the order decides.
		const reset = at(/:-moz-focusring[^{]*\{\s*outline: ?auto/g);
		const ring = at(/[};]\s*:focus-visible ?\{\s*outline-color: ?var\(--ring\)/g);
		const page = at(/\.ld-page \* ?\{\s*outline-color: ?var\(--ld-foreground\)/g);
		expect(ring).toBeGreaterThan(reset);
		expect(page).toBeGreaterThan(ring);
	}, 60_000);

	it("a focused control scrolls clear of the header, save bar and toasts", () => {
		const selector =
			'.admin-scope :is(a[href], input, textarea, select, button, summary, [tabindex="0"], [role="textbox"], [role="switch"], [role="checkbox"], [role="radio"]):not(.public-scope *) {';
		const [, tall, short, ...rest] = css.split(selector);
		expect(rest).toEqual([]);
		expect(tall?.trim()).toMatch(
			/^scroll-margin-block: min\(5rem, 10dvh\) calc\(min\(5rem, 10dvh\) \+ var\(--save-bar-height, 64px\) \+ var\(--toast-room, 0rem\) \+ env\(safe-area-inset-bottom\)\);/,
		);
		// Under 480px tall the header and the save bar are not fixed.
		expect(tall?.trim()).toMatch(/@media \(max-height: 30rem\) \{$/);
		expect(short?.trim()).toMatch(
			/^scroll-margin-block: 1rem calc\(min\(5rem, 10dvh\) \+ var\(--toast-room, 0rem\) \+ env\(safe-area-inset-bottom\)\);/,
		);
		expect(css).toMatch(
			/\nbody\.admin-scope:has\(\[data-sonner-toast\]\) \{\s*--toast-room: 7rem;\s*\}/,
		);
	});

	it("the save bar sits on the on-screen keyboard, or in the flow when there is no room", () => {
		expect(css).toMatch(
			/\nhtml\[data-keyboard\]:not\(\[data-keyboard-tight\]\) \.sticky\[class\*="bottom-\[calc\(56px"\] \{\s*position: sticky;\s*bottom: calc\(var\(--keyboard-inset, 0px\) \+ 8px\);\s*\}/,
		);
		expect(css).toMatch(
			/\nhtml\[data-keyboard-tight\] \[data-save-surface\] \{\s*position: static;\s*\}/,
		);
	});

	it("hover, pressed and open are one layer that a disabled control never shows", () => {
		expect(css).toContain(
			'&:is([aria-expanded="true"], :active):where(:not(:disabled, [data-disabled], [aria-disabled="true"])) {',
		);
		const layer = css.slice(css.indexOf("@utility state-layer {"));
		// Two rules: hover, and one for pressed and open.
		expect(layer.slice(0, layer.indexOf("\n}")).match(/background-image/g)).toHaveLength(2);
	});

	it("holds no token or rule that was dropped", () => {
		expect(css).not.toMatch(/switch-thumb-on|switch-check|sidebar-hover/);
		expect(css).not.toMatch(/\[data-slot="switch"\]\[/);
	});

	it("reduced motion also ends the public page's inline color fades", () => {
		const reset = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
		const rules = reset.slice(0, reset.indexOf("}"));
		expect(rules).toContain("transition-duration: 0.01ms !important");
		// A delay on its own would still hold content back.
		expect(rules).toContain("animation-delay: 0s");
		expect(rules).toContain("transition-delay: 0s !important");
	});

	it("only a mouse on a wide window gets controls smaller than 44px", () => {
		const base = (selector: string) => {
			const body = css.slice(css.indexOf(`\n${selector} {`));
			return body.slice(0, body.indexOf("\n}"));
		};
		const mouse = css.slice(css.indexOf("@media (width >= 48rem) and (pointer: fine)"));
		const small = mouse.slice(0, mouse.indexOf("\n}"));
		for (const size of ["height", "height-compact", "height-large"]) {
			for (const selector of [":root, .public-scope", ".admin-scope"]) {
				expect(base(selector), selector).toContain(`--control-${size}: 2.75rem;`);
			}
		}
		for (const [admin, value] of [
			["--control-height", "2.25rem"],
			["--control-height-compact", "2rem"],
			["--control-height-large", "2.75rem"],
			["--field-font-size", "0.875rem"],
		]) {
			expect(small.slice(small.indexOf(".admin-scope"))).toContain(`${admin}: ${value};`);
		}
	});
});

/** Built the way apps/public/build.ts builds the visitor stylesheet. */
async function compiled(): Promise<string> {
	const web = resolve(__dirname, "../../../..");
	const from = resolve(web, "src/index.css");
	const webRequire = createRequire(resolve(web, "package.json"));
	const postcss = createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss");
	const tailwind = webRequire("@tailwindcss/postcss");
	const result = await postcss([tailwind({ base: web, optimize: true })]).process(css, { from });
	return result.css;
}

it("does not read an icon name as a class name", async () => {
	expect(await compiled()).not.toMatch(/\.(columns-[234]|zoom-(in|out))(?![\w-])/);
}, 60_000);

describe("light and dark on the public page", () => {
	it("keeps exactly one of the two values, also when nothing runs or in the preview", () => {
		expect(css).toContain(`.ld-theme,
html[data-ld-mode="light"] .ld-theme:not([data-ld-preview]) { --pt-on-light: initial; --pt-on-dark: ; color-scheme: light; }
.ld-theme[data-ld-initial="dark"],
html[data-ld-mode="dark"] .ld-theme:not([data-ld-preview]) { --pt-on-light: ; --pt-on-dark: initial; color-scheme: dark; }`);
	});

	it("the built stylesheet keeps both rules and their empty values", async () => {
		// Minifying drops the quotes that an attribute value does not need.
		const built = (await compiled()).replace(/=(light|dark)\]/g, '="$1"]');
		const rule = (selector: string) => {
			const start = built.indexOf(selector);
			expect(start, selector).toBeGreaterThan(-1);
			return built.slice(start, built.indexOf("}", start));
		};
		const light = rule('html[data-ld-mode="light"] .ld-theme:not([data-ld-preview])');
		expect(light).toMatch(/--pt-on-light:\s*initial;/);
		expect(light).toMatch(/--pt-on-dark:\s*;/);
		const dark = rule('html[data-ld-mode="dark"] .ld-theme:not([data-ld-preview])');
		expect(dark).toMatch(/--pt-on-light:\s*;/);
		expect(dark).toMatch(/--pt-on-dark:\s*initial;/);
	}, 60_000);
});

describe("printing the public page", () => {
	const start = css.indexOf("@media print {");
	const print = css.slice(start, css.indexOf("\n  }\n", start));

	it("is black on white, without pictures behind text, shadows or motion", () => {
		expect(css.match(/@media print/g)).toHaveLength(1);
		for (const line of [
			"background: #FFFFFF !important;",
			"color: #000000 !important;",
			"background: none !important;",
			"border-color: #767676 !important;",
			"box-shadow: none !important;",
			"animation: none !important;",
			"break-inside: avoid;",
		]) {
			expect(print).toContain(line);
		}
	});

	it("beats inline theme colors and the owner's own CSS", () => {
		// Important AND in a layer: a layered important rule wins over both.
		expect(css).toMatch(/@layer base \{\s*@media print \{/);
	});

	it("hides what paper cannot use, and never the editor's own dialogs", () => {
		const hidden = print.slice(0, print.indexOf("display: none !important;"));
		for (const hook of [
			"[data-ld-toolbar]",
			'[data-ld-print="hide"]',
			"canvas",
			"iframe",
			".ld-consent-settings",
			'[data-slot="dialog-overlay"]',
			'[data-slot="dialog-content"]',
			"[data-sonner-toaster]",
		]) {
			expect(hidden).toContain(hook);
		}
		// Backup codes are printed from a dialog in the editor.
		expect(hidden).toContain('body:not(.admin-scope) :is([data-slot="dialog-overlay"]');
	});

	it("prints an address after its title, in 9pt, and lets it wrap", () => {
		const address = print.slice(print.indexOf("[data-ld-print-url]::after"));
		expect(address).toContain('content: " (" attr(data-ld-print-url) ")" !important;');
		expect(address).toContain("font-size: 9pt !important;");
		expect(address).toContain("overflow-wrap: anywhere !important;");
	});

	it("changes nothing on screen, except that a print-only line is not shown", () => {
		expect(print).toMatch(/\[data-ld-print="only"\] \{\s*display: block !important;/);
		const screen = css.slice(0, start) + css.slice(start + print.length);
		expect(
			screen.replace(/\/\*[\s\S]*?\*\//g, "").match(/data-ld-(print|toolbar)[^{]*\{[^}]*\}/g),
		).toEqual(['data-ld-print="only"] {\n  display: none;\n}']);
	});
});
