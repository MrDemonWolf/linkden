import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ImageResponse } from "next/og";

export const CARD_SIZE = { width: 1200, height: 630 };

export interface Card {
	title: string;
	description: string;
	/** Docs section above the title. The home card has none. */
	section?: string;
}

const NAVY = "#0A1633";
const DEEP_BLUE = "#0D4D8C";
const SKY = "#3AAEE3";
const FROST = "#90DDFC";
const ICE = "#EFF7FF";
const MUTED = "#A9BFD9";
const LINE = "#C6D9EC";

const TEXT_WIDTH = 660;
/** What is left between the logo and a three-line description. */
const TITLE_HEIGHT = 205;
const TITLE_LEADING = 1.08;

/** Rough Montserrat 800 advance widths in em, rounded up so that a guess never overflows. */
function textWidth(text: string): number {
	let em = 0;
	for (const char of text)
		em += /[ilj.,:;'!|]/.test(char)
			? 0.35
			: /[mwMWQO&@%]/.test(char)
				? 1.02
				: /[A-Z0-9]/.test(char)
					? 0.8
					: 0.67;
	return em;
}

function countLines(text: string, size: number): number {
	let lines = 1;
	let used = 0;
	for (const word of text.split(/\s+/)) {
		const width = textWidth(word) * size;
		if (width > TEXT_WIDTH) return Number.POSITIVE_INFINITY;
		const next = used ? used + 0.3 * size + width : width;
		if (next > TEXT_WIDTH) {
			lines += 1;
			used = width;
		} else used = next;
	}
	return lines;
}

/** Largest step whose wrapped title fits. The last step is also clamped, whatever the title. */
export function titleSize(title: string): number {
	const steps = [84, 72, 60, 50, 42];
	return steps.find((size) => countLines(title, size) * size * TITLE_LEADING <= TITLE_HEIGHT) ?? 42;
}

/** Three lines of supporting text hold about 130 characters. Longer text ends on a whole word. */
export function shorten(text: string, max = 125): string {
	if (text.length <= max) return text;
	return `${text.slice(0, text.lastIndexOf(" ", max)).replace(/[\s,.;:]+$/, "")}…`;
}

type Shape = [width: number, height: number, color: string, radius: number];

const PROFILE: Shape[] = [
	[76, 76, SKY, 38],
	[120, 18, NAVY, 9],
	[156, 12, LINE, 6],
	[184, 44, DEEP_BLUE, 12],
	[184, 44, FROST, 12],
	[184, 44, FROST, 12],
];
const ARTICLE: Shape[] = [
	[128, 20, NAVY, 10],
	[184, 12, LINE, 6],
	[184, 12, LINE, 6],
	[120, 12, LINE, 6],
	[184, 84, FROST, 12],
	[184, 12, LINE, 6],
	[156, 12, LINE, 6],
	[184, 12, LINE, 6],
	[96, 12, LINE, 6],
];

/** The page in the doorway: a profile page for the home card, an article for the docs. */
function Sheet({ article }: { article: boolean }) {
	return (
		<div
			style={{
				position: "absolute",
				left: 62,
				top: 150,
				width: 236,
				height: 370,
				display: "flex",
				flexDirection: "column",
				alignItems: article ? "flex-start" : "center",
				gap: 16,
				padding: "30px 26px",
				borderRadius: "22px 22px 0 0",
				background: ICE,
			}}
		>
			{(article ? ARTICLE : PROFILE).map(([width, height, background, borderRadius], index) => (
				<div key={index} style={{ width, height, background, borderRadius }} />
			))}
		</div>
	);
}

function CardLayout({ card, mark }: { card: Card; mark: string }) {
	const size = titleSize(card.title);
	return (
		<div
			style={{
				position: "relative",
				display: "flex",
				width: "100%",
				height: "100%",
				background: NAVY,
				color: ICE,
				fontFamily: "Roboto",
			}}
		>
			<div
				style={{
					position: "absolute",
					right: 60,
					bottom: 0,
					width: 360,
					height: 520,
					display: "flex",
					borderRadius: "180px 180px 0 0",
					background: DEEP_BLUE,
				}}
			>
				<div
					style={{
						position: "absolute",
						left: 18,
						top: 18,
						width: 324,
						height: 502,
						borderRadius: "162px 162px 0 0",
						background: SKY,
					}}
				/>
				<Sheet article={card.section !== undefined} />
			</div>
			<div
				style={{
					display: "flex",
					flexDirection: "column",
					justifyContent: "space-between",
					width: 72 + TEXT_WIDTH,
					padding: "60px 0 64px 72px",
				}}
			>
				<div style={{ display: "flex", alignItems: "center", gap: 18 }}>
					<img src={mark} alt="" width={64} height={64} />
					<div style={{ fontFamily: "Montserrat", fontSize: 38, letterSpacing: "-0.025em" }}>
						LinkDen
					</div>
				</div>
				<div style={{ display: "flex", flexDirection: "column" }}>
					{card.section ? (
						<div style={{ marginBottom: 14, color: SKY, fontSize: 28, fontWeight: 500 }}>
							{card.section}
						</div>
					) : null}
					<div
						style={{
							display: "block",
							lineClamp: Math.floor(TITLE_HEIGHT / (size * TITLE_LEADING)),
							wordBreak: "break-word",
							color: "#FFFFFF",
							fontFamily: "Montserrat",
							fontSize: size,
							letterSpacing: "-0.03em",
							lineHeight: TITLE_LEADING,
						}}
					>
						{card.title}
					</div>
					{card.description ? (
						<div
							style={{
								display: "block",
								lineClamp: 3,
								marginTop: 22,
								maxWidth: 640,
								color: MUTED,
								fontSize: 30,
								lineHeight: 1.35,
							}}
						>
							{shorten(card.description)}
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
}

const read = (relative: string) => readFile(fileURLToPath(new URL(relative, import.meta.url)));

/** Loads the site's current mark and the bundled fonts once, then draws any number of cards. */
export async function createCardRenderer() {
	const [mark, montserrat, roboto, robotoMedium] = await Promise.all([
		read("../../../../packages/ui/brand/app-icon-rounded.svg"),
		read("./fonts/montserrat-800.ttf"),
		read("./fonts/roboto-400.ttf"),
		read("./fonts/roboto-500.ttf"),
	]);
	const markUrl = `data:image/svg+xml;base64,${mark.toString("base64")}`;

	return async (card: Card): Promise<Uint8Array> => {
		// next/og downloads a font or emoji for any character the bundled files lack, and draws an
		// empty box if that fails. Refuse the request and fail the build instead.
		const realFetch = globalThis.fetch;
		let blocked = false;
		globalThis.fetch = Object.assign(
			async (...args: Parameters<typeof fetch>) => {
				const url = args[0] instanceof Request ? args[0].url : String(args[0]);
				if (url.startsWith("data:")) return realFetch(...args);
				blocked = true;
				throw new Error("Share cards are drawn offline");
			},
			{ preconnect: () => {} },
		);
		try {
			const image = new ImageResponse(<CardLayout card={card} mark={markUrl} />, {
				...CARD_SIZE,
				fonts: [
					{ name: "Roboto", data: roboto, weight: 400, style: "normal" },
					{ name: "Roboto", data: robotoMedium, weight: 500, style: "normal" },
					{ name: "Montserrat", data: montserrat, weight: 800, style: "normal" },
				],
			});
			// A missing letter draws an empty box; a missing emoji makes arrayBuffer() throw.
			const bytes = await image.arrayBuffer().catch((error: unknown) => {
				if (!blocked) throw error;
			});
			if (blocked || !bytes)
				throw new Error(
					`Share card "${card.title}": the title, section or description has a character outside the bundled Latin fonts`,
				);
			return new Uint8Array(bytes);
		} finally {
			globalThis.fetch = realFetch;
		}
	};
}
