import { expect, type Page, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";
import { ApiError, answerApi, blocksInMemory, type TestBlock } from "./editor-api";
import { slowPress } from "./page-checks";

/** The Blocks page over a list in memory: nothing is written to the developer's database. */
async function openBlocks(page: Page, blocks: Partial<TestBlock>[]) {
	const memory = blocksInMemory(blocks);
	const writes = await answerApi(page, memory.answers);
	await page.goto("/admin/links");
	return { ...memory, writes };
}

const WIDE = { width: 1280, height: 900 };
const NARROW = { width: 800, height: 900 };
const shop = { id: "shop", title: "Shop", url: "https://example.com/shop" };
// A link's title is optional, a heading's is not.
const title = (page: Page) => page.getByRole("textbox", { name: /^Title( \(optional\))?$/ });
/** "Save changes" in both sizes: phones see "Save". */
const save = (page: Page) => page.getByRole("button", { name: "Save changes" });
const question = (page: Page) => page.getByRole("alertdialog");

test("unsaved block edits survive layout changes and canceled deletion", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(WIDE);
	const { writes } = await openBlocks(page, [
		{ title: "Layout fixture", type: "header", status: "draft" },
	]);
	await page.getByRole("button", { name: "Edit Layout fixture" }).click();

	// Wide: in the work column, in place of the list and outside the preview.
	await expect(page.getByRole("heading", { name: "Edit heading", level: 2 })).toBeVisible();
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(page.getByRole("list", { name: "Page blocks" })).toHaveCount(0);
	await expect(page.getByRole("complementary", { name: "Preview" })).toBeVisible();
	await expect(
		page.getByRole("complementary", { name: "Preview" }).getByRole("textbox"),
	).toHaveCount(0);
	await title(page).fill("Desktop draft");

	await page.setViewportSize(NARROW);
	const sheet = page.getByRole("dialog", { name: "Edit heading" });
	await expect(sheet.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
		"Desktop draft",
	);
	await title(page).fill("Tablet draft");
	await sheet.getByRole("button", { name: "Advanced" }).click();
	const settings = page.getByRole("textbox", { name: "Block settings as JSON" });
	await settings.fill("{ half typed");
	await sheet.getByRole("button", { name: "Delete block" }).press("Enter");
	await question(page).getByRole("button", { name: "Cancel" }).click();
	await expect(title(page)).toHaveValue("Tablet draft");
	await expect(settings).toHaveValue("{ half typed");

	await page.setViewportSize(WIDE);
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(title(page)).toHaveValue("Tablet draft");
	await expect(settings).toHaveValue("{ half typed");
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a pasted address becomes a link", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const { rows } = await openBlocks(page, []);
	// A rate-limited session check retries for up to 11s before the page shows.
	await expect(page.getByRole("heading", { name: "Add your first link" })).toBeVisible({
		timeout: 15_000,
	});

	const address = page.getByRole("textbox", { name: "Paste a link" });
	await address.fill("example.com/first");
	await address.press("Enter");
	await expect(page.getByRole("textbox", { name: "Address" })).toHaveValue(
		"https://example.com/first",
	);
	await title(page).fill("My first link");
	await save(page).click();
	await expect(page.getByRole("button", { name: "Edit My first link" })).toBeVisible();
	expect(rows()).toMatchObject([
		{ title: "My first link", url: "https://example.com/first", status: "draft" },
	]);

	await page.getByRole("button", { name: "Add 1 draft to page" }).click();
	await expect.poll(() => rows()[0]?.status).toBe("published");
	// While the request runs the button is still there, named "Adding…".
	await expect(
		page.getByRole("button", { name: /^(Add \d+ drafts? to page|Adding…)$/ }),
	).toHaveCount(0);
	await page.unrouteAll({ behavior: "wait" });
});

test("on a phone the toast of a new draft stays above the editor's footer", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(true));
	await openBlocks(page, []);
	const address = page.getByRole("textbox", { name: "Paste a link" });
	await address.fill("example.com/first");
	await address.press("Enter");
	await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
	// Polled, because the sheet and the toast slide in.
	await expect
		.poll(() =>
			page.evaluate(() => {
				const toast = document.querySelector("[data-sonner-toast]");
				const footer = document.querySelector("[role=dialog] [data-save-surface]");
				return toast && footer
					? footer.getBoundingClientRect().top - toast.getBoundingClientRect().bottom
					: null;
			}),
		)
		.toBeGreaterThanOrEqual(7);
	await page.unrouteAll({ behavior: "wait" });
});

test("a failed save says why, keeps the text and works on the next try", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const { rows, answers } = await openBlocks(page, [shop]);
	await page.getByRole("button", { name: "Edit Shop" }).click();

	// A wrong field comes first, and Save goes to it.
	await title(page).fill("New shop");
	const address = page.getByRole("textbox", { name: "Address" });
	await address.fill("not an address");
	await save(page).click();
	await expect(address).toBeFocused();
	await expect(address).toHaveAttribute("aria-invalid", "true");
	await expect(page.getByRole("button", { name: "1 field needs fixing" })).toBeVisible();
	await address.fill("https://example.com/new");

	await answerApi(page, {
		"blocks.update": () => {
			throw new ApiError("INTERNAL_SERVER_ERROR");
		},
	});
	await save(page).click();
	await expect(
		page.getByText(/^Couldn't save\..*Your changes are still here\.$/).last(),
	).toBeVisible();
	await expect(title(page)).toHaveValue("New shop");
	expect(rows()[0]?.title).toBe("Shop");

	await answerApi(page, answers);
	await page.getByRole("button", { name: "Try again" }).click();
	await expect(page.getByRole("button", { name: "Edit New shop" })).toBeVisible();
	expect(rows()[0]).toMatchObject({ title: "New shop", url: "https://example.com/new" });
	await page.unrouteAll({ behavior: "wait" });
});

test("leaving with changes asks first, by link, by Back and by Close", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const { writes } = await openBlocks(page, [shop]);
	const edit = page.getByRole("button", { name: "Edit Shop" });
	await edit.click();
	await title(page).fill("Unsaved title");
	const leave = [
		() => page.goBack(),
		() =>
			page
				.getByRole("button", { name: isMobile ? "Close" : "Back to blocks", exact: true })
				.click(),
	];
	for (const way of leave) {
		await way();
		await expect(question(page)).toBeVisible();
		await question(page).getByRole("button", { name: "Keep editing" }).click();
		await expect(question(page)).toHaveCount(0);
		await expect(title(page)).toHaveValue("Unsaved title");
	}
	await leave[1]?.();
	await question(page).getByRole("button", { name: "Discard changes" }).click();
	await expect(edit).toBeFocused();

	// A page form asks too, before its own links and before Back.
	await page.getByRole("link", { name: "Profile", exact: true }).click();
	const bio = page.getByRole("textbox", { name: "Bio" });
	await bio.fill("Unsaved bio");
	await page.getByRole("link", { name: "Social links" }).click();
	await expect(question(page)).toContainText("Leave without saving?");
	await question(page).getByRole("button", { name: "Keep editing" }).click();
	await expect(page).toHaveURL(/\/admin\/links\/profile$/);
	await expect(bio).toHaveValue("Unsaved bio");
	await page.getByRole("link", { name: "Social links" }).click();
	await question(page).getByRole("button", { name: "Leave page" }).click();
	await expect(page).toHaveURL(/\/admin\/links\/social$/);
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a block changed elsewhere asks, and Save my version keeps the other changes", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const { rows, answers, writes } = await openBlocks(page, [shop]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	await title(page).fill("My title");

	const other = "https://example.com/other";
	Object.assign(rows()[0] as TestBlock, { url: other });
	let isFirst = true;
	const later = await answerApi(page, {
		...answers,
		"blocks.update": (input, real) => {
			if (!isFirst) return answers["blocks.update"]?.(input, real);
			isFirst = false;
			throw new ApiError("CONFLICT");
		},
	});
	await save(page).click();
	await expect(question(page)).toContainText("This block changed somewhere else");
	expect(rows()[0]).toMatchObject({ title: "Shop", url: other });
	await question(page).getByRole("button", { name: "Save my version" }).click();
	await expect(page.getByRole("button", { name: "Edit My title" })).toBeVisible();
	expect(rows()[0]).toMatchObject({ title: "My title", url: other });
	expect(later).toHaveLength(2);
	expect(later[1]?.input).not.toHaveProperty("url");
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a block deleted elsewhere says so and leaves the text to copy", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await openBlocks(page, [shop]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	await title(page).fill("Typed before it went");
	await answerApi(page, {
		"blocks.list": () => [],
		"blocks.update": () => {
			throw new ApiError("NOT_FOUND");
		},
	});
	await save(page).click();
	await expect(
		page.getByText(/^Couldn't save\. This block was deleted in another tab/).last(),
	).toBeVisible();
	await expect(title(page)).toHaveValue("Typed before it went");
	// After a failed save the button is named "Try again".
	await expect(page.getByRole("button", { name: /^(Save changes|Try again)$/ })).toHaveCount(0);
	// Save is gone, so Discard gets its focus. By keyboard: on phones the dev tools' button lies on it.
	const discard = page.getByRole("button", { name: "Discard", exact: true });
	await expect(discard).toBeFocused();
	await discard.press("Enter");
	await question(page).getByRole("button", { name: "Discard changes" }).click();
	await expect(page.getByRole("heading", { name: "Add your first link" })).toBeVisible();
	await page.unrouteAll({ behavior: "wait" });
});

test("a half-typed end time is never saved as none", async ({ page, baseURL, isMobile }) => {
	test.skip(isMobile, "A phone picks the time in its own dialog");
	await devLogin(page, baseURL);
	await page.setViewportSize(WIDE);
	const { writes } = await openBlocks(page, [
		{ ...shop, scheduledEnd: "2099-03-04T10:30:00.000Z" },
	]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	await title(page).fill("New shop");
	await page.getByRole("button", { name: "Schedule" }).click();
	const ends = page.getByLabel(/^Ends?\b/);
	await ends.focus();
	await page.keyboard.press("Backspace");
	await save(page).click();
	await expect(ends).toBeFocused();
	await expect(ends).toHaveAttribute("aria-invalid", "true");
	await expect(page.getByText("Enter the whole date and time, or clear it.").first()).toBeVisible();
	expect(writes).toEqual([]);

	await page.getByRole("button", { name: "Clear schedule" }).click();
	await save(page).click();
	await expect(page.getByRole("button", { name: "Edit New shop" })).toBeVisible();
	expect(writes).toMatchObject([
		{ procedure: "blocks.update", input: { title: "New shop", scheduledEnd: null } },
	]);
	await page.unrouteAll({ behavior: "wait" });
});

test("in the sheet a date's error shows above the footer once the field is left", async ({
	page,
	baseURL,
	isMobile,
}) => {
	test.skip(isMobile, "A phone picks the time in its own dialog");
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(true));
	await openBlocks(page, [shop]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	await page.getByRole("button", { name: "Schedule" }).click();
	const ends = page.getByLabel(/^Ends?\b/);
	for (const how of ["mouse", "keyboard"]) {
		// The field stands just above the footer, with no room under it.
		await ends.evaluate((field) => {
			const body = field.closest("[data-block-editor]")!;
			const footer = body.querySelector("[data-save-surface]")!;
			body.scrollTop +=
				field.getBoundingClientRect().bottom - footer.getBoundingClientRect().top + 10;
		});
		// `click()` would scroll the field first.
		const box = (await ends.boundingBox())!;
		await (how === "mouse" ? page.mouse.click(box.x + 20, box.y + 20) : ends.focus());
		// Not through the field, which would focus it again.
		await page.keyboard.type("05");
		await ends.blur();
		const error = page.getByText("Enter the whole date and time, or clear it.").first();
		await expect(error, how).toBeVisible();
		await expect
			.poll(() =>
				error.evaluate(
					(text) =>
						document.querySelector("[role=dialog] [data-save-surface]")!.getBoundingClientRect()
							.top - text.getBoundingClientRect().bottom,
				),
			)
			.toBeGreaterThanOrEqual(0);
		await page.getByRole("button", { name: "Clear schedule" }).click();
	}
	await page.unrouteAll({ behavior: "wait" });
});

test("in the sheet the JSON error shows above the footer once the box is left", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(true));
	// So short that no browser holds the scroll position when the notice comes in above the fields.
	const { writes } = await openBlocks(page, [{ title: "Short", type: "header" }]);
	await page.getByRole("button", { name: "Edit Short" }).click();
	const sheet = page.getByRole("dialog", { name: "Edit heading" });
	await sheet.getByRole("button", { name: "Advanced" }).click();
	await sheet.getByRole("textbox", { name: "Block settings as JSON" }).fill("{x");
	await sheet.getByRole("heading", { name: "Edit heading" }).click();
	await expect(sheet.getByText(/^The fields below are locked/)).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(() => {
				const error = document.getElementById("edit-config-error");
				const footer = document.querySelector("[role=dialog] [data-save-surface]");
				return error && footer
					? footer.getBoundingClientRect().top - error.getBoundingClientRect().bottom
					: null;
			}),
		)
		.toBeGreaterThanOrEqual(0);
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("one press straight from a broken JSON box reaches the button under it", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);
	const { writes } = await openBlocks(page, [{ title: "Short", type: "header" }]);
	const settings = page.getByRole("textbox", { name: "Block settings as JSON" });
	for (const name of ["Undo my changes to these settings", "Delete block"]) {
		await page.goto("/admin/links");
		await page.getByRole("button", { name: "Edit Short" }).click();
		await page.getByRole("button", { name: "Advanced" }).click();
		const saved = await settings.inputValue();
		await settings.fill("{x");
		await slowPress(page, page.getByRole("button", { name }));
		if (name === "Delete block") {
			await question(page).getByRole("button", { name: "Cancel" }).click();
			await expect(settings).toHaveValue("{x");
		} else {
			await expect(settings).toHaveValue(saved);
			await expect(settings).toBeFocused();
		}
	}
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("one press straight from a broken card link adds or removes a link", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);
	const urls = ["a", "b"].map((label) => ({ label, url: `https://${label}.example` }));
	const { writes } = await openBlocks(page, [
		{ title: "Card", type: "vcard", config: JSON.stringify({ fullName: "Ann", urls }) },
	]);
	const addresses = page.getByRole("textbox", { name: /^Link \d address$/ });
	for (const [name, left] of [
		["Add a link", 3],
		["Remove link 2", 1],
	] as const) {
		await page.goto("/admin/links");
		// By key: on a phone the row's middle is under "Contact cards are off" when they are.
		await page.getByRole("button", { name: "Edit Card" }).press("Enter");
		await expect(addresses).toHaveCount(2);
		await addresses.first().fill("not a link x");
		await slowPress(page, page.getByRole("button", { name }));
		await expect(addresses).toHaveCount(left);
	}
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("one press straight from a wrong value turns a switch and opens a list", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);
	const { writes } = await openBlocks(page, [
		{ title: "Shop", url: shop.url },
		{
			title: "Film",
			type: "embed",
			embedType: "youtube",
			embedUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
		},
	]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	const address = page.getByRole("textbox", { name: "Address" });
	await address.fill("not valid");
	await slowPress(page, page.getByRole("switch", { name: "Highlight" }));
	await expect(address).toHaveAttribute("aria-invalid", "true");
	await expect(page.getByRole("switch", { name: "Highlight" })).toBeChecked();

	await page.goto("/admin/links");
	await page.getByRole("button", { name: "Edit Film" }).click();
	// On a phone, Chrome and Firefox scroll along with the error above. Here they don't.
	const showTitle = page.getByRole("switch", { name: "Show title" });
	const wasShown = await showTitle.isChecked();
	await title(page).fill("x".repeat(2500));
	await slowPress(page, showTitle);
	await expect(title(page)).toHaveAttribute("aria-invalid", "true");
	await expect(showTitle).toBeChecked({ checked: !wasShown });
	// An open list hides the page behind it from screen readers.
	const video = page.getByRole("textbox", { name: /^Link to the video/, includeHidden: true });
	const shape = page.getByRole("combobox", { name: "Shape", includeHidden: true });
	await video.fill("not valid");
	await slowPress(page, shape);
	await expect(video).toHaveAttribute("aria-invalid", "true");
	await expect(shape).toHaveAttribute("aria-expanded", "true");
	await page.getByRole("option", { name: "Classic (4:3)" }).click({ delay: 50 });
	await expect(shape).toHaveAttribute("aria-expanded", "false");
	await expect(shape).toHaveText("Classic (4:3)");
	expect(writes).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a part of a saved end time can be erased and typed again", async ({
	page,
	baseURL,
	isMobile,
}) => {
	test.skip(isMobile, "A phone picks the time in its own dialog");
	await devLogin(page, baseURL);
	await page.setViewportSize(WIDE);
	const { writes } = await openBlocks(page, [
		{ ...shop, scheduledEnd: "2099-03-04T10:30:00.000Z" },
	]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	await page.getByRole("button", { name: "Schedule" }).click();
	const ends = page.getByLabel(/^Ends?\b/);
	const rest = (await ends.inputValue()).slice("2099-03".length);
	await ends.focus();
	await page.keyboard.press("Backspace");
	await save(page).click();
	await expect(ends).toBeFocused();
	await expect(ends).toHaveAttribute("aria-invalid", "true");
	expect(writes).toEqual([]);

	// Only the month is typed: the day, the year and the time are still in the field.
	await page.keyboard.press("0");
	await page.keyboard.press("5");
	await expect(ends).toHaveValue(`2099-05${rest}`);
	await save(page).click();
	await expect(page.getByRole("button", { name: "Edit Shop" })).toBeVisible();
	const scheduledEnd = new Date(`2099-05${rest}`).toISOString();
	expect(writes).toMatchObject([{ procedure: "blocks.update", input: { scheduledEnd } }]);
	await page.unrouteAll({ behavior: "wait" });
});

test("one press on Clear schedule empties a half-typed time", async ({
	page,
	baseURL,
	isMobile,
}) => {
	test.skip(isMobile, "A phone picks the time in its own dialog");
	await devLogin(page, baseURL);
	await page.setViewportSize(WIDE);
	const { writes } = await openBlocks(page, [
		{ ...shop, scheduledEnd: "2099-03-04T10:30:00.000Z" },
	]);
	await page.getByRole("button", { name: "Edit Shop" }).click();
	await page.getByRole("button", { name: "Schedule" }).click();
	const starts = page.getByLabel(/^Starts?\b/);
	const ends = page.getByLabel(/^Ends?\b/);
	// Only the browser knows of the typed part: the value is "" with it and without it.
	const isHalfTyped = () =>
		starts.evaluate((field) => (field as HTMLInputElement).validity.badInput);
	await starts.focus();
	await page.keyboard.press("5");
	expect(await isHalfTyped()).toBe(true);

	await page.getByRole("button", { name: "Clear schedule" }).click();
	await expect(starts).toBeFocused();
	await expect(ends).toHaveValue("");
	expect(await isHalfTyped()).toBe(false);
	await title(page).focus();
	expect(await isHalfTyped()).toBe(false);
	await expect(starts).not.toHaveAttribute("aria-invalid", "true");

	await save(page).click();
	await expect(page.getByRole("button", { name: "Edit Shop" })).toBeVisible();
	expect(writes).toMatchObject([{ procedure: "blocks.update", input: { scheduledEnd: null } }]);
	expect(writes[0]?.input).not.toHaveProperty("scheduledStart");
	await page.unrouteAll({ behavior: "wait" });
});

test("a half-typed birthday is never saved as none, and its other parts stay", async ({
	page,
	baseURL,
	isMobile,
}) => {
	test.skip(isMobile, "A phone picks the date in its own dialog");
	await devLogin(page, baseURL);
	await page.setViewportSize(WIDE);
	const { writes } = await openBlocks(page, [
		{
			id: "card",
			type: "vcard",
			title: "Save my contact",
			config: JSON.stringify({ fullName: "Rowan Ellis", birthday: "1990-05-12" }),
		},
	]);
	await page.getByRole("button", { name: "Edit Save my contact" }).click();
	const birthday = page.getByLabel("Birthday");
	await birthday.focus();
	await page.keyboard.press("Backspace");
	await save(page).click();
	await expect(birthday).toBeFocused();
	await expect(birthday).toHaveAttribute("aria-invalid", "true");
	await expect(page.getByText("Enter the whole date, or clear it.").first()).toBeVisible();
	expect(writes).toEqual([]);

	// Only the month is typed: the day and the year are still in the field.
	await page.keyboard.press("0");
	await page.keyboard.press("7");
	await expect(birthday).toHaveValue("1990-07-12");
	await save(page).click();
	await expect(page.getByRole("button", { name: "Edit Save my contact" })).toBeVisible();
	const sent = writes.map(({ input }) => JSON.parse((input as { config: string }).config));
	expect(sent).toMatchObject([{ birthday: "1990-07-12" }]);
	await page.unrouteAll({ behavior: "wait" });
});

test("a saved birthday that is no date stays when its field is only visited", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const { rows } = await openBlocks(page, [
		{
			id: "card",
			type: "vcard",
			title: "Save my contact",
			config: JSON.stringify({ fullName: "Rowan Ellis", birthday: "12.05.1990" }),
		},
	]);
	// By key: on a phone the row's middle is under "Contact cards are off" when they are.
	await page.getByRole("button", { name: "Edit Save my contact" }).press("Enter");
	// The field can't show it, and reads "" as it does after a clearing.
	await page.getByLabel("Birthday").focus();
	await page.getByLabel("Nickname").fill("Ro");
	await save(page).click();
	await expect
		.poll(() => JSON.parse(rows()[0]?.config ?? "{}"))
		.toMatchObject({ nickname: "Ro", birthday: "12.05.1990" });
	await page.unrouteAll({ behavior: "wait" });
});
