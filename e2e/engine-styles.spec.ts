import { expect, type Locator, type Page, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";
import { answerApi, blocksInMemory } from "./editor-api";
import { tabTo } from "./page-checks";

// Styles that one engine drew wrong while the others were right. Run it with PW_ENGINE too.

// In Safari's engine, requests pass a built app's service worker without reaching page.route.
test.use({ serviceWorkers: "block" });

/** The outline the element has, beside the ring color where it stands. */
const outline = (element: Locator) =>
	element.evaluate((node) => {
		const probe = document.createElement("i");
		probe.style.color = "var(--ring)";
		node.parentElement?.appendChild(probe);
		const ring = getComputedStyle(probe).color;
		probe.remove();
		const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(node);
		return { drawn: `${outlineStyle} ${outlineWidth}`, isRing: outlineColor === ring };
	});
const RING = { drawn: "solid 2px", isRing: true };

async function editBlock(page: Page, group: string) {
	const { answers } = blocksInMemory([
		{ id: "shop", title: "Shop", url: "https://example.com/shop" },
	]);
	const writes = await answerApi(page, answers);
	await page.goto("/admin/links");
	await page.getByRole("button", { name: "Edit Shop" }).click();
	const toggle = page.getByRole("button", { name: group });
	if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
	return writes;
}

test("the focused Sign in button has an outline in the ring color", async ({ page, isMobile }) => {
	await page.setViewportSize(screenSize(isMobile));
	await page.goto("/admin/login");
	const signIn = page.getByRole("main").getByRole("button", { name: "Sign in", exact: true });
	await page.getByLabel("Password", { exact: true }).focus();
	await tabTo(page, signIn);
	await expect.poll(() => outline(signIn)).toEqual(RING);
	// Firefox took the text color, and here that is the color of the card.
	expect(await signIn.evaluate((node) => getComputedStyle(node).color)).not.toBe(
		await signIn.evaluate((node) => getComputedStyle(node).outlineColor),
	);
});

test("a focused date field has an outline", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const writes = await editBlock(page, "Schedule");
	const starts = page.getByLabel("Starts");
	expect((await outline(starts)).drawn).not.toBe(RING.drawn);
	await starts.focus();
	await expect.poll(() => outline(starts)).toEqual(RING);
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a press on the calendar of a date field just above the save bar opens it", async ({
	page,
	baseURL,
	isMobile,
}) => {
	test.skip(isMobile, "A phone draws no calendar button, and its save bar scrolls with the page");
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const writes = await editBlock(page, "Schedule");
	await page.getByRole("textbox", { name: "Title (optional)", exact: true }).fill("Shop 2");
	await expect(page.locator("[data-save-surface]")).toBeVisible();
	const starts = page.getByLabel("Starts");
	/** How far the field ends above the bar. */
	const room = () =>
		starts.evaluate((field) => {
			const bar = document.querySelector("[data-save-surface]");
			return bar ? bar.getBoundingClientRect().top - field.getBoundingClientRect().bottom : null;
		});
	// Inside the room that focus keeps clear of the bar. Firefox and Safari scrolled by it on the
	// press, so the release landed beside the field.
	await page.evaluate(
		(by) => scrollBy({ top: by, behavior: "instant" }),
		4 - ((await room()) ?? 0),
	);
	expect(await room()).toBe(4);
	const box = await starts.boundingBox();
	if (!box) throw new Error("Starts has no box");
	await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.up();
	await expect.poll(() => starts.evaluate((field) => field.matches(":open"))).toBe(true);
	expect(await room()).toBe(4);
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("an empty color square shows no color", async ({ page, baseURL, isMobile, browserName }) => {
	test.skip(browserName !== "firefox", "Only Firefox has ::-moz-color-swatch");
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const writes = await editBlock(page, "Look");
	const square = page.getByLabel("Button color picker");
	const swatch = () =>
		square.evaluate((node) => {
			const { backgroundImage, borderTopStyle } = getComputedStyle(node, "::-moz-color-swatch");
			return { backgroundImage, borderTopStyle };
		});
	await expect.poll(swatch).toEqual({ backgroundImage: "none", borderTopStyle: "dashed" });
	// A chosen color is painted as that picture.
	await page.getByLabel("Button color", { exact: true }).fill("#112233");
	await expect.poll(async () => (await swatch()).backgroundImage).toContain("gradient");
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});
