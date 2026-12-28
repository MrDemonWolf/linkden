import { expect, type Page, test } from "@playwright/test";
import { devLogin } from "./dev-login";

/**
 * Serves the block list from memory and answers reorder and delete from it, so
 * nothing is written to the developer's database. Every other write stays blocked.
 */
async function mockBlocks(page: Page, titles: string[]) {
	let blocks = titles.map((title, position) => ({
		id: title.toLowerCase(),
		title,
		type: "header",
		position,
		isEnabled: true,
		status: "published",
		config: "{}",
	}));
	await page.route("**/trpc/**", async (route) => {
		const request = route.request();
		const procedures = new URL(request.url()).pathname.split("/").pop()?.split(",") ?? [];
		if (request.method() === "GET") {
			if (!procedures.includes("blocks.list")) return route.continue();
			// A list asked for on its own is answered at once, as fast as a refetch can be.
			if (procedures.length === 1) return route.fulfill({ json: [{ result: { data: blocks } }] });
			const response = await route.fetch();
			const body = await response.json();
			body[procedures.indexOf("blocks.list")] = { result: { data: blocks } };
			return route.fulfill({ response, json: body });
		}
		const input = request.postDataJSON()?.["0"];
		if (procedures.join() === "blocks.reorder") {
			for (const moved of input as Array<{ id: string; position: number }>) {
				const block = blocks.find((b) => b.id === moved.id);
				if (block) block.position = moved.position;
			}
			blocks.sort((a, b) => a.position - b.position);
		} else if (procedures.join() === "blocks.delete") {
			blocks = blocks.filter((b) => b.id !== input.id);
		} else {
			return route.abort();
		}
		return route.fulfill({ json: [{ result: { data: { success: true } } }] });
	});
	return () => blocks.map((b) => b.id);
}

const shown = (page: Page) =>
	page
		.getByRole("list", { name: "Page blocks" })
		.getByRole("listitem")
		.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-block-id")));

/** How far the dragged copy of a row reaches above the list, in pixels. */
const copyAboveList = (page: Page, handle: string) =>
	page.evaluate((handle) => {
		const list = document.querySelector("ul[aria-label='Page blocks']");
		const copy = Array.from(document.querySelectorAll(`button[aria-label="${handle}"]`)).find(
			(button) => !list?.contains(button),
		);
		if (!list || !copy) return Number.NaN;
		return list.getBoundingClientRect().top - copy.getBoundingClientRect().top;
	}, handle);

test("a block moves down the list by keyboard", async ({ page, baseURL }) => {
	await devLogin(page, baseURL);
	const saved = await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");

	const handle = page.getByRole("button", { name: "Reorder First" });
	const status = (text: string) => page.getByRole("status").filter({ hasText: text });
	await handle.focus();
	// A key still held from another control must not pick the row up.
	await handle.dispatchEvent("keydown", { key: "Enter", code: "Enter", repeat: true });
	await expect(handle).not.toHaveAttribute("aria-pressed", "true");
	await page.keyboard.press("Space");
	await expect(status("moved to position 1 of 3")).toBeAttached();
	// dnd-kit starts listening for arrow keys on a timer set at pick-up. A timer set now runs after it.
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
	const saved = await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");

	const from = await page.getByRole("button", { name: "Reorder Third" }).boundingBox();
	const to = await page.getByRole("button", { name: "Reorder First" }).boundingBox();
	if (!from || !to) throw new Error("drag handles are not visible");
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	// Well above the list: the dragged copy stops at the list's top edge.
	await page.mouse.move(to.x + to.width / 2, 5, { steps: 12 });
	await expect.poll(() => copyAboveList(page, "Reorder Third")).toBeLessThan(4);
	await page.mouse.up();

	await expect.poll(() => shown(page)).toEqual(["third", "first", "second"]);
	await expect.poll(saved).toEqual(["third", "first", "second"]);
	await page.unrouteAll({ behavior: "wait" });
});

test("deleting a block keeps keyboard focus in the list", async ({ page, baseURL }) => {
	await devLogin(page, baseURL);
	await mockBlocks(page, ["First", "Second", "Third"]);
	await page.goto("/admin/links");

	const dialog = page.getByRole("alertdialog");
	const confirmDelete = dialog.getByRole("button", { name: "Delete" });
	// Cancelling hands focus back to the button that asked.
	const askThird = page.getByRole("button", { name: "Delete Third" });
	await askThird.press("Enter");
	await dialog.getByRole("button", { name: "Cancel" }).press("Enter");
	await expect(dialog).toBeHidden();
	await expect(askThird).toBeFocused();

	// Enter held past the key-repeat delay must not open the block focus lands on.
	await page.getByRole("button", { name: "Delete First" }).press("Enter");
	await confirmDelete.focus();
	await page.keyboard.down("Enter");
	const next = page.getByRole("button", { name: "Edit Second" });
	await expect(next).toBeFocused();
	await page.keyboard.down("Enter");
	await page.keyboard.down("Enter");
	await page.keyboard.up("Enter");
	await expect(next).toBeFocused();
	await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveCount(0);

	// The last row hands focus to the row before it, and the last block to Add block.
	await askThird.press("Enter");
	await confirmDelete.press("Enter");
	await expect(next).toBeFocused();
	await page.getByRole("button", { name: "Delete Second" }).press("Enter");
	await confirmDelete.press("Enter");
	await expect(page.getByRole("button", { name: "Add block" })).toBeFocused();
	await page.unrouteAll({ behavior: "wait" });
});
