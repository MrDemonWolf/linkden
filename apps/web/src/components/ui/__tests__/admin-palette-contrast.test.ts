import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getAdminThemeColors } from "@/lib/utils";
import { buttonVariants } from "../button";

/**
 * Locks the admin palette in src/index.css (the tokens every primitive in this
 * folder paints with) to the WCAG pairs it is tuned for — the admin-side twin
 * of packages/ui's theme-contrast test for the public presets. It reads only
 * index.css, the kit's own files and the copies of a token typed by hand, so a
 * screen can change without it.
 */

type Rgb = [number, number, number];
type Rgba = { rgb: Rgb; alpha: number };
type Vars = Record<string, string>;

const css = readFileSync(resolve(__dirname, "../../../index.css"), "utf8");

function block(selector: string): Vars {
	const start = css.indexOf(`\n${selector} {`);
	if (start === -1) throw new Error(`${selector} block not found in index.css`);
	const body = css.slice(start, css.indexOf("\n}", start));
	const vars: Vars = {};
	for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
		if (name && value) vars[name] = value.trim();
	}
	return vars;
}

/** OKLCH -> gamma-encoded sRGB (0..1), clamped to the gamut. */
function oklchToRgb(l: number, c: number, h: number): Rgb {
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const linear = [
		4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
		-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
		-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
	];
	return linear.map((v) => {
		const x = Math.min(1, Math.max(0, v));
		return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
	}) as Rgb;
}

function parse(value: string): Rgba {
	const oklch = /^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/.exec(value);
	if (oklch) {
		const [, l, c, h, alpha] = oklch;
		return { rgb: oklchToRgb(Number(l), Number(c), Number(h)), alpha: alpha ? Number(alpha) : 1 };
	}
	const hex = /^#([0-9a-f]{6})$/i.exec(value);
	if (hex?.[1]) {
		const n = hex[1];
		return {
			rgb: [0, 2, 4].map((i) => Number.parseInt(n.slice(i, i + 2), 16) / 255) as Rgb,
			alpha: 1,
		};
	}
	const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
	if (rgba) {
		const [, r, g, b, alpha] = rgba;
		return { rgb: [Number(r) / 255, Number(g) / 255, Number(b) / 255], alpha: Number(alpha) };
	}
	throw new Error(`unparsed colour: ${value}`);
}

/** Composite `fg` at `alpha` over an opaque `bg`, as the browser paints it. */
function over(fg: Rgb, bg: Rgb, alpha: number): Rgb {
	return fg.map((v, i) => v * alpha + (bg[i] ?? 0) * (1 - alpha)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
	const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a: Rgb, b: Rgb): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

/** The colours of one mode, and a check that names the pair when it fails. */
function palette(mode: string, vars: Vars) {
	const value = (name: string): string => {
		const found = vars[name];
		if (!found) throw new Error(`${mode}: ${name} missing`);
		const alias = /^var\((--[\w-]+)\)$/.exec(found)?.[1];
		return alias ? value(alias) : found;
	};
	const opaque = (name: string): Rgb => {
		const { rgb, alpha } = parse(value(name));
		expect(alpha, `${mode}: ${name} must be opaque`).toBe(1);
		return rgb;
	};
	/** A fill with the hover or pressed layer, or both, painted over it. */
	const tinted = (plane: string, ...states: string[]): Rgb =>
		states.reduce((fill, state) => {
			const { rgb, alpha } = parse(value(state));
			return over(rgb, fill, alpha);
		}, opaque(plane));
	/** The unrounded ratio is compared; only the message rounds. */
	const atLeast = (floor: number, a: Rgb, b: Rgb, name: string) => {
		const r = ratio(a, b);
		expect(r, `${mode}: ${name}: ${r.toFixed(3)}:1`).toBeGreaterThanOrEqual(floor);
	};
	/** `text` on `plane` at rest, hovered and pressed. */
	const inEveryState = (floor: number, text: string, plane: string) => {
		for (const states of [[], ["--state-hover"], ["--state-pressed"]]) {
			atLeast(
				floor,
				opaque(text),
				tinted(plane, ...states),
				`${text} on ${plane} ${states.join()}`,
			);
		}
	};
	return { opaque, tinted, atLeast, inEveryState, value };
}

// Cascade order: the base palette sits on <html>, the admin scope on <body>, so
// a value the dark admin block leaves out comes from the light one, not the base.
const light = { ...block(":root, .public-scope"), ...block(".admin-scope") };
const modes = {
	light,
	dark: {
		...light,
		...block(".dark, .dark .public-scope"),
		...block(".admin-scope"),
		...block(".dark .admin-scope, .admin-scope.dark"),
	},
};
const SIDEBAR = block('.admin-scope [data-slot="sidebar"]');
/** Navy in light, the darkest neutral plane in dark: its two grey roles follow. */
const SIDEBAR_DARK = block(
	'.dark .admin-scope [data-slot="sidebar"], .admin-scope.dark [data-slot="sidebar"]',
);

const PLANES = ["--card", "--background", "--surface-2", "--popover"] as const;

/** State and status colours, light then dark. */
const STATE_TOKENS: Record<string, [string, string]> = {
	"--state-hover": ["rgba(13, 77, 140, 0.08)", "rgba(144, 221, 252, 0.08)"],
	"--state-pressed": ["rgba(13, 77, 140, 0.14)", "rgba(144, 221, 252, 0.14)"],
	"--primary-hover": ["#0A3D70", "#62C3EE"],
	"--primary-pressed": ["#082F57", "#90DDFC"],
	"--destructive-hover": ["#8E1B27", "#FFC9CB"],
	"--scrim": ["rgba(10, 22, 51, 0.6)", "rgba(2, 4, 8, 0.72)"],
	"--skeleton": ["#C9DCEF", "#323A4A"],
	"--info": ["#0D4D8C", "#90DDFC"],
	"--info-subtle": ["#D9ECFB", "#16324F"],
	"--info-border": ["#92AFCB", "#3F6A8C"],
	"--success-subtle": ["#E3F3EC", "#14342B"],
	"--success-border": ["#93BCAC", "#3B7562"],
	"--warning-subtle": ["#FBF1DC", "#3A2F17"],
	"--warning-border": ["#C3B08C", "#7A673C"],
	"--destructive-subtle": ["#FBEDEE", "#3D2228"],
	"--destructive-border": ["#D89CA1", "#8C5A61"],
	"--avatar-foreground": ["#EFF7FF", "#EFF7FF"],
	"--avatar-ring": ["#0D4D8C", "#3AAEE3"],
};
/** A tint painted by `state-layer` only: a `bg-*` class would replace the fill. */
const NO_UTILITY = ["--state-hover", "--state-pressed"];

describe("admin palette contrast (WCAG AA)", () => {
	for (const [mode, vars] of Object.entries(modes)) {
		const { opaque, tinted, atLeast, inEveryState, value } = palette(mode, vars);
		const sidebar = palette(`${mode} sidebar`, {
			...vars,
			...SIDEBAR,
			...(mode === "dark" ? SIDEBAR_DARK : {}),
		});

		it(`${mode}: every state and status token has its value and a utility`, () => {
			for (const [token, values] of Object.entries(STATE_TOKENS)) {
				expect(vars[token], `${mode}: ${token}`).toBe(values[mode === "dark" ? 1 : 0]);
				const utility = `--color-${token.slice(2)}: var(${token});`;
				if (NO_UTILITY.includes(token)) expect(css).not.toContain(utility);
				else expect(css).toContain(utility);
			}
		});

		it(`${mode}: text clears 4.5:1 on every plane at rest, hovered and pressed`, () => {
			for (const text of ["--foreground", "--muted-foreground", "--accent-foreground"]) {
				for (const plane of PLANES) inEveryState(4.5, text, plane);
			}
		});

		it(`${mode}: text on a selected item clears 4.5:1 in every state`, () => {
			for (const text of ["--foreground", "--accent-foreground"]) {
				inEveryState(4.5, text, "--accent");
			}
			// An open row under the mouse has both layers. 6.69 in dark.
			atLeast(
				4.5,
				opaque("--foreground"),
				tinted("--accent", "--state-hover", "--state-pressed"),
				"--foreground on --accent under both layers",
			);
		});

		it(`${mode}: status text and body text clear 4.5:1 on every subtle fill`, () => {
			for (const status of ["info", "success", "warning", "destructive"]) {
				const fill = opaque(`--${status}-subtle`);
				atLeast(4.5, opaque(`--${status}`), fill, `--${status} on its subtle fill`);
				atLeast(4.5, opaque("--foreground"), fill, `--foreground on --${status}-subtle`);
			}
			for (const plane of PLANES) {
				atLeast(4.5, opaque("--destructive"), opaque(plane), `error text on ${plane}`);
			}
		});

		it(`${mode}: success/warning text clears 4.5:1 on its own tint`, () => {
			// Only screens that are not converted yet tint a status colour.
			for (const token of ["--success", "--warning"]) {
				for (const plane of ["--card", "--background"]) {
					for (const alpha of [0.1, 0.15]) {
						const fill = over(opaque(token), opaque(plane), alpha);
						atLeast(4.5, opaque(token), fill, `${token} on its ${alpha} tint over ${plane}`);
					}
				}
				atLeast(4.5, opaque(`${token}-foreground`), opaque(token), `${token}-foreground on solid`);
			}
		});

		it(`${mode}: filled, disabled and placeholder text clears 4.5:1`, () => {
			const pairs: [string, string][] = [
				["--primary-foreground", "--primary"],
				["--primary-foreground", "--primary-hover"],
				["--primary-foreground", "--primary-pressed"],
				["--destructive-foreground", "--destructive"],
				// Hovered and pressed share one fill.
				["--destructive-foreground", "--destructive-hover"],
				["--secondary-foreground", "--secondary"],
				["--muted-foreground", "--muted"],
				["--muted-foreground", "--card"],
				// Tooltips.
				["--background", "--foreground"],
			];
			for (const [text, fill] of pairs) {
				atLeast(4.5, opaque(text), opaque(fill), `${text} on ${fill}`);
			}
		});

		it(`${mode}: control edges clear 3:1 on every plane`, () => {
			for (const plane of PLANES) {
				// Fields, unselected tiles and chips; then an invalid one.
				atLeast(3, opaque("--input-border"), opaque(plane), `--input-border on ${plane}`);
				atLeast(3, opaque("--destructive"), opaque(plane), `--destructive on ${plane}`);
				// A hovered field, tile or chip.
				inEveryState(3, "--muted-foreground", plane);
			}
			inEveryState(3, "--muted-foreground", "--accent");
			// An invalid selected tile keeps its fill.
			atLeast(3, opaque("--destructive"), opaque("--accent"), "--destructive on --accent");
		});

		it(`${mode}: the focus outline clears 3:1 on every plane`, () => {
			expect(css).toMatch(/\* \{\s*@apply border-border outline-ring;/);
			for (const plane of [...PLANES, "--accent"]) inEveryState(3, "--ring", plane);
		});

		it(`${mode}: the switch clears 3:1 against its row and its own track`, () => {
			const pairs: [string, string][] = [
				["--primary", "--card"],
				["--primary", "--accent"],
				["--primary-foreground", "--primary"],
				["--primary-hover", "--accent"],
				["--input-border", "--card"],
			];
			for (const [part, plane] of pairs) {
				atLeast(3, opaque(part), opaque(plane), `switch: ${part} on ${plane}`);
			}
		});

		it(`${mode}: the sidebar's own values clear their floors on its ground`, () => {
			sidebar.inEveryState(4.5, "--sidebar-foreground", "--sidebar");
			sidebar.inEveryState(4.5, "--muted-foreground", "--sidebar");
			sidebar.inEveryState(4.5, "--sidebar-accent-foreground", "--sidebar-accent");
			// The bar beside the current item.
			sidebar.inEveryState(3, "--sidebar-primary", "--sidebar-accent");
			for (const fill of ["--primary", "--primary-hover", "--primary-pressed"]) {
				sidebar.atLeast(
					4.5,
					sidebar.opaque("--sidebar-primary-foreground"),
					sidebar.opaque(fill),
					`--sidebar-primary-foreground on ${fill}`,
				);
			}
			for (const plane of ["--sidebar", "--sidebar-accent"]) {
				sidebar.inEveryState(3, "--sidebar-ring", plane);
			}
		});

		it(`${mode}: every shared role in the sidebar takes its on-dark value`, () => {
			expect(SIDEBAR).toEqual({
				"--foreground": "var(--sidebar-foreground)",
				"--muted-foreground": "#A9BFD9",
				"--muted": "var(--sidebar-accent)",
				"--accent": "var(--sidebar-accent)",
				"--accent-foreground": "var(--sidebar-accent-foreground)",
				"--border": "var(--sidebar-border)",
				"--input-border": "#7E9CC2",
				"--primary": "var(--sidebar-primary)",
				"--primary-foreground": "var(--sidebar-primary-foreground)",
				"--primary-hover": "#62C3EE",
				"--primary-pressed": "#90DDFC",
				"--ring": "var(--sidebar-ring)",
				"--avatar-ring": "#3AAEE3",
				"--state-hover": "rgba(144, 221, 252, 0.08)",
				"--state-pressed": "rgba(144, 221, 252, 0.14)",
			});
			// Typed again in the dark sidebar rule: they must stay the page's own two.
			expect(SIDEBAR_DARK).toEqual({
				"--muted-foreground": modes.dark["--muted-foreground"],
				"--input-border": modes.dark["--input-border"],
			});
			sidebar.atLeast(
				3,
				sidebar.opaque("--input-border"),
				sidebar.opaque("--sidebar"),
				"--input-border on --sidebar",
			);
		});

		it(`${mode}: the owner's initials clear 4.5:1 on every step of the fill`, () => {
			expect(value("--avatar-fill")).toBe(
				"linear-gradient(135deg, var(--avatar-from), var(--avatar-to))",
			);
			const steps = Array.from({ length: 101 }, (_, step) =>
				ratio(
					opaque("--avatar-foreground"),
					over(opaque("--avatar-to"), opaque("--avatar-from"), step / 100),
				),
			);
			expect(Math.min(...steps)).toBeGreaterThanOrEqual(4.5);
			expect(Math.min(...steps)).toBeCloseTo(7.9, 1);
		});

		it(`${mode}: the ring of the owner's picture clears 3:1`, () => {
			atLeast(3, opaque("--avatar-ring"), opaque("--card"), "--avatar-ring on the header");
			sidebar.atLeast(
				3,
				sidebar.opaque("--avatar-ring"),
				sidebar.opaque("--sidebar"),
				"--avatar-ring on the sidebar",
			);
		});
	}

	it("dark: each plane is lighter than the one under it, and the current sidebar item shows", () => {
		const { opaque } = palette("dark", modes.dark);
		const planes = ["--sidebar", "--background", "--card", "--surface-2", "--popover"].map((name) =>
			luminance(opaque(name)),
		);
		expect(planes).toEqual([...planes].sort((a, b) => a - b));
		expect(new Set(planes).size).toBe(5);
		expect(ratio(opaque("--sidebar-accent"), opaque("--sidebar"))).toBeGreaterThanOrEqual(1.2);
		// The line between the sidebar and the page: the two planes are 1.03:1 apart.
		for (const plane of ["--sidebar", "--background"]) {
			expect(ratio(opaque("--sidebar-border"), opaque(plane)), plane).toBeGreaterThanOrEqual(1.4);
		}
	});

	it("dark: selected text clears 4.5:1, and its highlight shows on every plane", () => {
		const { opaque } = palette("dark", modes.dark);
		const start = css.indexOf("\n.dark .admin-scope ::selection, .admin-scope.dark ::selection {");
		const rule = start === -1 ? "" : css.slice(start, css.indexOf("\n}", start));
		const fill = parse(/background-color: ([^;]+);/.exec(rule)?.[1] ?? "");
		const text = parse(/\n\s*color: ([^;]+);/.exec(rule)?.[1] ?? "").rgb;
		// Safari thins an opaque highlight, and on a dialog it then shows less than Safari's own.
		expect(fill.alpha).toBeLessThan(1);
		for (const plane of ["--sidebar", "--background", "--card", "--surface-2", "--popover"]) {
			const painted = over(fill.rgb, opaque(plane), fill.alpha);
			expect(ratio(text, painted), plane).toBeGreaterThanOrEqual(4.5);
			// No fainter than the browsers' own dark highlight, which is 1.9:1 on a dialog.
			expect(ratio(painted, opaque(plane)), plane).toBeGreaterThanOrEqual(1.9);
		}
	});

	it("every copy of a token typed by hand equals the token", () => {
		const source = (path: string) => readFileSync(resolve(__dirname, "../../../", path), "utf8");
		const layout = "app/layout.tsx";
		for (const [mode, vars] of Object.entries(modes)) {
			const { value } = palette(mode, vars);
			const { bg, fg } = getAdminThemeColors(mode);
			expect([bg.toUpperCase(), fg.toUpperCase()], `getAdminThemeColors ${mode}`).toEqual([
				value("--card"),
				value("--foreground"),
			]);
			expect(source(layout), `${layout} ${mode}`).toContain(
				`(prefers-color-scheme: ${mode})", color: "${value("--background")}"`,
			);
		}
		const light = palette("light", modes.light).value;
		const dark = palette("dark", modes.dark).value;
		const themeColor = "components/admin/admin-theme-color.tsx";
		expect(source(themeColor), themeColor).toContain(
			`light ? "${light("--card")}" : "${dark("--card")}"`,
		);
		const networkRow = "components/admin/social/network-row.tsx";
		expect(source(networkRow), networkRow).toContain(`"${dark("--popover")}"`);
		const night = source("../../../packages/ui/src/den-scene.css")
			.split(":where(.dark .den-scene) {")[1]
			?.split("}")[0];
		for (const [part, token] of [
			["--den-ground", "--card"],
			["--den-room", "--sidebar"],
			["--den-wire", "--input-border"],
			["--den-snow", "--muted-foreground"],
			["--den-snow-edge", "--muted-foreground"],
			["--den-crater", "--muted-foreground"],
			["--den-moon", "--secondary-foreground"],
			["--den-moon-edge", "--secondary-foreground"],
		]) {
			expect(night, `den-scene.css ${part}`).toContain(
				`${part}: ${dark(token ?? "").toLowerCase()};`,
			);
		}
		const mail = source("../../../packages/email/src/templates/contact-notification.tsx")
			.split("const DARK")[1]
			?.split("};")[0];
		for (const [role, token] of [
			["page", "--background"],
			["card", "--card"],
			["text", "--foreground"],
			["onHeader", "--foreground"],
			["mutedText", "--muted-foreground"],
			["link", "--accent-foreground"],
			["action", "--primary"],
			["onAction", "--primary-foreground"],
			["inset", "--surface-2"],
			["header", "--surface-2"],
			["border", "--border"],
		]) {
			expect(mail, `email ${role}`).toContain(`${role}: "${dark(token ?? "")}"`);
		}
	});

	it("only the ring of the owner's picture changes with the mode", () => {
		const names = (vars: Vars) => Object.keys(vars).filter((name) => name.startsWith("--avatar"));
		expect(names(block(".admin-scope"))).toHaveLength(5);
		expect(names(block(".dark .admin-scope, .admin-scope.dark"))).toEqual(["--avatar-ring"]);
		expect(names(SIDEBAR)).toEqual(["--avatar-ring"]);
	});

	// Outside .admin-scope: the page-load error card and the shared controls on
	// the public page. .admin-scope overrides these, so no test above reads them.
	for (const [mode, vars] of Object.entries({
		light: block(":root, .public-scope"),
		dark: { ...block(":root, .public-scope"), ...block(".dark, .dark .public-scope") },
	})) {
		it(`base ${mode}: filled controls, the primary and the ring clear their floors`, () => {
			const { opaque, atLeast } = palette(`base ${mode}`, vars);
			for (const plane of ["--background", "--card"]) {
				atLeast(4.5, opaque("--primary"), opaque(plane), `--primary on ${plane}`);
				atLeast(3, opaque("--ring"), opaque(plane), `--ring on ${plane}`);
			}
			for (const [text, fills] of [
				["--primary-foreground", ["--primary", "--primary-hover", "--primary-pressed"]],
				["--destructive-foreground", ["--destructive", "--destructive-hover"]],
			] as const) {
				for (const fill of fills) atLeast(4.5, opaque(text), opaque(fill), `${text} on ${fill}`);
			}
		});
	}
});

describe("how the kit draws its states", () => {
	const VARIANTS = [
		"default",
		"outline",
		"secondary",
		"ghost",
		"destructive",
		"destructive-solid",
		"link",
	] as const;

	const kitFiles = [
		resolve(__dirname, ".."),
		resolve(__dirname, "../../../../../../packages/ui/src/components"),
	]
		.flatMap((dir) =>
			readdirSync(dir)
				.filter((name) => /\.tsx?$/.test(name))
				.map((name) => ({ name, text: readFileSync(resolve(dir, name), "utf8") })),
		)
		// The shell and the block editor own these two.
		.filter(({ name }) => name !== "sidebar.tsx" && name !== "field.tsx");

	it("focus is an outline, so forced colours keep it", () => {
		for (const variant of VARIANTS) {
			expect(buttonVariants({ variant }).split(" "), variant).toContain("focus-ring");
		}
		for (const { name, text } of kitFiles) {
			expect(text, name).not.toMatch(/focus-visible:(ring)/);
			// The group draws the outline for the control inside it.
			if (name !== "input-group.tsx") {
				expect(text, name).not.toMatch(/outline-(none|hidden)/);
			}
		}
		for (const name of ["field-control.ts", "checkbox.tsx", "switch.tsx", "toggle-group.tsx"]) {
			const files = kitFiles.filter((file) => file.name === name);
			expect(
				files.some(({ text }) => /\bfocus-ring(?!-)/.test(text)),
				name,
			).toBe(true);
		}
		for (const [utility, selector, offset] of [
			// Safari does not count a focused date field as :focus-visible.
			["focus-ring", '&:focus-visible, &\\[type\\^="date"\\]:focus', "2px"],
			["focus-ring-inset", "&:focus-visible", "-2px"],
		]) {
			expect(css).toMatch(
				new RegExp(
					`@utility ${utility} \\{\\s*${selector} \\{\\s*outline-style: solid;\\s*outline-width: 2px;\\s*outline-offset: ${offset};\\s*\\}`,
				),
			);
		}
		// There every border is drawn, and an inset outline must add more than it recolors.
		expect(css).toMatch(
			/@media \(forced-colors: active\) \{[^@]*\[class\*="focus-ring-inset"\]:focus-visible \{\s*outline-width: 3px;\s*outline-offset: -3px;/,
		);
	});

	it("a filled control keeps the 2px gap, because the ring vanishes against its fill", () => {
		for (const variant of ["default", "destructive-solid"] as const) {
			expect(buttonVariants({ variant })).not.toContain("focus-ring-inset");
		}
		for (const name of ["checkbox.tsx", "switch.tsx"]) {
			expect(kitFiles.find((file) => file.name === name)?.text).not.toContain("focus-ring-inset");
		}
	});

	it("never drops the fallback outline", () => {
		expect(css).not.toMatch(/outline(-style)?:\s*(none|0)/);
	});

	it("nothing blurs its backdrop or animates every property", () => {
		for (const { name, text } of kitFiles) {
			expect(text, name).not.toMatch(/transition-(all)|backdrop-(blur)/);
		}
	});

	it("a state is a layer over the fill, and primary is never a text colour", () => {
		for (const { name, text } of kitFiles) {
			expect(text, name).not.toMatch(/\bbg-(state)-/);
			expect(text, name).not.toMatch(/(?<![\w-])text-(primary)(?![\w-])/);
		}
	});

	it("dark: on a dialog, sheet or menu the inset fill is a step away from the ground", () => {
		const raised = block(".dark .admin-scope .bg-popover, .admin-scope.dark .bg-popover");
		const { opaque, atLeast, inEveryState } = palette("dark raised", { ...modes.dark, ...raised });
		for (const fill of ["--surface-2", "--muted", "--secondary"]) {
			// The same step as the inset fill on a card.
			atLeast(1.15, opaque(fill), opaque("--popover"), `${fill} beside --popover`);
			inEveryState(4.5, "--muted-foreground", fill);
		}
		// The edge of a callout is all that parts its fill from this ground.
		for (const status of ["info", "success", "warning", "destructive"])
			atLeast(3, opaque(`--${status}-border`), opaque("--popover"), `--${status}-border`);
	});

	it("text uses the six sizes, or the two size variables", () => {
		for (const { name, text } of kitFiles) {
			expect(text, name).not.toMatch(/(?<![\w-])text-(xs|sm|base|lg|xl|\dxl)(?![\w-])/);
			for (const [, size] of text.matchAll(/(?<![\w-])text-\[([^\]]+)\]/g)) {
				expect(size, name).toMatch(/^length:var\(--(field|control)-font-size\)$/);
			}
		}
	});

	it("disabled is a colour, never a fade", () => {
		for (const { name, text } of kitFiles) {
			expect(text, name).not.toMatch(/disabled\]?:opacity-(?!100)/);
		}
	});

	it("outline buttons draw the control boundary in both modes, never the --input fill", () => {
		const classes = buttonVariants({ variant: "outline" }).split(" ");
		expect(classes).toContain("border-input-border");
		expect(classes.filter((c) => /^(dark:)?border-(input|border)$/.test(c))).toEqual([]);
	});

	it("filled buttons paint under their border, also from a bare buttonVariants() call", () => {
		for (const variant of ["default", "secondary", "destructive", "destructive-solid"] as const) {
			expect(buttonVariants({ variant })).not.toContain("bg-clip-padding");
		}
	});
});
