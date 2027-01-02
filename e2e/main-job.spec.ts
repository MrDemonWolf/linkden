import { expect, type Page, test } from "@playwright/test";
import { devLogin } from "./dev-login";

// The whole job on the real API: paste, save, add, see it live, move, hide,
// schedule, delete, undo. It writes, so it has a switch of its own on top of
// PW_ADMIN_REVIEW, names its blocks so nobody takes them for content, and
// deletes them at the end, also when it fails.
const NAME = "guards e2e main job";
const FIRST = `${NAME}: first link`;
const SECOND = `${NAME}: second link`;
/** The only two blocks this test makes, and the only two it deletes. */
const OWN = [
	[FIRST, "example.com/e2e-main-job-1"],
	[SECOND, "example.com/e2e-main-job-2"],
] as const;
/** For reads that load the public page each time: a cold dev server takes a while. */
const patient = expect.configure({ timeout: 30_000 });

async function removeOwn(page: Page, origin: string) {
	const list = await page.request.get("/trpc/blocks.list");
	const blocks: Array<{ id: string; title: string | null; url: string | null }> = (
		await list.json()
	).result.data;
	for (const { id, title, url } of blocks)
		if (OWN.some(([name, address]) => title === name || url === `https://${address}`)) {
			const answer = await page.request.post("/trpc/blocks.delete", {
				headers: { origin },
				data: { id },
			});
			// Soft: in `finally` a hard failure would hide the one that came first.
			expect.soft(answer.ok(), `${title} was not deleted`).toBe(true);
		}
}

test("a link from paste to the page, and everything after", async ({ page, baseURL, isMobile }) => {
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	test.skip(process.env.PW_ADMIN_WRITES !== "1", "Writes to the database: PW_ADMIN_WRITES=1");
	test.skip(isMobile, "Once is enough: two at a time would share one list");
	test.setTimeout(240_000); // One of these minutes is the wait before Undo.
	await devLogin(page, baseURL, { writes: true });
	const { origin } = new URL(baseURL as string);
	await removeOwn(page, origin);

	const visitor = await page.context().newPage();
	const live = async () => {
		await visitor.goto("/");
		return visitor
			.locator(".ld-blocks")
			.getByRole("link")
			.allInnerTexts()
			.then((all) => [FIRST, SECOND].filter((title) => all.some((text) => text.includes(title))));
	};
	const order = async () => {
		const rows = page.getByRole("list", { name: "Page blocks" }).getByRole("listitem");
		return (await rows.allInnerTexts()).flatMap((text) =>
			[FIRST, SECOND].filter((title) => text.includes(title)),
		);
	};
	const row = (title: string) => ({
		edit: page.getByRole("button", { name: `Edit ${title}` }),
		show: page.getByRole("switch", { name: `Show ${title} on page` }),
		choose: async (item: string) => {
			await page.getByRole("button", { name: `More actions for ${title}` }).click();
			await page.getByRole("menuitem", { name: item, exact: true }).click();
		},
	});
	const save = page.getByRole("button", { name: "Save changes" });

	try {
		await page.goto("/admin/links");
		await expect(
			page.getByText(/^Your page updates as soon as you save/),
			"Needs direct mode",
		).toBeVisible({ timeout: 15_000 });
		for (const [title, address] of OWN) {
			const paste = page.getByRole("textbox", { name: "Paste a link" });
			// An empty page shows it at once. The list may come after the header, so wait for one of the two.
			const add = page.getByRole("button", { name: "Add block" });
			await expect(paste.or(add).first()).toBeVisible();
			if (!(await paste.isVisible())) await add.click();
			await paste.fill(address);
			await paste.press("Enter");
			await page.getByRole("textbox", { name: "Title (optional)", exact: true }).fill(title);
			await save.click();
			await expect(row(title).edit).toBeVisible();
			// A draft is not on the page, and the message about it has the next step.
			expect(await live()).not.toContain(title);
			await page.bringToFront();
			await page.getByRole("button", { name: "Add to page", exact: true }).last().click();
			await patient.poll(live).toContain(title);
			await page.bringToFront();
		}
		expect(await live()).toEqual([FIRST, SECOND]);

		await row(SECOND).choose("Move up");
		await expect.poll(order).toEqual([SECOND, FIRST]);
		const top = async (title: string) =>
			(await visitor.getByRole("link", { name: title }).boundingBox())?.y ?? 0;
		await patient
			.poll(async () => {
				await live();
				return (await top(SECOND)) < (await top(FIRST));
			})
			.toBe(true);

		await row(SECOND).show.click();
		await patient.poll(live).toEqual([FIRST]);
		await row(SECOND).show.click();
		await patient.poll(live).toEqual([FIRST, SECOND]);

		await row(SECOND).edit.click();
		await page.getByRole("button", { name: "Schedule" }).click();
		await page.getByLabel(/^Starts?\b/).fill("2099-01-01T09:00");
		await save.click();
		await expect(row(SECOND).edit).toBeVisible();
		await patient.poll(live).toEqual([FIRST]);

		await page.bringToFront();
		await row(FIRST).choose("Delete");
		await page.getByRole("alertdialog").getByRole("button", { name: "Delete block" }).click();
		// The open question hides the list from role queries, so the row counts only once it has closed.
		await expect(page.getByRole("alertdialog")).toHaveCount(0);
		await expect(row(FIRST).edit).toHaveCount(0);
		await patient.poll(live).toEqual([]);
		await page.bringToFront();
		await page.mouse.move(0, 0);
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.waitForTimeout(60_000);
		await page.getByRole("button", { name: "Undo" }).click();
		// The row is back when the server has answered, which a busy development server does late.
		await patient(row(FIRST).edit).toBeVisible();
		await patient.poll(live).toEqual([FIRST]);
		expect(await order()).toEqual([SECOND, FIRST]);
	} finally {
		await removeOwn(page, origin);
	}
});
