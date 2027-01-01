import { mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import {
	type BrowserContextOptions,
	test as base,
	expect,
	type Locator,
	type Page,
} from "@playwright/test";
import { gzipSize, LATE_MARKERS } from "../scripts/public-page-js";
import { pressTab, sideways, tabTo, twoFrames } from "./page-checks";
import { buildPages, type PublicSite, servePage } from "./public-site";

// The public page in a real browser: what it asks for, focus in the parts that
// load late, sizes, direction, paper. The pages are built from the real
// components (public-page.build.ts) and served from the disk by the test, so
// this needs no server, no database and no seeded data, and sends nothing.

const FORM = LATE_MARKERS["the contact form"];
const BANNER = LATE_MARKERS["the privacy banner"];
const MENU = LATE_MARKERS["the share menu"];
/** Bytes gzip of a page of links: 106,274 measured, plus 5%. It only goes down. */
const FIRST_VISIT_LIMIT = 111_588;

let built = "";
interface Visit extends BrowserContextOptions {
	textScale?: number;
	/** Runs before the page is asked for. */
	before?: (site: PublicSite, page: Page) => unknown;
}

const test = base.extend<{
	visit: (name: string, options?: Visit) => Promise<{ page: Page; site: PublicSite }>;
}>({
	visit: async ({ browser }, use) => {
		const open: Array<() => Promise<void>> = [];
		await use(async (name, { textScale, before, ...options } = {}) => {
			const context = await browser.newContext({
				serviceWorkers: "block",
				reducedMotion: "reduce",
				...options,
			});
			open.push(() => context.close());
			const page = await context.newPage();
			const site = await servePage(context, page, path.join(built, name), {
				textScale,
				javaScriptEnabled: options.javaScriptEnabled,
			});
			await before?.(site, page);
			await site.goto();
			return { page, site };
		});
		for (const close of open) await close();
	},
});

test.beforeAll(({ browserName }, info) => {
	// A new folder each time: a worker can get a second share of this file's tests, and the
	// builder refuses a page that is already there.
	mkdirSync(info.project.outputDir, { recursive: true });
	built = mkdtempSync(
		path.join(info.project.outputDir, `pages-${browserName}-${info.workerIndex}-`),
	);
	buildPages(built, [
		"links",
		"form-address",
		"form-written",
		"form-none",
		"form-hebrew",
		"everything",
		"arabic",
		"hebrew",
		"long",
		"dark",
	]);
});

const PHONE = { width: 320, height: 700 };
const DESKTOP = { width: 1440, height: 900 };
const SIZES = [PHONE, DESKTOP];

/** Focus is on the element and its outline is drawn. */
async function outlined(target: Locator) {
	await expect(target).toBeFocused();
	const { style, width } = await target.evaluate((element) => {
		const { outlineStyle, outlineWidth } = getComputedStyle(element);
		return { style: outlineStyle, width: Number.parseFloat(outlineWidth) };
	});
	expect(style).toBe("solid");
	expect(width).toBeGreaterThanOrEqual(2);
}
const topOf = (target: Locator) =>
	target.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
const linkEleven = (page: Page) => page.getByRole("link", { name: /^Link 11/ });
const share = (page: Page) => page.getByRole("button", { name: "Share this page" });
const cookieSettings = (page: Page) => page.getByRole("button", { name: "Cookie settings" });
const banner = (page: Page) => page.getByRole("region", { name: "Cookie consent" });
const toLoad = (site: PublicSite, marker: string) =>
	expect.poll(() => site.scripts.some((script) => script.includes(marker))).toBe(true);

async function fillForm(form: Locator) {
	await form.getByLabel("First name").fill("Grace");
	await form.getByLabel("Last name").fill("Hopper");
	await form.getByLabel("Email").fill("grace@example.com");
	await form.getByLabel("Message (optional)").fill("Hello from the test");
	await form.getByRole("checkbox").check();
}

test("the check mark follows the last word of the name", async ({ visit }) => {
	for (const viewport of SIZES) {
		const { page } = await visit("links", { viewport });
		const heading = page.getByRole("heading", { level: 1 });
		for (const name of ["Ada Lovelace", "Jonathan Smith", "Christopher Lee"]) {
			const { gap, drop } = await heading.evaluate((h1, text) => {
				const words = h1.querySelector("span") as HTMLElement;
				words.textContent = text;
				const range = document.createRange();
				range.selectNodeContents(words);
				const last = [...range.getClientRects()].at(-1) as DOMRect;
				const mark = (h1.querySelector("svg") as SVGElement).getBoundingClientRect();
				return {
					gap: mark.left - last.right,
					drop: Math.abs(mark.top + mark.bottom - last.top - last.bottom) / 2,
				};
			}, name);
			expect(gap, name).toBeGreaterThanOrEqual(4);
			expect(gap, name).toBeLessThanOrEqual(12);
			expect(drop, name).toBeLessThanOrEqual(4);
		}
	}
});

test.describe("what the page asks for", () => {
	test("a page of links loads no form, banner, menu or animation", async ({ visit }) => {
		const { page, site } = await visit("links");
		await expect(share(page)).toBeVisible();
		await page.waitForLoadState("networkidle");
		expect(site.scripts.length).toBeGreaterThan(0);
		for (const [part, marker] of Object.entries(LATE_MARKERS))
			expect(site.scripts.filter((script) => script.includes(marker)).length, part).toBe(0);
		// The build check counts static imports only. This counts what the browser really asked for.
		const total = site.scripts.reduce((sum, script) => sum + gzipSize(script), 0);
		expect(total, `${total} bytes gzip`).toBeLessThan(FIRST_VISIT_LIMIT);
		expect([...site.outside]).toEqual([]);
		// React logs an error here when the server's page and its own don't match.
		expect(site.errors).toEqual([]);
	});

	test("a stale answer about cookies keeps the embed waiting", async ({ visit }) => {
		const { page, site } = await visit("everything", {
			before: (_, page) =>
				page.addInitScript(() =>
					localStorage.setItem(
						"linkden-consent",
						JSON.stringify({ essential: true, functional: true, v: 1, ts: Date.now() }),
					),
				),
		});
		await expect(banner(page)).toBeVisible();
		await expect(page.getByRole("button", { name: "Load YouTube" })).toBeVisible();
		await expect(page.locator("iframe")).toHaveCount(0);
		expect([...site.outside]).toEqual([]);
	});

	test("the content of a page, not the privacy banner, is its largest paint", async ({
		visit,
		browserName,
	}) => {
		test.skip(browserName !== "chromium", "Measured for Chromium, the engine PageSpeed runs in");
		// With the entrance on. Chromium leaves out what is first painted invisible, also after it
		// has shown, so an entrance that fades in from nothing hands the largest paint to the
		// banner's late text. The last entry is the one that counts. With little text and no
		// picture the banner's text is the larger one, so this page has a long name and bio.
		const { page } = await visit("long", {
			reducedMotion: "no-preference",
			before: (_site, page) =>
				page.addInitScript(() => {
					new PerformanceObserver((list) => {
						for (const entry of list.getEntries()) {
							const { element } = entry as PerformanceEntry & { element: Element | null };
							document.documentElement.dataset.paint = element?.closest("main")
								? "content"
								: "other";
						}
					}).observe({ type: "largest-contentful-paint", buffered: true });
				}),
		});
		await expect(banner(page)).toBeVisible();
		// A larger paint is reported shortly after the frame that drew it; nothing says none came.
		await page.waitForTimeout(500);
		await expect(page.locator("html")).toHaveAttribute("data-paint", "content");
	});

	test("without JavaScript links work and nothing dead is left", async ({ visit }) => {
		const { page } = await visit("everything", { javaScriptEnabled: false });
		await expect(page.getByRole("link", { name: /^Website/ })).toHaveAttribute(
			"href",
			"https://example.com/",
		);
		// Chromium puts a space before the part that is only read aloud.
		await expect(page.getByRole("link", { name: /^Open on YouTube ?: Our film/ })).toHaveAttribute(
			"href",
			/^https:\/\/www\.youtube\.com\/watch/,
		);
		await expect(page.locator("[data-ld-needs-js]")).not.toHaveCount(0);
		for (const control of await page.locator("[data-ld-needs-js]").all())
			await expect(control).toBeHidden();
		await expect(page.getByRole("button")).toHaveCount(0);
	});
});

test.describe("light and dark", () => {
	test("a saved light choice wins over a dark system from the first frame", async ({ visit }) => {
		const { page } = await visit("links", {
			colorScheme: "dark",
			before: async (_, page) => {
				await page
					.context()
					.addCookies([
						{ name: "linkden-color-mode", value: "light", url: "https://profile.example.test" },
					]);
				await page.addInitScript(() => {
					const frames: string[] = [];
					Object.assign(window, { modeFrames: frames });
					const look = () => {
						const box = document.querySelector(".ld-page");
						if (box) frames.push(getComputedStyle(box).getPropertyValue("--ld-background"));
						if (frames.length < 5) requestAnimationFrame(look);
					};
					look();
				});
			},
		});
		await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
		const frames = () =>
			page.evaluate(() => (window as unknown as { modeFrames: string[] }).modeFrames);
		await expect.poll(async () => (await frames()).length).toBe(5);
		expect(new Set(await frames()).size).toBe(1);
		const paint = () =>
			page.locator(".ld-theme").evaluate((box) => getComputedStyle(box).backgroundColor);
		const light = await paint();
		await page.getByRole("button", { name: "Switch to dark mode" }).click();
		await expect.poll(paint).not.toBe(light);
	});

	test("one press changes the page, its accent and a social icon", async ({ visit }) => {
		const { page } = await visit("dark", { colorScheme: "light" });
		const colors = () =>
			page.locator(".ld-page").evaluate((box) => {
				const style = getComputedStyle(box);
				const icon = box.querySelector(".ld-social-icons svg path") as SVGPathElement;
				return [
					style.getPropertyValue("--ld-background"),
					style.getPropertyValue("--ld-primary"),
					getComputedStyle(icon).fill,
				];
			});
		// The document behind the page has the page's color: Safari on iPhone takes its own bars from it.
		const grounds = () =>
			page.evaluate(() =>
				[document.body, document.querySelector(".ld-theme") as Element].map(
					(box) => getComputedStyle(box).backgroundColor,
				),
			);
		expect(new Set(await grounds()).size).toBe(1);
		const before = await colors();
		await page.getByRole("button", { name: "Switch to light mode" }).click();
		await expect
			.poll(async () => (await colors()).map((color, i) => color !== before[i]))
			.toEqual([true, true, true]);
		await expect.poll(async () => new Set(await grounds()).size).toBe(1);
	});

	test("without JavaScript the document behind the page has the page's color", async ({
		visit,
	}) => {
		const seen: string[] = [];
		for (const name of ["dark", "links"]) {
			const { page } = await visit(name, { javaScriptEnabled: false });
			// The live page names no mode on <html> until its script runs. `.ld-theme` has the start.
			await page.evaluate(() => document.documentElement.removeAttribute("data-ld-mode"));
			const grounds = await page.evaluate(() =>
				[document.body, document.querySelector(".ld-theme") as Element].map(
					(box) => getComputedStyle(box).backgroundColor,
				),
			);
			expect(new Set(grounds).size, name).toBe(1);
			seen.push(grounds.join());
		}
		// A dark page and a light one, so one rule for both would not pass.
		expect(seen[0]).not.toBe(seen[1]);
	});

	for (const engine of ["webkit", "firefox"] as const)
		test(`${engine} fades between the two`, async ({ playwright, isMobile }) => {
			test.skip(isMobile, "Starts its own desktop browser");
			const other = await playwright[engine].launch().catch(() => null);
			// CI installs both, so there a browser that does not start is a failure.
			if (process.env.CI) expect(other, `${engine} did not start`).not.toBeNull();
			test.skip(!other, `${engine} is not installed: bunx playwright install ${engine}`);
			if (!other) return;
			const context = await other.newContext({ serviceWorkers: "block" });
			const page = await context.newPage();
			const site = await servePage(context, page, path.join(built, "links"));
			await site.goto();
			const box = page.locator(".ld-theme");
			// Halfway through, stopped by hand so a slow machine can't miss it. Looked for in the
			// same task as the press and then frame by frame: after one frame only, WebKit's first
			// start on a machine had no fade yet, and CI passed on its second try every time.
			const [start, half, end] = await box.evaluate(async (element) => {
				const paint = () => getComputedStyle(element).backgroundColor;
				const before = paint();
				(document.querySelector("[data-ld-mode-toggle]") as HTMLElement).click();
				let fade: Animation | undefined;
				for (let frame = 0; frame < 120 && !fade; frame++) {
					if (frame > 0) await new Promise(requestAnimationFrame);
					fade = element
						.getAnimations()
						.find((one) => (one as CSSTransition).transitionProperty === "background-color");
				}
				// What the page was doing, for the log of a failure.
				const state = `page ${document.visibilityState}, ${element.getAnimations().length} animations`;
				if (!fade) return [before, `a jump (${state})`, paint()];
				fade.pause();
				fade.currentTime = 250;
				const middle = paint();
				fade.finish();
				return [before, middle, paint()];
			});
			expect(half).toMatch(/^rgb/);
			expect(new Set([start, half, end]).size).toBe(3);
			await other.close();
		});
});

test.describe("Share", () => {
	test("opens by keyboard on its first item and gives focus back", async ({ visit }) => {
		for (const viewport of SIZES) {
			const { page } = await visit("links", { viewport });
			for (const key of ["Enter", "Space", "ArrowDown"]) {
				await share(page).press(key);
				await expect(page.getByRole("menuitem").first()).toBeFocused();
				await page.keyboard.press("ArrowDown");
				await expect(page.getByRole("menuitem").nth(1)).toBeFocused();
				await page.keyboard.press("Escape");
				await expect(page.getByRole("menu")).toHaveCount(0);
				await outlined(share(page));
			}
			await share(page).click();
			await expect(page.getByRole("menu")).toBeVisible();
			// Forced: the open menu lies over the page, and a real press lands on that.
			await share(page).click({ force: true });
			await expect(page.getByRole("menu")).toHaveCount(0);

			await share(page).press("Enter");
			await page.getByRole("menuitem", { name: "QR code" }).press("Enter");
			const close = page.getByRole("dialog").getByRole("button", { name: "Close" });
			await expect(close).toBeVisible();
			// The closing menu may take focus back a moment later.
			await page.waitForTimeout(500);
			await expect(close).toBeFocused();
			await pressTab(page);
			await expect(close).toBeFocused();
			await page.keyboard.press("Escape");
			await expect(page.getByRole("dialog")).toHaveCount(0);
			await expect(share(page)).toBeFocused();
		}
	});

	test("the address to copy keeps focus when the menu has closed", async ({ visit }) => {
		const { page } = await visit("links", {
			reducedMotion: "no-preference",
			before: (_site, page) =>
				page.addInitScript(() => {
					Object.defineProperty(navigator, "share", { value: undefined });
					Object.defineProperty(navigator, "clipboard", { value: undefined });
				}),
		});
		await share(page).press("Enter");
		await page.getByRole("menuitem", { name: "Copy link" }).press("Enter");
		const dialog = page.getByRole("dialog", { name: "Copy this link" });
		await expect(dialog).toBeVisible();
		await page.waitForTimeout(500);
		await expect(dialog.getByRole("textbox", { name: "Link" })).toBeFocused();
		await pressTab(page);
		await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
	});

	for (const key of ["Tab", "Escape"])
		test(`a menu that arrives after ${key} stays shut and leaves focus alone`, async ({
			visit,
		}) => {
			const { page, site } = await visit("links");
			const release = site.hold(MENU);
			await share(page).press("Enter");
			await expect(share(page)).toHaveAttribute("aria-busy", "true");
			await (key === "Tab" ? pressTab(page) : page.keyboard.press(key));
			await expect(share(page)).not.toHaveAttribute("aria-busy", "true");
			const focused = await page.evaluateHandle(() => document.activeElement);
			await toLoad(site, MENU);
			const arrived = page.waitForEvent("requestfinished", (request) =>
				request.url().endsWith(".js"),
			);
			release();
			await arrived;
			// Long enough for a menu to open by mistake.
			await page.waitForTimeout(300);
			await expect(page.getByRole("menu")).toHaveCount(0);
			expect(await focused.evaluate((element) => element === document.activeElement)).toBe(true);
			// The next press opens it at once.
			await share(page).press("Enter");
			await expect(page.getByRole("menuitem").first()).toBeFocused();
		});
});

test.describe("the contact form", () => {
	test("typed text stays in the dialog after Escape, Back and Close", async ({ visit }) => {
		const { page } = await visit("everything", { reducedMotion: "no-preference" });
		const opener = page.getByRole("button", { name: "Contact me" });
		const dialog = page.getByRole("dialog", { name: "Ask a question" });
		const message = dialog.getByLabel("Message (optional)");
		await opener.click();
		await message.fill("Half a question");
		for (const leave of [
			() => page.keyboard.press("Escape"),
			() => page.goBack(),
			() => dialog.getByRole("button", { name: "Close" }).click(),
		]) {
			await leave();
			await expect(dialog).toHaveCount(0);
			await expect(opener).toBeFocused();
			await opener.click();
			await expect(message).toHaveValue("Half a question");
		}
	});

	test("Send keeps focus and the text until the answer is here", async ({ visit }) => {
		for (const viewport of SIZES) {
			const { page, site } = await visit("form-none", { viewport });
			const form = page.getByRole("group", { name: "Write to me" });
			const send = form.locator("button[type=submit]");
			await fillForm(form);
			await expect(page.locator("[data-spam-check]")).toBeVisible();

			await send.evaluate((button) => button.scrollIntoView({ block: "end" }));
			let answer = site.holdSend();
			await send.press("Enter");
			await expect(send).toHaveAttribute("aria-busy", "true");
			await expect(send).toBeFocused();
			await expect(send).toHaveCSS("opacity", "1");
			await expect(form.getByLabel("Message (optional)")).toHaveAttribute("readonly", "");
			answer(500);
			await expect(form.getByRole("alert").last()).not.toBeEmpty();
			await expect(form.getByRole("alert").last().locator("span")).toBeInViewport({ ratio: 1 });
			await expect(form.getByLabel("Message (optional)")).toHaveValue("Hello from the test");

			answer = site.holdSend();
			await expect(page.locator("[data-spam-check]")).toBeVisible();
			// Real keys: Firefox draws no ring after a press that focused the button by script.
			await form.getByRole("checkbox").focus();
			await tabTo(page, send);
			await page.keyboard.press("Enter");
			await expect(send).toHaveAttribute("aria-busy", "true");
			answer(200);
			const thanks = page
				.locator("[tabindex='-1']")
				.filter({ hasText: "Thanks. Your message was sent." })
				.last();
			await outlined(thanks);
			expect(site.sent).toHaveLength(2);
			expect(site.sent[1]).toMatchObject({ message: "Hello from the test" });
		}
	});

	test("an answer that comes late leaves a visitor who has gone on where they are", async ({
		visit,
	}) => {
		for (const viewport of SIZES) {
			const { page, site } = await visit("form-none", { viewport });
			const form = page.getByRole("group", { name: "Write to me" });
			const send = form.locator("button[type=submit]");
			await fillForm(form);
			await expect(page.locator("[data-spam-check]")).toBeVisible();
			const answer = site.holdSend();
			await send.press("Enter");
			await expect(send).toHaveAttribute("aria-busy", "true");
			const onward = page.getByRole("link").last();
			await onward.focus();
			answer(200);
			await expect(page.getByRole("button", { name: "Send another message" })).toBeVisible();
			await expect(onward).toBeFocused();
			await expect(onward).toBeInViewport();
			await expect(
				page.getByRole("status").filter({ hasText: "Thanks. Your message was sent." }),
			).toHaveCount(1);
		}
	});

	for (const name of ["form-address", "form-written", "form-none", "form-hebrew"])
		test(`${name}: the link below does not move when the form arrives`, async ({
			visit,
			browserName,
		}) => {
			for (const textScale of [100, 200])
				for (const width of [360, 390, 1000]) {
					const where = `${width}px, text at ${textScale}%`;
					let release = () => {};
					const { page, site } = await visit(name, {
						textScale,
						viewport: { width, height: 900 },
						before: (site) => {
							release = site.hold(FORM);
						},
					});
					await toLoad(site, FORM);
					await expect(page.locator("form")).toHaveCount(0);
					const before = await topOf(linkEleven(page));
					release();
					const form = page.getByRole("group", { name: "Write to me" });
					await expect(form.getByLabel("First name")).toBeVisible();
					// Firefox draws the label of the list 8px short for one frame, with text at 200%.
					if (browserName === "firefox") await twoFrames(page);
					const after = await topOf(linkEleven(page));
					expect(Math.abs(after - before), where).toBeLessThanOrEqual(1);
					// The spam check loads on the first use, into room that is already there.
					await form.getByLabel("First name").focus();
					await expect(page.locator("[data-spam-check]")).toBeVisible();
					const used = await topOf(linkEleven(page));
					expect(Math.abs(used - before), `${where}, spam check`).toBeLessThanOrEqual(1);
				}
		});

	test("the page barely shifts, on a first visit and on a second", async ({
		visit,
		browserName,
	}) => {
		const { page, site } = await visit("form-address", {
			before: (_, page) =>
				page.addInitScript(() => {
					const seen = { shift: 0 };
					Object.assign(window, { shiftSeen: seen });
					new PerformanceObserver((list) => {
						for (const entry of list.getEntries())
							seen.shift += (entry as unknown as { value: number }).value;
					}).observe({ type: "layout-shift", buffered: true });
				}),
		});
		const isReported = await page.evaluate(() =>
			PerformanceObserver.supportedEntryTypes.includes("layout-shift"),
		);
		test.skip(!isReported, `${browserName} doesn't report layout shift`);
		for (const visitNumber of [1, 2]) {
			await expect(page.getByLabel("First name")).toBeVisible();
			await page.waitForTimeout(300);
			const { shift } = await page.evaluate(
				() => (window as unknown as { shiftSeen: { shift: number } }).shiftSeen,
			);
			expect(shift, `visit ${visitNumber}`).toBeLessThanOrEqual(0.1);
			await site.goto();
		}
	});

	for (const moveOn of [false, true])
		test(`a form that didn't load can be tried again, ${moveOn ? "and leaves focus alone" : "and takes focus"}`, async ({
			visit,
			browserName,
		}) => {
			// Lost here: a file the form's own file imports. Safari's engine asks for that one again only
			// after a reload, so there it is the form's own file, which a lost connection takes first.
			const lost = browserName === "webkit" ? "as useContactForm" : FORM;
			let unblock = () => {};
			let release = () => {};
			const { page, site } = await visit("form-address", {
				viewport: { width: 390, height: 844 },
				before: (site) => {
					unblock = site.block(lost);
					release = site.hold(lost);
				},
			});
			await toLoad(site, lost);
			const before = await topOf(linkEleven(page));
			release();
			const said = page.getByRole("status").filter({ hasText: "Couldn't load the form." });
			await expect(said).toHaveText(
				"Couldn't load the form. Check your connection, then try again.",
			);
			expect(Math.abs((await topOf(linkEleven(page))) - before)).toBeLessThanOrEqual(1);
			const again = page.getByRole("button", { name: "Try again" });
			await again.press("Enter");
			await expect(said).toContainText("reload this page");
			await expect(again).toBeFocused();
			expect(Math.abs((await topOf(linkEleven(page))) - before)).toBeLessThanOrEqual(1);

			unblock();
			release = site.hold(lost);
			await again.press("Enter");
			if (moveOn) await pressTab(page);
			const focused = await page.evaluateHandle(() => document.activeElement);
			release();
			await expect(page.getByLabel("First name")).toBeVisible();
			if (moveOn)
				expect(await focused.evaluate((element) => element === document.activeElement)).toBe(true);
			else await outlined(page.getByRole("group", { name: "Write to me" }));
			expect(Math.abs((await topOf(linkEleven(page))) - before)).toBeLessThanOrEqual(1);
		});
});

test.describe("the privacy banner and embeds", () => {
	test("Cookie settings gives focus to the banner and gets it back", async ({ visit }) => {
		for (const viewport of SIZES) {
			const { page } = await visit("everything", { viewport });
			await cookieSettings(page).press("Enter");
			await outlined(banner(page));
			await expect(banner(page).getByRole("checkbox")).not.toHaveCount(0);
			await page.keyboard.press("Escape");
			await expect(banner(page)).toHaveCount(0);
			await outlined(cookieSettings(page));
		}
	});

	test("the banner is the next stop after the skip link", async ({ visit }) => {
		const { page } = await visit("everything");
		await expect(banner(page)).toBeVisible();
		await pressTab(page);
		await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
		await pressTab(page);
		await expect(banner(page).locator(":focus")).toHaveCount(1);
	});

	test("the banner stays at the bottom and never covers what has focus", async ({ visit }) => {
		for (const viewport of SIZES) {
			const { page } = await visit("everything", { viewport });
			await expect(banner(page)).toBeVisible();
			const gap = () =>
				banner(page).evaluate((box) => window.innerHeight - box.getBoundingClientRect().bottom);
			expect(Math.abs(await gap())).toBeLessThanOrEqual(1);
			await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
			expect(Math.abs(await gap())).toBeLessThanOrEqual(1);
			const last = page.getByRole("link", { name: /^Last link/ });
			const clear = await last.evaluate(
				(link, edge) => link.getBoundingClientRect().bottom <= edge,
				(await banner(page).boundingBox())?.y ?? 0,
			);
			expect(clear).toBe(true);

			await page.evaluate(() => window.scrollTo(0, 0));
			const stops = await page
				.locator(":is(.ld-page, #ld-consent) :is(a[href], button, input, select, textarea):visible")
				.count();
			for (let i = 0; i < stops; i++) {
				await pressTab(page);
				await twoFrames(page);
				const covered = await page.evaluate(() => {
					const target = document.activeElement as HTMLElement;
					if (!target.closest(".ld-page")) return null;
					const edge = document
						.querySelector("[aria-label='Cookie consent']")
						?.getBoundingClientRect().top;
					const box = target.getBoundingClientRect();
					return edge !== undefined && box.bottom > edge && box.height < edge
						? target.outerHTML.slice(0, 160)
						: null;
				});
				expect(covered, `Tab ${i + 1} at ${viewport.width}px`).toBeNull();
			}
		}
	});

	test("a banner that didn't load says so only when it is asked for", async ({ visit }) => {
		const { page } = await visit("everything", { before: (site) => site.block(BANNER) });
		await expect(page.getByRole("button", { name: "Load YouTube" })).toBeVisible();
		await page.waitForLoadState("networkidle");
		await expect(page.getByText(/Couldn't load/)).toHaveCount(0);
		await expect(banner(page)).toHaveCount(0);
		await expect(page.locator("iframe")).toHaveCount(0);
		await cookieSettings(page).click();
		const said = page.getByText(
			"Couldn't load the cookie settings. Check your connection, then try again.",
		);
		await expect(said).toBeVisible();
		const button = await cookieSettings(page).boundingBox();
		const line = await said.boundingBox();
		expect(line?.y).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0) - 1);
	});

	test("an embed keeps its height when it opens and takes focus", async ({ visit }) => {
		for (const textScale of [100, 200])
			for (const viewport of SIZES) {
				const { page } = await visit("everything", { viewport, textScale });
				await page.getByRole("button", { name: "Essential only" }).click();
				await expect(banner(page)).toHaveCount(0);
				const box = page.getByRole("group", { name: "Our film" });
				// The card and the link under it.
				const height = () =>
					page
						.locator(".ld-embed-block")
						.first()
						.evaluate((element) => element.getBoundingClientRect().height);
				const before = await height();
				await page.getByRole("button", { name: "Load YouTube" }).press("Enter");
				await expect(page.locator("iframe")).toHaveCount(1);
				expect(Math.abs((await height()) - before)).toBeLessThanOrEqual(1);
				await outlined(box);
				await expect(page.getByRole("link", { name: /^Open on YouTube/ })).toBeVisible();
			}
	});
});

test.describe("the written privacy policy", () => {
	const ENGLISH = "We keep your message until we have answered it.";
	const ARABIC = "نحتفظ برسالتك حتى نرد عليها.";
	/** Where the first line of each paragraph starts, from the edges of the box that holds it. */
	const starts = (box: Locator) =>
		box.evaluate(
			(element, paragraphs) => {
				const style = getComputedStyle(element);
				const outer = element.getBoundingClientRect();
				const left = outer.left + Number.parseFloat(style.paddingLeft);
				const right = outer.right - Number.parseFloat(style.paddingRight);
				const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
				const rects: DOMRect[] = [];
				while (walker.nextNode())
					for (const words of paragraphs) {
						const at = walker.currentNode.textContent?.indexOf(words) ?? -1;
						if (at < 0) continue;
						const range = document.createRange();
						range.setStart(walker.currentNode, at);
						range.setEnd(walker.currentNode, at + words.length);
						rects.push(range.getClientRects()[0] as DOMRect);
					}
				const [english, arabic] = rects as [DOMRect, DOMRect];
				return {
					english: Math.abs(english.left - left) <= 2,
					arabic: Math.abs(arabic.right - right) <= 2,
					apart: arabic.top - english.bottom > 5,
				};
			},
			[ENGLISH, ARABIC],
		);
	const RIGHT = { english: true, arabic: true, apart: true };

	for (const name of ["everything", "arabic"]) {
		test(`${name}: opens without JavaScript`, async ({ visit }) => {
			const { page } = await visit(name, { javaScriptEnabled: false });
			await expect(page.getByRole("button", { name: "Privacy Policy" })).toHaveCount(0);
			const text = page.locator("#ld-privacy-text");
			await expect(text).toBeHidden();
			const summary = page.locator("summary", { hasText: "Privacy Policy" });
			await summary.press("Enter");
			await expect(text).toBeVisible();
			await expect(text).toHaveText(`${ENGLISH}\n\n${ARABIC}`, { useInnerText: true });
			expect(await starts(text)).toEqual(RIGHT);
		});

		test(`${name}: opens in a dialog with JavaScript`, async ({ visit }) => {
			const { page } = await visit(name);
			await expect(page.locator("details.ld-privacy-noscript")).toBeHidden();
			const opener = page.locator("button.ld-privacy-link");
			await opener.press("Enter");
			const dialog = page.getByRole("dialog", { name: "Privacy Policy" });
			const text = dialog.getByText(ENGLISH);
			await expect(text).toHaveText(`${ENGLISH}\n\n${ARABIC}`, { useInnerText: true });
			expect(await starts(text)).toEqual(RIGHT);
			await page.keyboard.press("Escape");
			await expect(dialog).toHaveCount(0);
			await expect(opener).toBeFocused();
		});
	}
});

test.describe("size and direction", () => {
	for (const name of ["everything", "long", "arabic", "hebrew"])
		test(`${name}: nothing scrolls sideways`, async ({ visit }) => {
			for (const textScale of [100, 200])
				for (const viewport of SIZES) {
					const { page } = await visit(name, { viewport, textScale });
					await expect(banner(page)).toBeVisible();
					await expect(page.getByLabel("First name").first()).toBeVisible();
					expect(await sideways(page)).toBeLessThanOrEqual(0);
					await page.evaluate(() => {
						document.documentElement.dir = "rtl";
						document.querySelector(".ld-theme")?.setAttribute("dir", "rtl");
					});
					expect(await sideways(page)).toBeLessThanOrEqual(0);
				}
		});

	for (const [name, language] of [
		["arabic", "ar"],
		["hebrew", "he"],
	])
		test(`${name}: reads right to left, addresses and errors left to right`, async ({ visit }) => {
			const { page, site } = await visit(name as string, { viewport: PHONE });
			await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
			await expect(page.locator("html")).toHaveAttribute("lang", language as string);
			const form = page.getByRole("group", { name: "Write to me" });
			const email = form.getByLabel("Email");
			await expect(email).toHaveCSS("direction", "ltr");
			await email.fill("not an address");
			await form.locator("button[type=submit]").click();
			await expect(form.getByLabel("First name")).toBeFocused();
			await expect(email).toHaveAttribute("aria-invalid", "true");
			const describedBy = await email.getAttribute("aria-describedby");
			const error = page.locator(`[id="${describedBy}"]`);
			await expect(error).toBeVisible();
			await expect(error.locator("[dir=ltr]")).not.toBeEmpty();
			// It starts under its field, on the page's own side, and nothing of it is cut.
			const { inside, right } = await error.evaluate((element) => {
				const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() as Node;
				const range = document.createRange();
				range.selectNodeContents(words);
				const text = range.getBoundingClientRect();
				const box = element.getBoundingClientRect();
				return {
					inside: text.left >= 0 && text.right <= window.innerWidth,
					right: box.right - text.right < text.left - box.left,
				};
			});
			expect(inside).toBe(true);
			expect(right).toBe(true);
			expect(await sideways(page)).toBeLessThanOrEqual(0);
			expect(site.sent).toEqual([]);
		});
});

test("Close keeps its whole ring in every dialog, and its cross ends with the fields", async ({
	visit,
}) => {
	for (const textScale of [100, 200]) {
		const { page } = await visit("everything", {
			textScale,
			viewport: { width: 390, height: 844 },
		});
		const contact = page.getByRole("button", { name: "Contact me" });
		const openings: Array<[string, () => Promise<void>]> = [
			["Ask a question", () => contact.press("Enter")],
			["Privacy Policy", () => page.locator("button.ld-privacy-link").press("Enter")],
			[
				"Scan with a phone camera to open this page",
				async () => {
					await share(page).press("Enter");
					await page.getByRole("menuitem", { name: "QR code" }).press("Enter");
				},
			],
		];
		for (const [name, open] of openings) {
			const where = `${name}, text at ${textScale}%`;
			await open();
			const dialog = page.getByRole("dialog", { name });
			const at = await dialog.getByRole("button", { name: "Close" }).evaluate((close) => {
				const box = close.closest("[role=dialog]") as Element;
				const outer = box.getBoundingClientRect();
				const button = close.getBoundingClientRect();
				const corner = Number.parseFloat(getComputedStyle(box).borderTopRightRadius);
				const own = Number.parseFloat(getComputedStyle(close).borderTopRightRadius);
				const end = outer.right - button.right;
				const top = button.top - outer.top;
				// How far the button's own round corner reaches from the middle of the dialog's corner.
				const reach =
					own + Math.hypot(Math.max(0, corner - end - own), Math.max(0, corner - top - own));
				return {
					end,
					top,
					spare: corner - reach,
					cross: close.querySelector("svg")?.getBoundingClientRect().right ?? 0,
					field: box.querySelector("textarea")?.getBoundingClientRect().right,
				};
			});
			expect(at.end, where).toBeGreaterThanOrEqual(4);
			expect(at.top, where).toBeGreaterThanOrEqual(4);
			expect(at.spare, where).toBeGreaterThanOrEqual(0);
			// The contact form is the one with fields.
			if (name === "Ask a question")
				expect(Math.abs(at.cross - (at.field ?? 0)), where).toBeLessThanOrEqual(0.5);
			await page.keyboard.press("Escape");
			await expect(dialog).toHaveCount(0);
		}
	}
});

test("a spam check in the contact dialog has its 300px on a narrow phone", async ({ visit }) => {
	const { page } = await visit("everything", { viewport: PHONE });
	await page.getByRole("button", { name: "Contact me" }).press("Enter");
	const check = page.getByRole("dialog").getByRole("group", { name: "Spam check" });
	// The row around the service's own box. Less room, and it cuts the check and scrolls sideways.
	const room = await check.evaluate((group) => group.firstElementChild?.clientWidth);
	expect(room).toBeGreaterThanOrEqual(300);
});

test("a dark page prints as black words, with the address after each link", async ({ visit }) => {
	const { page } = await visit("dark", { viewport: DESKTOP });
	await expect(banner(page)).toBeVisible();
	await expect(page.getByLabel("First name")).toBeVisible();
	await page.emulateMedia({ media: "print" });
	for (const hidden of [
		share(page),
		banner(page),
		cookieSettings(page),
		page.locator("form"),
		page.getByRole("group", { name: "Our film" }),
	])
		await expect(hidden).toBeHidden();
	const printed = await page.locator(".ld-page").evaluate((box) => {
		const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
		const colors = new Set<string>();
		while (walker.nextNode()) {
			const parent = walker.currentNode.parentElement as HTMLElement;
			if (walker.currentNode.textContent?.trim() && parent.checkVisibility())
				colors.add(getComputedStyle(parent).color);
		}
		return {
			colors: [...colors],
			paper: getComputedStyle(box).backgroundColor,
			addresses: [...box.querySelectorAll("[data-ld-print-url]")]
				.filter((element) => (element as HTMLElement).checkVisibility())
				.map((element) => getComputedStyle(element, "::after").content),
		};
	});
	expect(printed.colors).toEqual(["rgb(0, 0, 0)"]);
	expect(printed.paper).toBe("rgb(255, 255, 255)");
	for (const address of ["https://example.com/site", "https://example.com/last"])
		expect(printed.addresses.some((content) => content.includes(address))).toBe(true);
});
