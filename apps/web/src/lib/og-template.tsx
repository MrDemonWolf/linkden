import { getContrastRatio, getReadableTextColor, hexToRgb } from "@linkden/ui/color-contrast";
import { initials } from "./format";
import type { OgParams } from "./og-params";
import { mixHex } from "./theme-colors";

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/**
 * Static fonts for both renderers, in `apps/web/public/og-fonts` (see its README).
 * The live route reads them as static assets, so they stay out of the Worker
 * script; the offline renderer reads the same files from disk. The "Ext" faces
 * are Latin Extended subsets under their own names, because Satori picks one
 * file per name and weight. Geist only fills characters the others lack
 * (Cyrillic, Vietnamese), in both weights: bold for names, regular for bios.
 */
export const OG_FONT_FILES = [
	{ name: "Sora", file: "sora-latin-700.ttf", weight: 700 },
	{ name: "Sora Ext", file: "sora-latin-ext-700.ttf", weight: 700 },
	{ name: "DM Sans", file: "dm-sans-latin-400.ttf", weight: 400 },
	{ name: "DM Sans", file: "dm-sans-latin-500.ttf", weight: 500 },
	{ name: "DM Sans Ext", file: "dm-sans-latin-ext-400.ttf", weight: 400 },
	{ name: "DM Sans Ext", file: "dm-sans-latin-ext-500.ttf", weight: 500 },
	{ name: "Geist", file: "geist-400.ttf", weight: 400 },
	{ name: "Geist", file: "geist-700.ttf", weight: 700 },
] as const;

/** All faces or a rejection: a partial set would draw a different card from the static one. */
export function loadOgFonts(read: (file: string) => Promise<ArrayBuffer>) {
	return Promise.all(
		OG_FONT_FILES.map(async ({ name, file, weight }) => ({
			name,
			weight,
			style: "normal" as const,
			data: await read(file),
		})),
	);
}

const DISPLAY = "Sora, Sora Ext, DM Sans, DM Sans Ext, Geist";
const TEXT = "DM Sans, DM Sans Ext, Geist";
const AA_TEXT = 4.5;
const AA_MARK = 3;

/** The same hue at another HSL lightness (0 to 1). */
function withLightness(hex: string, lightness: number): string {
	const { r, g, b } = hexToRgb(hex) ?? { r: 0, g: 0, b: 0 };
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const l = (max + min) / 2;
	const spread = max - min;
	const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * l - 1));
	const chroma = saturation * (1 - Math.abs(2 * lightness - 1));
	return `#${[r, g, b]
		.map((channel) => {
			const position = spread === 0 ? 0 : (channel / 255 - min) / spread;
			return Math.round((lightness - chroma / 2 + position * chroma) * 255)
				.toString(16)
				.padStart(2, "0");
		})
		.join("")}`;
}

/** The owner's colour, made lighter or darker only as far as `target` contrast on `ground` needs. */
export function ogTone(color: string, ground: string, target: number): string {
	if (getContrastRatio(color, ground) >= target) return color;
	const end = getReadableTextColor(ground);
	const { r, g, b } = hexToRgb(color) ?? { r: 0, g: 0, b: 0 };
	const start = (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
	for (let step = 1; step < 50; step++) {
		const share = step / 50;
		const lightness = end === "#ffffff" ? start + (1 - start) * share : start * (1 - share);
		const candidate = withLightness(color, lightness);
		if (getContrastRatio(candidate, ground) >= target) return candidate;
	}
	return end;
}

/** Secondary text: `ink` eased toward the ground, but never below AA text contrast. */
function softInk(ink: string, ground: string): string {
	for (const share of [0.25, 0.2, 0.15, 0.1, 0.05]) {
		const candidate = mixHex(ink, ground, share);
		if (getContrastRatio(candidate, ground) >= AA_TEXT) return candidate;
	}
	return ink;
}

export interface OgPalette {
	ground: string;
	/** The far end of the Gradient ground. */
	groundEnd: string;
	ink: string;
	soft: string;
	/** Small coloured text (the Bold label). */
	label: string;
	/** Bars and frames. */
	mark: string;
}

/** Every colour a template draws, from the owner's one theme colour. */
export function ogPalette(template: OgParams["template"], theme: string): OgPalette {
	const ink = getReadableTextColor(theme);
	switch (template) {
		case "gradient": {
			// The far end always moves away from the text colour, so contrast only rises,
			// except on a near-black colour, which needs a lighter end to show at all.
			const nearBlack = getContrastRatio(theme, "#ffffff") > 12;
			const groundEnd = nearBlack
				? ogTone(withLightness(theme, 0.36), "#ffffff", 6)
				: mixHex(theme, ink === "#ffffff" ? "#000000" : "#ffffff", 0.5);
			return {
				ground: theme,
				groundEnd,
				ink,
				// Checked against whichever end is closer to the text colour.
				soft: softInk(ink, nearBlack ? groundEnd : theme),
				label: ink,
				mark: ink,
			};
		}
		case "bold": {
			const ground = "#0a0a0a";
			return {
				ground,
				groundEnd: ground,
				ink: "#ffffff",
				soft: "#b4b4b4",
				label: ogTone(theme, ground, AA_TEXT),
				mark: ogTone(theme, ground, AA_TEXT),
			};
		}
		case "doorway":
			return {
				ground: theme,
				groundEnd: theme,
				ink,
				soft: softInk(ink, theme),
				label: ink,
				mark: ogTone(theme, theme, AA_MARK),
			};
		default: {
			// Minimal's page, or Profile's card on a tint of the owner's colour.
			const ground = template === "profile" ? "#ffffff" : "#fafafa";
			return {
				ground,
				groundEnd: mixHex(theme, "#ffffff", 0.86),
				ink: "#111111",
				soft: "#555555",
				label: ogTone(theme, ground, AA_TEXT),
				mark: ogTone(theme, ground, AA_MARK),
			};
		}
	}
}

/** Rough line length: wide scripts (CJK, Hangul) take two columns per character. */
function columns(text: string): number {
	return [...text].length + (text.match(/[\u1100-\u11ff\u2e80-\ud7a3\uf900-\uff60]/g)?.length ?? 0);
}

/** Step down for long text. Limits: 18, 32 and 60 columns. */
function nameSize(name: string, sizes: readonly [number, number, number, number]): number {
	const length = columns(name);
	return length <= 18 ? sizes[0] : length <= 32 ? sizes[1] : length <= 60 ? sizes[2] : sizes[3];
}

/** Step down for long text. Limits: 90 and 180 columns. */
function bioSize(bio: string, sizes: readonly [number, number, number]): number {
	const length = columns(bio);
	return length <= 90 ? sizes[0] : length <= 180 ? sizes[1] : sizes[2];
}

/**
 * Whether text should wrap into `lines` lines of `width` pixels. A guess from rough
 * letter widths, on the wide side: every line but the last may lose one long word.
 */
function fitsLines(text: string, fontSize: number, width: number, lines: number): boolean {
	const measure = (part: string) =>
		[...part].reduce((sum, letter) => {
			if (/[mwMW@%&—ЖМФШЩЫЮжмфшщыю\u1100-\u11ff\u2e80-\u{10ffff}]/u.test(letter)) return sum + 1;
			if (/[\s.,:;'’!|()ijlI]/.test(letter)) return sum + 0.3;
			return sum + (/\p{Lu}/u.test(letter) ? 0.75 : 0.6);
		}, 0) * fontSize;
	const longestWord = Math.max(...text.split(/\s+/).map(measure));
	return measure(text) + (lines - 1) * longestWord <= lines * width;
}

/** Shared presentation only. Callers resolve approved avatars and rendering policy. */
export function renderOgTemplate({ template, name, bio, theme }: OgParams, avatarSrc: string) {
	const colors = ogPalette(template, theme);

	// Wrapping inside a bounded box, with a line limit as the last resort. `maxWidth`,
	// not `width`: Satori ignores `textAlign` on a single line, so the box has to
	// shrink to the text for its parent to centre it.
	const title = (
		sizes: readonly [number, number, number, number],
		align: "left" | "center",
		maxWidth: number,
		lineClamp = 3,
	) => {
		const fontSize = nameSize(name, sizes);
		return (
			<div
				style={{
					display: "block",
					maxWidth,
					fontFamily: DISPLAY,
					fontSize,
					fontWeight: 700,
					color: colors.ink,
					letterSpacing: fontSize * -0.02,
					lineHeight: 1.16,
					textAlign: align,
					wordBreak: "break-word",
					lineClamp,
				}}
			>
				{name}
			</div>
		);
	};
	const text = (
		align: "left" | "center",
		maxWidth: number,
		marginTop: number,
		sizes: readonly [number, number, number] = [40, 36, 32],
		lineClamp = 4,
	) =>
		bio ? (
			<div
				style={{
					display: "block",
					maxWidth,
					marginTop,
					fontSize: bioSize(bio, sizes),
					color: colors.soft,
					lineHeight: 1.4,
					// No single word on the last line. Not "balance": with a line limit it cuts the text.
					// Above four lines the narrower wrap could need one line more than the limit.
					textWrap: lineClamp > 4 ? "wrap" : "pretty",
					textAlign: align,
					wordBreak: "break-word",
					lineClamp,
				}}
			>
				{bio}
			</div>
		) : null;
	const page = {
		display: "flex",
		width: "100%",
		height: "100%",
		fontFamily: TEXT,
		position: "relative",
		overflow: "hidden",
	} as const;
	const centered = {
		...page,
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
	} as const;

	switch (template) {
		case "gradient": {
			// The circles shade away from the text colour, so they never weaken it.
			const circle = colors.ink === "#ffffff" ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)";
			return (
				<div
					style={{
						...centered,
						backgroundImage: `linear-gradient(135deg, ${colors.ground} 0%, ${colors.groundEnd} 100%)`,
					}}
				>
					<div
						style={{
							display: "flex",
							position: "absolute",
							top: -140,
							right: -120,
							width: 460,
							height: 460,
							borderRadius: 230,
							backgroundColor: circle,
						}}
					/>
					<div
						style={{
							display: "flex",
							position: "absolute",
							bottom: -120,
							left: -100,
							width: 360,
							height: 360,
							borderRadius: 180,
							backgroundColor: circle,
						}}
					/>
					{title([88, 72, 56, 44], "center", 1000)}
					{text("center", 840, 24)}
				</div>
			);
		}

		case "bold":
			return (
				<div style={{ ...page, backgroundColor: colors.ground }}>
					<div
						style={{ display: "flex", width: 24, height: "100%", backgroundColor: colors.mark }}
					/>
					<div
						style={{
							display: "flex",
							flexDirection: "column",
							justifyContent: "center",
							paddingLeft: 72,
						}}
					>
						<div
							style={{
								display: "flex",
								fontSize: 30,
								fontWeight: 500,
								color: colors.label,
								letterSpacing: 5,
								marginBottom: 20,
							}}
						>
							LINKS
						</div>
						{title([96, 76, 60, 46], "left", 1020)}
						{text("left", 860, 24)}
					</div>
				</div>
			);

		case "profile": {
			// The card grows with its text, so the sizes and line limits below add up to less
			// than the image even when every line is full of wide letters. The large photo has
			// room for three lines of bio, or two when the name may need a third line.
			const largeName = [60, 52, 44, 36] as const;
			const bioLines = fitsLines(name, nameSize(name, largeName) * 1.1, 800, 2) ? 3 : 2;
			const compact = !fitsLines(bio, 28, 740, bioLines);
			const size = compact ? 96 : 136;
			const picture = {
				width: size,
				height: size,
				borderRadius: size / 2,
				marginBottom: compact ? 20 : 28,
			};
			return (
				<div style={{ ...centered, backgroundColor: colors.groundEnd }}>
					<div
						style={{
							display: "flex",
							flexDirection: "column",
							alignItems: "center",
							minWidth: 720,
							backgroundColor: colors.ground,
							borderRadius: 32,
							padding: compact ? "40px 72px" : "52px 72px",
							boxShadow: "0 12px 40px rgba(0,0,0,0.10)",
						}}
					>
						{avatarSrc ? (
							/* eslint-disable-next-line @next/next/no-img-element */
							<img
								src={avatarSrc}
								alt=""
								width={size}
								height={size}
								style={{ ...picture, objectFit: "cover" }}
							/>
						) : (
							<div
								style={{
									...picture,
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									backgroundColor: theme,
									color: getReadableTextColor(theme),
									fontFamily: DISPLAY,
									fontSize: size * 0.4,
									fontWeight: 700,
								}}
							>
								{initials(name)}
							</div>
						)}
						{title(compact ? [56, 46, 40, 34] : largeName, "center", 800)}
						{compact
							? fitsLines(bio, 30, 800, 4)
								? text("center", 800, 14, [30, 30, 30], 4)
								: text("center", 800, 14, [24, 24, 24], 5)
							: fitsLines(bio, 32, 740, bioLines - 1)
								? text("center", 740, 14, [32, 32, 32], bioLines - 1)
								: text("center", 740, 14, [28, 28, 28], bioLines)}
						<div
							style={{
								display: "flex",
								width: 56,
								height: 5,
								borderRadius: 3,
								backgroundColor: colors.mark,
								marginTop: 22,
							}}
						/>
					</div>
				</div>
			);
		}

		case "doorway": {
			// A round-topped arch standing on the bottom edge: a lit door in the owner's colour.
			const arch = { width: 396, height: 510, borderRadius: "198px 198px 0 0" };
			return (
				<div style={{ ...page, backgroundColor: colors.ground }}>
					<div
						style={{
							display: "flex",
							position: "absolute",
							left: 80,
							bottom: 0,
							width: 420,
							height: 522,
							borderRadius: "210px 210px 0 0",
							backgroundColor: colors.mark,
							padding: "12px 12px 0 12px",
						}}
					>
						{avatarSrc ? (
							/* eslint-disable-next-line @next/next/no-img-element */
							<img
								src={avatarSrc}
								alt=""
								width={arch.width}
								height={arch.height}
								style={{ ...arch, objectFit: "cover" }}
							/>
						) : (
							<div
								style={{
									...arch,
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									backgroundColor: colors.ink,
									color: colors.ground,
									fontFamily: DISPLAY,
									fontSize: 150,
									fontWeight: 700,
								}}
							>
								{initials(name)}
							</div>
						)}
					</div>
					<div
						style={{
							display: "flex",
							flexDirection: "column",
							justifyContent: "center",
							height: "100%",
							paddingLeft: 564,
						}}
					>
						{title([72, 58, 42, 36], "left", 564, 4)}
						{text("left", 564, 22, [36, 30, 24], 7)}
					</div>
				</div>
			);
		}

		default:
			return (
				<div style={{ ...centered, backgroundColor: colors.ground }}>
					<div
						style={{
							display: "flex",
							width: 72,
							height: 6,
							borderRadius: 3,
							backgroundColor: colors.mark,
							marginBottom: 36,
						}}
					/>
					{title([84, 68, 54, 42], "center", 1000)}
					{text("center", 840, 22)}
				</div>
			);
	}
}
