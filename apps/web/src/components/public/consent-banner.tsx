import { type RefObject, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ESSENTIAL_ONLY, hasConsent, readStoredConsent, saveConsent } from "./consent-store";
import { palette } from "./page-colors";
import { english } from "./page-direction";
import { type PrivacyNotice, PrivacyNoticeLink } from "./privacy-notice";

export interface ConsentBannerProps {
	/** The owner's own banner text, or null for the standard one. */
	text: string | null;
	privacy: PrivacyNotice | null;
	/** The page's language, for the owner's text. */
	lang?: string;
	/** Presses on "Cookie settings" so far: each new one opens the choices. */
	openRequests: number;
	openerRef: RefObject<HTMLElement | null>;
}

const GAP = 8; // The 2px outline and its 2px offset, with air.

/**
 * Browsers count a control under a fixed box as visible and don't scroll to it.
 * Moves the page until what has focus is clear of the banner.
 */
function keepFocusClear(banner: HTMLElement) {
	const target = document.activeElement as HTMLElement | null;
	// Dialogs, menus and the banner itself are outside .ld-page. While a pointer is down nothing may move.
	if (!target?.closest(".ld-page")) return;
	if (!target.matches(":focus-visible") || target.matches(":active")) return;
	const edge = banner.getBoundingClientRect();
	const box = target.getBoundingClientRect();
	// No height: hidden while the on-screen keyboard is open.
	if (!edge.height || box.top >= window.innerHeight) return;
	const under = box.bottom + GAP - edge.top;
	let by = under > 0 ? under : Math.min(0, Math.max(box.top - GAP, under));
	if (target.tabIndex < 0) {
		// A box that a script focuses (the page, a thank-you text): its start stays in view.
		by = Math.max(0, Math.min(under, box.top - GAP));
	} else if (under > 0 && box.height + 2 * GAP > edge.top) {
		// Taller than the room: its end is clear, but never at the cost of its title.
		const title = target.querySelector("[data-ld-print-url]");
		if (title) by = Math.min(under, title.getBoundingClientRect().top - GAP);
	}
	if (by) window.scrollBy({ top: by, behavior: "instant" });
}

/** Keeps the page clear of the fixed banner while it shows (WCAG 2.4.11). */
function useReserveBannerSpace(ref: RefObject<HTMLElement | null>, visible: boolean) {
	useEffect(() => {
		const el = ref.current;
		if (!visible || !el) return;
		const root = document.documentElement;
		const apply = () => {
			const h = `${Math.ceil(el.getBoundingClientRect().height)}px`;
			root.style.setProperty("--ld-consent-h", h);
			root.style.scrollPaddingBottom = h;
			keepFocusClear(el);
		};
		apply();
		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(apply) : null;
		ro?.observe(el);
		let frame = 0;
		const onFocus = () => {
			cancelAnimationFrame(frame);
			// The browser scrolls after the event.
			frame = requestAnimationFrame(() => keepFocusClear(el));
		};
		document.addEventListener("focusin", onFocus);
		return () => {
			document.removeEventListener("focusin", onFocus);
			cancelAnimationFrame(frame);
			ro?.disconnect();
			root.style.removeProperty("--ld-consent-h");
			root.style.scrollPaddingBottom = "";
		};
	}, [ref, visible]);
}

const rowClass = "flex min-h-11 items-center gap-2 py-1 text-small md:pointer-fine:min-h-6";
// Accept and reject carry the same visual weight (same fill, size and
// padding) so neither is the "default" a visitor is nudged towards.
// Forced colours drops the fill, so an edge shows these are buttons.
const choiceBtnClass =
	"min-h-[44px] rounded-md px-[min(1rem,5vw)] py-[6px] text-small font-medium forced-colors:border underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";
const choiceBtnStyle: React.CSSProperties = {
	border: `1px solid ${palette.primaryEdge}`,
	backgroundColor: palette.primary,
	color: palette.onPrimary,
	outlineColor: palette.bannerFocus,
};
const checkboxStyle: React.CSSProperties = {
	accentColor: palette.primary,
	outlineColor: palette.bannerCheckFocus,
};
/** A line at the box's lower edge while more text lies below: the card's color, which scrolls with the text, covers it at the end. Forced colours drops gradients, so a plain border stands in. */
const moreBelowStyle: React.CSSProperties = {
	backgroundImage: `linear-gradient(${palette.card}, ${palette.card}), linear-gradient(${palette.fieldEdge}, ${palette.fieldEdge})`,
	backgroundPosition: "bottom",
	backgroundSize: "100% 2px, 100% 1px",
	backgroundRepeat: "no-repeat",
	backgroundAttachment: "local, scroll",
};
const mutedText: React.CSSProperties = { color: palette.mutedFg };

export function ConsentBanner({
	text,
	privacy,
	lang,
	openRequests,
	openerRef,
}: ConsentBannerProps) {
	// Ask when nothing current is stored: first visit, an expired choice, or
	// one recorded under an older consent version.
	const [visible, setVisible] = useState(() => !readStoredConsent()?.current);
	const [showPreferences, setShowPreferences] = useState(false);
	const [functional, setFunctional] = useState(hasConsent);
	const sectionRef = useRef<HTMLElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	// "Cookie settings" opened it; focus goes back there on close.
	const byButton = useRef(false);

	const open = useEffectEvent(() => {
		// The choice that counts now: an older one shows as not given.
		setFunctional(hasConsent());
		byButton.current = true;
		setShowPreferences(true);
		setVisible(true);
	});
	useEffect(() => {
		if (openRequests === 0) return;
		open();
		const frame = requestAnimationFrame(() => sectionRef.current?.focus());
		return () => cancelAnimationFrame(frame);
	}, [openRequests]);

	const close = useCallback(() => {
		// Closing unmounts whatever had focus inside: hand it to something that stays.
		if (sectionRef.current?.contains(document.activeElement)) {
			const target = byButton.current ? openerRef.current : document.getElementById("main-content");
			target?.focus({ preventScroll: true });
		}
		byButton.current = false;
		setVisible(false);
		setShowPreferences(false);
	}, [openerRef]);

	// Escape hides the banner for this page view without recording a choice
	// (nothing is granted) — a way out when it covers what has focus.
	useEffect(() => {
		if (!visible) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			// Leave Escape to an open dialog or menu.
			if (document.querySelector('[role="dialog"], [role="menu"]')) return;
			close();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [visible, close]);

	useReserveBannerSpace(sectionRef, visible);

	if (!visible) return null;

	const answer = (allowed: boolean) => {
		setFunctional(allowed);
		saveConsent({ functional: allowed });
		close();
	};

	const togglePreferences = (button: HTMLElement) => {
		flushSync(() => setShowPreferences(!showPreferences));
		// In a banner that scrolls (large text), bring what opened into view under its button.
		const box = scrollRef.current;
		if (box && !showPreferences)
			box.scrollTop += button.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
	};

	// A non-modal <section> (implicit role="region"), not role="dialog": the banner
	// must not trap focus or block the page — visitors can ignore it and keep using
	// the links, and a dialog's focus trap would be a keyboard/screen-reader snare.
	// z-40: under every dialog (z-50), also when the banner arrives after one opened.
	return (
		<section
			ref={sectionRef}
			tabIndex={-1}
			lang="en"
			aria-label="Cookie consent"
			data-ld-print="hide"
			className={`@container/consent fixed inset-x-0 bottom-0 z-40 flex flex-col border-t shadow-lg [overflow-wrap:anywhere] focus:outline-2 focus:-outline-offset-2 focus:outline-solid [html[data-keyboard]_&]:hidden ${showPreferences ? "max-h-[70dvh]" : "max-h-[50dvh]"}`}
			style={{
				backgroundColor: palette.card,
				borderColor: palette.border,
				color: palette.cardFg,
				outlineColor: palette.bannerFocus,
			}}
		>
			<div className="mx-auto flex min-h-0 w-full max-w-[calc(48rem+min(2rem,10vw))] flex-col @min-[40rem]/consent:flex-row @min-[40rem]/consent:gap-x-6">
				<div
					ref={scrollRef}
					className="min-h-0 min-w-0 overflow-y-auto overscroll-contain px-[min(1rem,5vw)] pt-[8px] pb-[4px] @max-[40rem]/consent:forced-colors:border-b @min-[40rem]/consent:flex-1 @min-[40rem]/consent:pe-0 @min-[40rem]/consent:pb-[max(8px,env(safe-area-inset-bottom))]"
					style={moreBelowStyle}
				>
					<p className="text-small" style={mutedText}>
						{text ? (
							<span lang={lang} dir="auto">
								{text}
							</span>
						) : (
							<span {...english}>
								Embedded videos and music may use third-party cookies. Choose whether to load
								embedded media. LinkDen does not track profile views or button clicks.
							</span>
						)}
					</p>
					<div className="mt-[4px] flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
						{privacy && (
							<PrivacyNoticeLink
								notice={privacy}
								className="inline-flex min-h-[44px] items-center text-small underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 md:pointer-fine:min-h-6"
								style={{ color: palette.primaryInk, outlineColor: palette.bannerFocus }}
							>
								Privacy Policy
							</PrivacyNoticeLink>
						)}
						<button
							type="button"
							onClick={(e) => togglePreferences(e.currentTarget)}
							aria-expanded={showPreferences}
							className="min-h-[44px] rounded-md border px-[min(1rem,5vw)] py-[6px] text-small font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
							style={{
								// The edge is all that shows this is a button: 3:1 on the banner.
								borderColor: palette.fieldEdge,
								color: palette.cardFg,
								outlineColor: palette.bannerFocus,
							}}
						>
							{showPreferences ? "Hide preferences" : "Manage preferences"}
						</button>
						{/* Right after its button, so the next Tab lands in it. */}
						{showPreferences && (
							<div
								className="w-full space-y-2 rounded-lg border p-[min(0.75rem,3.75vw)]"
								style={{ backgroundColor: palette.muted, borderColor: palette.border }}
							>
								{/* Essential — always on */}
								<label className={rowClass}>
									<input
										type="checkbox"
										checked={ESSENTIAL_ONLY.essential}
										disabled
										className="h-4 w-4 shrink-0 rounded"
										style={checkboxStyle}
									/>
									<span dir="ltr" className="min-w-0">
										<span className="font-medium">Essential</span>{" "}
										<span className="text-small" style={mutedText}>
											— Required for authentication and core features
										</span>
									</span>
								</label>
								<label className={rowClass}>
									<input
										type="checkbox"
										checked={functional}
										onChange={(e) => setFunctional(e.target.checked)}
										className="h-4 w-4 shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2"
										style={checkboxStyle}
									/>
									<span dir="ltr" className="min-w-0">
										<span className="font-medium">Embedded media</span>{" "}
										<span className="text-small" style={mutedText}>
											— Loads videos and music from third parties (YouTube, Spotify…)
										</span>
									</span>
								</label>
							</div>
						)}
						{showPreferences && (
							<button
								type="button"
								onClick={() => answer(functional)}
								className="min-h-[44px] rounded-md border px-[min(1rem,5vw)] py-[6px] text-small font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
								style={{
									color: palette.choiceInk,
									borderColor: palette.choiceEdge,
									backgroundColor: palette.choiceFill,
									outlineColor: palette.bannerFocus,
								}}
							>
								Accept selected
							</button>
						)}
					</div>
				</div>
				{/* The two choices stay in view while the text above scrolls. Side by side, or stacked: neither stands alone. */}
				<div className="grid shrink-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-[8px] px-[min(1rem,5vw)] pt-[4px] pb-[max(8px,env(safe-area-inset-bottom))] @min-[40rem]/consent:w-[19rem] @min-[40rem]/consent:self-end @min-[40rem]/consent:ps-0">
					{/* Also the withdrawal path: it overwrites any earlier grant. */}
					<button
						type="button"
						onClick={() => answer(false)}
						className={choiceBtnClass}
						style={choiceBtnStyle}
					>
						Essential only
					</button>
					<button
						type="button"
						onClick={() => answer(true)}
						className={choiceBtnClass}
						style={choiceBtnStyle}
					>
						Accept all
					</button>
				</div>
			</div>
		</section>
	);
}
