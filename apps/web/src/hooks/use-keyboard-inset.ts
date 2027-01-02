"use client";

import { useEffect } from "react";

/** Toolbars come and go in smaller steps than this; a keyboard is taller. */
const KEYBOARD_MIN = 120;
/** With less than this between the header and the save surface, it stops floating. */
const TIGHT_SPACE = 160;
const EDGE = 8;
/**
 * A tap on Save first takes focus from the field. If the layout moved at that
 * moment, the button would slide away before the tap lands.
 */
const BLUR_DELAY_MS = 150;

const NOT_TYPED = new Set([
	"button",
	"checkbox",
	"color",
	"file",
	"hidden",
	"image",
	"radio",
	"range",
	"reset",
	"submit",
]);

function isTextField(element: Element | null): element is HTMLElement {
	if (element instanceof HTMLInputElement) {
		return !NOT_TYPED.has(element.type) && !element.readOnly && !element.disabled;
	}
	if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
	return element instanceof HTMLElement && element.isContentEditable === true;
}

const DIALOG = ':is([role="dialog"], [role="alertdialog"])';

/** The open sheet's footer, else the page's save bar. */
function saveSurface(): HTMLElement | null {
	const inDialog = document.querySelectorAll<HTMLElement>(`${DIALOG} [data-save-surface]`);
	return inDialog[inDialog.length - 1] ?? document.querySelector("[data-save-surface]");
}

/** Height taken above `inside`: the sheet's title row, or the page's sticky header. */
export function headerHeight(inside: HTMLElement): number {
	const dialog = inside.closest<HTMLElement>(DIALOG);
	if (dialog) {
		const title = dialog.querySelector<HTMLElement>("h2");
		let row = title;
		while (row?.parentElement && row.parentElement !== dialog) {
			if (row.parentElement.contains(inside)) break;
			row = row.parentElement;
		}
		return row
			? Math.max(0, row.getBoundingClientRect().bottom - dialog.getBoundingClientRect().top)
			: 0;
	}
	for (const header of document.querySelectorAll<HTMLElement>("header")) {
		if (["sticky", "fixed"].includes(getComputedStyle(header).position)) {
			return header.offsetHeight;
		}
	}
	return 0;
}

function start(viewport: VisualViewport): () => void {
	const root = document.documentElement;
	let tallest = { width: window.innerWidth, height: window.innerHeight };
	let blurTimer: ReturnType<typeof setTimeout> | undefined;
	let frame = 0;
	let lastHeight = viewport.height;

	const isTight = () => {
		const surface = saveSurface();
		if (!surface) return false;
		const room = surface.closest(DIALOG) ? viewport.height - EDGE : viewport.height;
		return room - headerHeight(surface) - surface.offsetHeight - EDGE < TIGHT_SPACE;
	};

	/** Brings the focused field out from under the save surface once the layout has settled. */
	const showField = () => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			const field = document.activeElement;
			if (!isTextField(field)) return;
			const dialog = field.closest(DIALOG);
			const surface = saveSurface();
			const isMine = surface?.closest(DIALOG) === dialog;
			const top =
				Math.max(
					viewport.offsetTop,
					(dialog?.getBoundingClientRect().top ?? 0) + headerHeight(field),
				) + EDGE;
			const bottom =
				Math.min(
					viewport.offsetTop + viewport.height,
					(isMine && surface?.getBoundingClientRect().top) || Number.POSITIVE_INFINITY,
				) - EDGE;
			// With its label and error, when they fit.
			const whole = field.closest('[data-slot="form-field"]') ?? field;
			const target = whole.getBoundingClientRect().height > bottom - top ? field : whole;
			const box = target.getBoundingClientRect();
			if (box.top >= top && box.bottom <= bottom) return;
			// A field taller than the space keeps the line with the cursor where it is.
			target.scrollIntoView({ block: box.height > bottom - top ? "nearest" : "center" });
		});
	};

	/** Whether any of the focused field was on screen while `height` was visible. */
	const wasInView = (height: number) => {
		const box = document.activeElement?.getBoundingClientRect();
		return !!box && box.bottom > viewport.offsetTop && box.top < viewport.offsetTop + height;
	};

	const measure = () => {
		const { innerWidth, innerHeight } = window;
		if (innerWidth !== tallest.width) tallest = { width: innerWidth, height: innerHeight };
		tallest.height = Math.max(tallest.height, innerHeight);

		const covered = Math.round(innerHeight - viewport.height - viewport.offsetTop);
		const isZoomed = viewport.scale > 1.01;
		const inset = isZoomed || covered < KEYBOARD_MIN ? 0 : covered;
		// Android shrinks the page itself, so there is nothing to lift.
		const shrunk =
			tallest.height - innerHeight >= KEYBOARD_MIN &&
			window.matchMedia("(pointer: coarse)").matches;
		const open = (inset > 0 || shrunk) && isTextField(document.activeElement);
		const wasOpen = root.hasAttribute("data-keyboard");
		const wasTight = root.hasAttribute("data-keyboard-tight");

		root.style.setProperty("--keyboard-inset", `${inset}px`);
		root.toggleAttribute("data-keyboard", open);
		const tight = open && isTight();
		root.toggleAttribute("data-keyboard-tight", tight);
		if (open !== wasOpen) watchSurfaces(open);
		// A keyboard that grows, such as from letters to emoji, can cover a field that was in
		// view. One the person scrolled away stays away.
		const isCovered = !isZoomed && viewport.height < lastHeight && wasInView(lastHeight);
		lastHeight = viewport.height;
		if (open && (!wasOpen || (tight && !wasTight) || isCovered)) showField();
	};

	// While the keyboard is open the save bar can arrive, wrap or leave.
	const sizes =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver(() => {
					measure();
					// A bar that grew may now cover the field.
					if (root.hasAttribute("data-keyboard")) showField();
				});
	const watched = new Set<Element>();
	const watchSizes = () => {
		const surfaces = new Set<Element>(document.querySelectorAll("[data-save-surface]"));
		let changed = false;
		for (const old of watched) {
			if (surfaces.has(old)) continue;
			sizes?.unobserve(old);
			watched.delete(old);
			changed = true;
		}
		for (const surface of surfaces) {
			if (watched.has(surface)) continue;
			watched.add(surface);
			sizes?.observe(surface);
			changed = true;
		}
		return changed;
	};
	const arrivals = new MutationObserver(() => {
		if (watchSizes()) measure();
	});
	function watchSurfaces(on: boolean) {
		if (on) {
			watchSizes();
			arrivals.observe(document.body, { childList: true, subtree: true });
			return;
		}
		arrivals.disconnect();
		sizes?.disconnect();
		watched.clear();
	}

	const onFocusIn = () => {
		clearTimeout(blurTimer);
		if (isTextField(document.activeElement)) {
			measure();
			if (root.hasAttribute("data-keyboard")) showField();
		} else blurTimer = setTimeout(measure, BLUR_DELAY_MS);
	};
	const onFocusOut = () => {
		clearTimeout(blurTimer);
		blurTimer = setTimeout(measure, BLUR_DELAY_MS);
	};
	/** Safari ignores scroll-margin on Tab. On keyup, not focusin: nothing may move under a mouse press. */
	const onKeyUp = (event: KeyboardEvent) => {
		// Ctrl+Tab comes from another browser tab. With the keyboard open, showField has done it.
		if (event.key !== "Tab" || event.ctrlKey || root.hasAttribute("data-keyboard")) return;
		const field = document.activeElement;
		const bar = saveSurface();
		// A dialog's field is never under the page's bar: the dialog lies over it.
		if (!isTextField(field) || !bar || bar.closest(DIALOG) !== field.closest(DIALOG)) return;
		const { bottom, height } = field.getBoundingClientRect();
		if (bottom <= bar.getBoundingClientRect().top || height > window.innerHeight) return;
		field.scrollIntoView?.({ block: "nearest" });
	};

	viewport.addEventListener("resize", measure);
	viewport.addEventListener("scroll", measure);
	window.addEventListener("resize", measure);
	document.addEventListener("focusin", onFocusIn);
	document.addEventListener("focusout", onFocusOut);
	document.addEventListener("keyup", onKeyUp);
	measure();

	return () => {
		viewport.removeEventListener("resize", measure);
		viewport.removeEventListener("scroll", measure);
		window.removeEventListener("resize", measure);
		document.removeEventListener("focusin", onFocusIn);
		document.removeEventListener("focusout", onFocusOut);
		document.removeEventListener("keyup", onKeyUp);
		clearTimeout(blurTimer);
		cancelAnimationFrame(frame);
		watchSurfaces(false);
		root.style.removeProperty("--keyboard-inset");
		root.removeAttribute("data-keyboard");
		root.removeAttribute("data-keyboard-tight");
	};
}

let users = 0;
let stop: (() => void) | null = null;

/**
 * Tells the stylesheet about the on-screen keyboard: `--keyboard-inset`,
 * `data-keyboard` and `data-keyboard-tight` on `<html>` (index.css uses them).
 * Several components may call it. They share one set of listeners, and the marks
 * go with the last of them.
 */
export function useKeyboardInset(): void {
	useEffect(() => {
		const { visualViewport } = window;
		if (!visualViewport) return;
		users += 1;
		stop ??= start(visualViewport);
		return () => {
			users -= 1;
			if (users > 0) return;
			stop?.();
			stop = null;
		};
	}, []);
}
