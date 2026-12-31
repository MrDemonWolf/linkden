"use client";

import { WALLET_DEFAULTS } from "@linkden/validators/wallet";
import { RefreshCw } from "lucide-react";
import QRCode from "qrcode";
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface PassFieldView {
	key: string;
	label: string;
	value: string;
}

export type PassZone = "header" | "primary" | "secondary" | "auxiliary" | "back";

interface WalletPassPreviewProps {
	backgroundColor?: string;
	foregroundColor?: string;
	labelColor?: string;
	logoUrl?: string;
	iconUrl?: string;
	thumbnailUrl?: string;
	stripUrl?: string;
	organizationName?: string;
	headerFields?: PassFieldView[];
	primaryFields?: PassFieldView[];
	secondaryFields?: PassFieldView[];
	auxiliaryFields?: PassFieldView[];
	backFields?: PassFieldView[];
	qrUrl?: string;
	showQrCode?: boolean;
	highlightedZone?: PassZone | null;
}

const DEFAULT_BG = WALLET_DEFAULTS.backgroundColor;
const DEFAULT_FG = WALLET_DEFAULTS.foregroundColor;
const DEFAULT_LABEL = WALLET_DEFAULTS.labelColor;

// Authentic Wallet passes render in the system font — matching it is the design.
const PASS_FONT =
	'-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif';

// Accept hex (#abc / #aabbcc) or rgb(...) — pass.json uses rgb() but the admin stores hex.
function parseColor(c: string): [number, number, number] {
	if (c.startsWith("rgb")) {
		const [r, g, b] = c.match(/\d+/g) ?? [];
		if (r !== undefined && g !== undefined && b !== undefined) return [+r, +g, +b];
		return [9, 21, 51];
	}
	let h = c.replace("#", "");
	if (h.length === 3)
		h = h
			.split("")
			.map((x) => x + x)
			.join("");
	return [
		parseInt(h.slice(0, 2), 16) || 0,
		parseInt(h.slice(2, 4), 16) || 0,
		parseInt(h.slice(4, 6), 16) || 0,
	];
}
const rgba = (c: string, a: number) => {
	const [r, g, b] = parseColor(c);
	return `rgba(${r}, ${g}, ${b}, ${a})`;
};
// amt > 0 lightens toward white, amt < 0 darkens toward black.
const mix = (c: string, amt: number) => {
	const [r, g, b] = parseColor(c);
	const t = amt > 0 ? 255 : 0;
	const p = Math.abs(amt);
	return `rgb(${Math.round(r + (t - r) * p)}, ${Math.round(g + (t - g) * p)}, ${Math.round(b + (t - b) * p)})`;
};
const luminance = (c: string) => {
	const [r, g, b] = parseColor(c);
	return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

/** A field with no text keeps its place here, so a template shows its layout. The pass leaves it out. */
const textOf = (value: string) => (value.trim() === "" ? "—" : value);

/**
 * Both sides of the pass, one at a time, with the button that turns it over below
 * the card. Its words stay ordinary text, so it is a group and never one image.
 */
export function WalletPassPreview(props: WalletPassPreviewProps) {
	const [isBack, setIsBack] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const hasFlipped = useRef(false);
	// Each side has its own button, so focus moves on to the one that replaced it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once the other side is on screen
	useEffect(() => {
		if (hasFlipped.current) button.current?.focus();
	}, [isBack]);
	const card = useRef<HTMLDivElement>(null);
	/** The back is at least as tall as the front, as the two sides of one card are. */
	const [frontHeight, setFrontHeight] = useState<number>();

	const shown = isBack
		? props.backFields
		: [
				...(props.headerFields ?? []),
				...(props.primaryFields ?? []),
				...(props.secondaryFields ?? []),
				...(props.auxiliaryFields ?? []),
			];

	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, and this is a picture of a pass
		<div role="group" aria-label="Wallet pass preview" className="space-y-3">
			<PassSide {...props} isBack={isBack} card={card} frontHeight={frontHeight} />
			{shown?.some((field) => field.value.trim() === "") && (
				<p className="text-center text-helper text-muted-foreground">
					A field that shows "—" has no text yet. It's left off the pass.
				</p>
			)}
			{(isBack || !!props.backFields?.length) && (
				<div className="flex justify-center">
					<Button
						key={isBack ? "front" : "back"}
						ref={button}
						variant="outline"
						size="sm"
						onClick={() => {
							hasFlipped.current = true;
							if (!isBack) setFrontHeight(card.current?.offsetHeight);
							setIsBack(!isBack);
						}}
					>
						<RefreshCw aria-hidden="true" />
						{isBack ? "Front of the pass" : "Back of the pass"}
					</Button>
				</div>
			)}
		</div>
	);
}

function PassSide({
	isBack,
	card,
	frontHeight,
	backgroundColor,
	foregroundColor,
	labelColor,
	logoUrl,
	thumbnailUrl,
	stripUrl,
	organizationName,
	headerFields = [],
	primaryFields = [],
	secondaryFields = [],
	auxiliaryFields = [],
	backFields = [],
	qrUrl,
	showQrCode = true,
	highlightedZone,
}: WalletPassPreviewProps & {
	isBack: boolean;
	card: RefObject<HTMLDivElement | null>;
	frontHeight: number | undefined;
}) {
	const bg = backgroundColor || DEFAULT_BG;
	const fg = foregroundColor || DEFAULT_FG;
	const label = labelColor || DEFAULT_LABEL;
	const isDark = luminance(bg) < 0.55;

	const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

	useEffect(() => {
		if (!qrUrl) {
			setQrDataUrl(null);
			return;
		}
		// An answer for an older address, or after the preview has gone, is dropped.
		let isCurrent = true;
		QRCode.toDataURL(qrUrl, {
			width: 240,
			margin: 0,
			color: { dark: "#000000", light: "#FFFFFF" },
			errorCorrectionLevel: "M",
		})
			.then((url) => isCurrent && setQrDataUrl(url))
			.catch(() => isCurrent && setQrDataUrl(null));
		return () => {
			isCurrent = false;
		};
	}, [qrUrl]);

	// Layered card surface: crown highlight + diagonal gradient, dot-grain texture, edge lift.
	const cardStyle: CSSProperties = {
		fontFamily: PASS_FONT,
		WebkitFontSmoothing: "antialiased",
		backgroundImage: `radial-gradient(130% 90% at 50% -15%, ${rgba(fg, 0.12)} 0%, transparent 55%), linear-gradient(158deg, ${mix(bg, 0.1)} 0%, ${bg} 44%, ${mix(bg, isDark ? -0.16 : -0.08)} 100%)`,
		color: fg,
		boxShadow: `inset 0 1px 0 ${rgba(fg, 0.16)}, inset 0 0 0 1px ${rgba(fg, 0.05)}, var(--shadow-overlay)`,
	};
	const texture: CSSProperties = {
		backgroundImage: `radial-gradient(${rgba(fg, 0.05)} 0.5px, transparent 0.6px)`,
		backgroundSize: "7px 7px",
	};

	// The card clips its overflow and the ring sits outside its box, so each zone's
	// gutter is margin, not padding. The strip zone fills its image: its ring goes inside.
	const zoneRing = (zone: PassZone, shape = "outline-offset-4 rounded-md") =>
		`outline-2 transition-colors ${shape} ${
			highlightedZone === zone ? "outline-cyan-400/60" : "outline-transparent"
		}`;

	const microLabel = "text-[10px] font-semibold uppercase tracking-[0.08em]";

	if (isBack) {
		return (
			<div
				className="relative overflow-hidden rounded-[20px]"
				style={{ ...cardStyle, minHeight: frontHeight }}
			>
				<div className="pointer-events-none absolute inset-0" style={texture} />
				{organizationName?.trim() && (
					<div className="relative px-5 pt-5">
						<span className="text-[12px] font-semibold tracking-tight wrap-anywhere">
							{organizationName}
						</span>
					</div>
				)}
				<div className={`relative mx-4 mt-3 mb-4 px-1 ${zoneRing("back")}`}>
					{backFields.length === 0 && <p className="text-[12px]">No fields yet.</p>}
					{backFields.map((f) => (
						<div
							key={f.key}
							className="mb-2.5 border-b pb-2.5 last:mb-0 last:border-0 last:pb-0"
							style={{ borderColor: rgba(fg, 0.08) }}
						>
							<p className={microLabel} style={{ color: label }}>
								{f.label}
							</p>
							<p
								className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-snug"
								style={{ color: fg }}
							>
								{textOf(f.value)}
							</p>
						</div>
					))}
				</div>
			</div>
		);
	}

	const stripMode = !!stripUrl;

	/**
	 * The organization and the third row (role, email), stacked business-card style. The signed
	 * pass has no name on it while the setting is empty: only notifications then say LinkDen.
	 * On the pass it is the logo text: as typed, in the color of the values.
	 */
	const organization = organizationName?.trim() && (
		<p
			className="mb-1 text-[12px] font-semibold tracking-tight wrap-anywhere"
			style={{ color: fg }}
		>
			{organizationName}
		</p>
	);
	const thirdRow = auxiliaryFields.length > 0 && (
		<div className={`mt-2 space-y-1 ${zoneRing("auxiliary")}`}>
			{auxiliaryFields.map((f) => (
				<div key={f.key}>
					<p className={`${microLabel} wrap-anywhere`} style={{ color: label }}>
						{f.label}
					</p>
					<p className="text-[12px] font-medium wrap-anywhere" style={{ color: fg }}>
						{textOf(f.value)}
					</p>
				</div>
			))}
		</div>
	);
	/** With or without a strip: the pass has no thumbnail until one is uploaded. */
	const thumbnail = thumbnailUrl ? (
		<img
			src={thumbnailUrl}
			alt="Thumbnail"
			className="h-[64px] w-[64px] shrink-0 rounded-2xl object-cover"
			style={{
				boxShadow: `0 4px 12px rgba(0,0,0,0.3), inset 0 0 0 1px ${rgba(fg, 0.12)}`,
			}}
		/>
	) : (
		<div
			aria-hidden="true"
			data-slot="thumbnail-empty"
			className="h-[64px] w-[64px] shrink-0 rounded-2xl"
			style={{
				backgroundColor: rgba(fg, 0.06),
				boxShadow: `inset 0 0 0 1px ${rgba(fg, 0.14)}`,
			}}
		/>
	);

	return (
		<div ref={card} className="relative overflow-hidden rounded-[20px]" style={cardStyle}>
			<div className="pointer-events-none absolute inset-0" style={texture} />

			{/* Header — logo chip (left) + header fields (right); stays visible when collapsed */}
			<div
				className={`relative mx-5 mt-5 flex items-start justify-between gap-3 ${zoneRing("header")}`}
			>
				{logoUrl ? (
					<img
						src={logoUrl}
						alt={organizationName?.trim() ? `${organizationName.trim()} logo` : "Logo"}
						className="h-[26px] w-auto max-w-[110px] shrink-0 object-contain"
					/>
				) : (
					<div
						aria-hidden="true"
						className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[8px] text-[11px] font-bold"
						style={{
							backgroundColor: rgba(label, 0.18),
							color: label,
							boxShadow: `inset 0 0 0 1px ${rgba(label, 0.28)}`,
						}}
					>
						{(organizationName?.trim() || "W").charAt(0).toUpperCase()}
					</div>
				)}
				<div className="flex min-w-0 flex-wrap items-start justify-end gap-x-3 gap-y-1">
					{headerFields.slice(0, 3).map((f) => (
						<div key={f.key} className="min-w-0 text-right">
							<p className={`${microLabel} wrap-anywhere`} style={{ color: label }}>
								{f.label}
							</p>
							<p className="text-[12px] font-semibold wrap-anywhere" style={{ color: fg }}>
								{textOf(f.value)}
							</p>
						</div>
					))}
				</div>
			</div>

			{stripMode ? (
				<>
					<div className="relative mx-4 mt-3 min-h-[92px] overflow-hidden rounded-xl">
						<img
							src={stripUrl}
							// biome-ignore lint/a11y/noRedundantAlt: the name of its upload field
							alt="Strip image"
							className="absolute inset-0 h-full w-full object-cover"
						/>
						<div
							className={`relative flex min-h-[92px] items-end px-3 py-2 ${zoneRing("primary", "-outline-offset-2 rounded-[inherit]")}`}
							style={{
								background: "linear-gradient(to top, rgba(0,0,0,0.55), transparent 60%)",
							}}
						>
							{primaryFields[0] && (
								<div className="min-w-0 flex-1">
									<p
										className={`${microLabel} wrap-anywhere`}
										style={{ color: "#fff", textShadow: "0 1px 2px rgba(0,0,0,0.7)" }}
									>
										{primaryFields[0].label}
									</p>
									<p
										className="text-[17px] font-bold leading-tight tracking-tight wrap-anywhere"
										style={{ color: "#fff", textShadow: "0 1px 4px rgba(0,0,0,0.8)" }}
									>
										{textOf(primaryFields[0].value)}
									</p>
								</div>
							)}
						</div>
					</div>
					<div className="relative flex items-start justify-between gap-3 px-5 pt-3">
						<div className="min-w-0 flex-1">
							{organization}
							{thirdRow}
						</div>
						{thumbnail}
					</div>
				</>
			) : (
				<div className="relative flex items-start justify-between gap-3 px-5 pt-4">
					<div className={`min-w-0 flex-1 ${zoneRing("primary")}`}>
						{organization}
						{primaryFields[0] && (
							<>
								<p className={`${microLabel} wrap-anywhere`} style={{ color: label }}>
									{primaryFields[0].label}
								</p>
								<p
									className="text-[19px] font-bold leading-[1.1] tracking-tight wrap-anywhere"
									style={{ color: fg }}
								>
									{textOf(primaryFields[0].value)}
								</p>
							</>
						)}
						{thirdRow}
					</div>
					{thumbnail}
				</div>
			)}

			{/* Secondary fields — PHONE / INTERNET style row */}
			{secondaryFields.length > 0 && (
				<div
					className={`relative mx-5 mt-3 grid gap-x-4 gap-y-2.5 ${zoneRing("secondary")} ${
						secondaryFields.length === 1
							? "grid-cols-1"
							: secondaryFields.length === 2
								? "grid-cols-2"
								: secondaryFields.length === 3
									? "grid-cols-3"
									: "grid-cols-4"
					}`}
				>
					{secondaryFields.map((field) => (
						<div key={field.key} className="min-w-0">
							<p className={`${microLabel} wrap-anywhere`} style={{ color: label }}>
								{field.label}
							</p>
							<p className="mt-0.5 text-[12px] font-medium wrap-anywhere" style={{ color: fg }}>
								{textOf(field.value)}
							</p>
						</div>
					))}
				</div>
			)}

			{/* Barcode — Wallet renders QR on a white tile; preview mirrors it */}
			{showQrCode && (
				<div className="relative mt-4 flex flex-col items-center px-5 pb-5">
					<div
						className="rounded-2xl bg-white p-3"
						style={{
							boxShadow: "0 6px 18px -6px rgba(0,0,0,0.4), inset 0 0 0 1px rgba(0,0,0,0.06)",
						}}
					>
						{qrDataUrl ? (
							<img src={qrDataUrl} alt="QR code for your page" className="h-[104px] w-[104px]" />
						) : (
							<div
								aria-hidden="true"
								className="grid h-[104px] w-[104px] grid-cols-8 grid-rows-8 gap-[1px]"
							>
								{Array.from({ length: 64 }).map((_, i) => (
									<div
										key={i}
										style={{
											backgroundColor: [
												0, 1, 2, 3, 4, 5, 6, 8, 14, 16, 22, 24, 25, 27, 29, 30, 33, 35, 37, 38, 40,
												41, 42, 47, 48, 50, 54, 56, 57, 58, 59, 60, 61, 62, 63,
											].includes(i)
												? "#000"
												: "#fff",
										}}
									/>
								))}
							</div>
						)}
					</div>
				</div>
			)}

			{!showQrCode && <div className="pb-5" />}
		</div>
	);
}
