import { expect, type Page, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";
import { ApiError, answerApi, blocksInMemory } from "./editor-api";

/**
 * Serves the block list from memory and answers its writes from it, so nothing
 * is written to the developer's database. Every other write stays blocked.
 */
async function mockBlocks(page: Page, titles: string[]) {
	const blocks = blocksInMemory(
		titles.map((title) => ({ id: title.toLowerCase(), title, type: "header" })),
	);
	await answerApi(page, blocks.answers);
	return blocks;
}

const shown = (page: Page) =>
	page
		.getByRole("list", { name: "Page blocks" })
		.getByRole("listitem")
		.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-block-id")));

/** How far the dragged copy of a row reaches above the list, in pixels. */
const copyAboveList = (page: Page) =>
	page.evaluate(() => {
		const list = document.querySelector("ul[aria-label='Page blocks']");
		const copy = document.querySelector("[data-drag-copy]");
		if (!list || !copy) return Number.NaN;
		return list.getBoundingClientRect().top - copy.getBoundingClientRect().top;
	});

/** Opens More on a row and picks from it, all by keyboard. */
async function choose(page: Page, title: string, item: string) {
	await page.getByRole("button", { name: `More actions for ${title}` }).press("Enter");
	const wanted = page.getByRole("menuitem", { name: item, exact: true });
	await expect(page.getByRole("menuitem").first()).toBeFocused();
	for (let i = 0; i < 12 && !(await wanted.evaluate((el) => el === document.activeElement)); i++)
		await page.keyboard.press("ArrowDown");
	await expect(wanted).toBeFocused();
	await page.keyboard.press("Enter");
}

test("a block moves down the list by keyboard", async ({ page, baseURL }) => {
	await devLogin(page, baseURL);
	const { ids: saved } = await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");

	const handle = page.getByRole("button", { name: "Reorder First" });
	const status = (text: string) => page.getByRole("status").filter({ hasText: text });
	await handle.focus();
	// A key still held from another control must not pick the row up.
	await handle.dispatchEvent("keydown", { key: "Enter", code: "Enter", repeat: true });
	await expect(handle).not.toHaveAttribute("aria-pressed", "true");
	await page.keyboard.press("Space");
	await expect(status("Picked up First, position 1 of 3")).toBeAttached();
	// dnd-kit starts listening for arrow keys on a timer set at pick-up. A timer set now runs after it.
	await page.evaluate(() => new Promise((done) => setTimeout(done)));
	await page.keyboard.press("ArrowDown");
	await expect(status("moved to position 2 of 3")).toBeAttached();
	// Escape puts it back.
	await page.keyboard.press("Escape");
	await expect(status("Reordering canceled. First stays at position 1 of 3")).toBeAttached();
	await expect(handle).toBeFocused();
	expect(await shown(page)).toEqual(["first", "second", "third"]);

	await page.keyboard.press("Space");
	await expect(status("Picked up First, position 1 of 3")).toBeAttached();
	await page.evaluate(() => new Promise((done) => setTimeout(done)));
	await page.keyboard.press("ArrowDown");
	await expect(status("moved to position 2 of 3")).toBeAttached();
	await page.keyboard.press("Space");

	await expect.poll(() => shown(page)).toEqual(["second", "first", "third"]);
	await expect.poll(saved).toEqual(["second", "first", "third"]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a block moves up the list by mouse", async ({ page, baseURL, isMobile }) => {
	test.skip(isMobile, "Touch dragging needs a real long press");
	await devLogin(page, baseURL);
	const { ids: saved } = await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");

	const from = await page.getByRole("button", { name: "Reorder Third" }).boundingBox();
	const to = await page.getByRole("button", { name: "Reorder First" }).boundingBox();
	if (!from || !to) throw new Error("drag handles are not visible");
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	// Well above the list: the dragged copy stops at the list's top edge.
	await page.mouse.move(to.x + to.width / 2, 5, { steps: 12 });
	await expect.poll(() => copyAboveList(page)).toBeLessThan(4);
	await page.mouse.up();

	await expect.poll(() => shown(page)).toEqual(["third", "first", "second"]);
	await expect.poll(saved).toEqual(["third", "first", "second"]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a block moves without dragging, and stays put when the save fails", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const blocks = await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");
	await choose(page, "First", "Move down");
	await expect.poll(() => shown(page)).toEqual(["second", "first", "third"]);
	await expect.poll(blocks.ids).toEqual(["second", "first", "third"]);
	await expect(page.getByRole("button", { name: "More actions for First" })).toBeFocused();
	await expect(page.getByRole("status").filter({ hasText: /First.*2 of 3/ })).toBeAttached();

	// One tap each, with the same answer.
	await page.getByRole("button", { name: "More actions for Third" }).click();
	await page.getByRole("menuitem", { name: "Move to top" }).click();
	await expect.poll(blocks.ids).toEqual(["third", "second", "first"]);

	await answerApi(page, {
		"blocks.reorder": () => {
			throw new ApiError("INTERNAL_SERVER_ERROR");
		},
	});
	await choose(page, "Third", "Move to bottom");
	await expect(page.getByText("Couldn't save the new order. Try again.")).toBeVisible();
	await expect.poll(() => shown(page)).toEqual(["third", "second", "first"]);
	await page.unrouteAll({ behavior: "wait" });
});

test("deleting a block keeps keyboard focus in the list", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");

	const dialog = page.getByRole("alertdialog");
	const confirmDelete = dialog.getByRole("button", { name: "Delete block" });
	// Cancelling hands focus back to the button that asked.
	await choose(page, "Third", "Delete");
	await dialog.getByRole("button", { name: "Cancel" }).press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.getByRole("button", { name: "More actions for Third" })).toBeFocused();

	// Enter held past the key-repeat delay must not open the block focus lands on.
	await choose(page, "First", "Delete");
	await confirmDelete.focus();
	await page.keyboard.down("Enter");
	const next = page.getByRole("button", { name: "Edit Second" });
	await expect(next).toBeFocused();
	await page.keyboard.down("Enter");
	await page.keyboard.down("Enter");
	await page.keyboard.up("Enter");
	await expect(next).toBeFocused();
	await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveCount(0);

	// The last row hands focus to the row before it, and the last block to the empty page.
	await choose(page, "Third", "Delete");
	await confirmDelete.press("Enter");
	await expect(next).toBeFocused();
	await choose(page, "Second", "Delete");
	await confirmDelete.press("Enter");
	await expect(page.getByRole("heading", { name: "Add your first link" })).toBeFocused();
	await page.unrouteAll({ behavior: "wait" });
});

test("Undo is still there a minute after a delete, and works", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const blocks = await mockBlocks(page, ["First", "Second", "Third"]);
	await page.clock.install();
	await page.goto("/admin/links");
	await page.getByRole("button", { name: "More actions for Second" }).click();
	await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
	await page.getByRole("alertdialog").getByRole("button", { name: "Delete block" }).click();
	await expect.poll(blocks.ids).toEqual(["first", "third"]);
	// Nothing hovered, nothing focused.
	await page.mouse.move(0, 0);
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
	await page.clock.runFor(61_000);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect.poll(() => shown(page)).toEqual(["first", "second", "third"]);
	expect(blocks.ids()).toEqual(["first", "second", "third"]);
	await page.unrouteAll({ behavior: "wait" });
});

test("an Undo toast does not cover the menu of a row", async ({ page, baseURL }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize({ width: 390, height: 844 });
	const titles = Array.from({ length: 8 }, (_, i) => `Block ${i + 1}`);
	const { ids } = await mockBlocks(page, titles);
	const all = ids();
	await page.goto("/admin/links");
	await page.getByRole("button", { name: "More actions for Block 1" }).click();
	await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
	await page.getByRole("alertdialog").getByRole("button", { name: "Delete block" }).click();
	const undo = page.getByRole("button", { name: "Undo" });
	await expect(undo).toBeVisible();

	// The page hands focus to the next row first. A menu opened before that is closed by it.
	await expect(page.getByRole("button", { name: "Edit Block 2" })).toBeFocused();
	for (const title of titles.slice(1)) {
		await page.getByRole("button", { name: `More actions for ${title}` }).press("Enter");
		await expect(page.getByRole("menuitem").first()).toBeFocused();
		// Polled: the menu may still be moving into place.
		await expect
			.poll(
				() =>
					page.evaluate(() =>
						[...document.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')]
							.filter((item) => {
								const { x, y, width, height } = item.getBoundingClientRect();
								return !item.contains(document.elementFromPoint(x + width / 2, y + height / 2));
							})
							.map((item) => item.textContent),
					),
				title,
			)
			.toEqual([]);
		await page.keyboard.press("Escape");
		await expect(page.getByRole("menu")).toHaveCount(0);
	}

	await undo.click();
	await expect.poll(() => shown(page)).toEqual(all);
	await page.unrouteAll({ behavior: "wait" });
});
