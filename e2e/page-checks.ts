import { expect, type Locator, type Page, test } from "@playwright/test";

/** The engine the page runs in: chromium, webkit or firefox. */
const engineOf = (page: Page) => page.context().browser()?.browserType().name();

/** Moves focus to the next link, button or field. In Safari's engine, Tab alone stops at fields only. */
export const pressTab = (page: Page) =>
	page.keyboard.press(engineOf(page) === "webkit" ? "Alt+Tab" : "Tab");

/** Waits for two frames: the page moves a frame after the browser has. */
export const twoFrames = (page: Page) =>
	page.evaluate(
		() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
	);

/** A press takes time: what leaving the field changes is drawn before the release. */
export async function slowPress(page: Page, button: Locator) {
	await button.hover();
	await page.mouse.down();
	await twoFrames(page);
	await page.mouse.up();
}

/** Tabs on until the element has focus. */
export async function tabTo(page: Page, target: Locator) {
	const isThere = () => target.evaluate((element) => element === document.activeElement);
	for (let i = 0; i < 10 && !(await isThere()); i++) await pressTab(page);
	await expect(target).toBeFocused();
}

/** How far the page scrolls sideways, in pixels. */
export const sideways = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The values of WCAG 1.4.12: a reader may set them on any page. */
export const TEXT_SPACING =
	"*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}";
/** Text at 200% set on the page, which media queries don't follow. */
export const LARGE_TEXT = "html{font-size:200%!important}";
/** Text at 200% set in the browser, which media queries in rem do follow. Skips the test outside Chromium. */
export async function setBrowserTextSize(page: Page, standard = 32) {
	const engine = engineOf(page);
	test.skip(engine !== "chromium", `Playwright can't set the browser's text size in ${engine}`);
	const browser = await page.context().newCDPSession(page);
	await browser.send("Page.setFontSizes", { fontSizes: { standard } });
}

/**
 * Words a reader can't see all of: cut off by a box that doesn't scroll, or
 * lying over other words. Left out: a line that ends in "…" on purpose, words
 * for screen readers only, pictures, and what floats over the page (header,
 * bars), which moves when the page scrolls.
 */
export const damagedText = (page: Page) =>
	page.evaluate(() => {
		const clips = (value: string) => value === "hidden" || value === "clip";
		const scrolls = (value: string) => value === "auto" || value === "scroll";
		const problems: string[] = [];
		const seen: Array<{ words: string; box: DOMRect; floats: Element | null }> = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const words = walker.currentNode.textContent?.trim();
			const parent = walker.currentNode.parentElement as HTMLElement;
			if (
				!words ||
				parent.closest("script,style,noscript,option,[role=img],svg,[inert],[aria-hidden=true]")
			)
				continue;
			if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
			const range = document.createRange();
			range.selectNodeContents(walker.currentNode);
			const boxes = [...range.getClientRects()].filter((box) => box.width > 1 && box.height > 1);
			const box = range.getBoundingClientRect();
			let isShown = boxes.length > 0;
			let floats: Element | null = null;
			let cut = "";
			// Beyond a box that scrolls this way, what is out of view can be scrolled to.
			let scrollsAcross = false;
			let scrollsDown = false;
			for (let up: HTMLElement | null = parent; up && up !== document.body; up = up.parentElement) {
				const style = getComputedStyle(up);
				const edge = up.getBoundingClientRect();
				if (style.position === "fixed" || style.position === "sticky") floats ??= up;
				if (clips(style.overflowX) && (up.offsetWidth <= 2 || up.offsetHeight <= 2))
					isShown = false;
				if (style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none") isShown = false;
				scrollsAcross ||= scrolls(style.overflowX);
				scrollsDown ||= scrolls(style.overflowY);
				if (scrollsAcross && scrollsDown) break;
				if (
					(!scrollsAcross &&
						clips(style.overflowX) &&
						(box.left < edge.left - 2 || box.right > edge.right + 2)) ||
					(!scrollsDown &&
						clips(style.overflowY) &&
						(box.top < edge.top - 2 || box.bottom > edge.bottom + 2))
				)
					cut ||= up.className.toString().slice(0, 60) || up.tagName;
			}
			if (!isShown) continue;
			if (cut) problems.push(`cut: "${words.slice(0, 50)}" by ${cut}`);
			for (const line of boxes) {
				for (const other of seen) {
					if (other.floats !== floats) continue;
					const across =
						Math.min(line.right, other.box.right) - Math.max(line.left, other.box.left);
					const down = Math.min(line.bottom, other.box.bottom) - Math.max(line.top, other.box.top);
					// Lines of tall fonts touch: only a third of a line is an overlap.
					if (across > 3 && down > Math.min(line.height, other.box.height) / 3)
						problems.push(
							`over each other: "${words.slice(0, 40)}" and "${other.words.slice(0, 40)}"`,
						);
				}
			}
			for (const line of boxes) seen.push({ words, box: line, floats });
		}
		return [...new Set(problems)];
	});
