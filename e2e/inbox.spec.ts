import { expect, type Page, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";
import { ApiError, answerApi } from "./editor-api";

const message = (id: string, name: string, isRead: boolean, hour: number) => ({
	id,
	name,
	email: `${id}@example.com`,
	message: `A question from ${name}`,
	phone: null,
	subject: null,
	company: null,
	whereMet: null,
	rating: null,
	attending: null,
	guests: null,
	blockId: "form",
	blockTitle: "Write to me",
	isRead,
	createdAt: `2026-01-02T0${hour}:00:00.000Z`,
	updatedAt: `2026-01-02T0${hour}:00:00.000Z`,
});

/** Two messages in memory, one of them unread. */
async function openInbox(page: Page) {
	const rows = [
		message("grace", "Grace Hopper", false, 9),
		message("alan", "Alan Turing", true, 8),
	];
	const answers = {
		"forms.list": (input: unknown) => {
			const { isRead } = (input ?? {}) as { isRead?: boolean };
			return rows.filter((row) => isRead === undefined || row.isRead === isRead);
		},
		"forms.count": () => ({ total: rows.length }),
		"forms.get": (input: unknown) =>
			rows.find((row) => row.id === (input as { id: string }).id) ?? null,
		"forms.unreadCount": () => ({ count: rows.filter((row) => !row.isRead).length }),
		"forms.quota": async (_: unknown, real: () => Promise<unknown>) => real(),
		"forms.setRead": (input: unknown) => {
			const { id, ids, isRead } = input as { id?: string; ids?: string[]; isRead: boolean };
			for (const row of rows) if (row.id === id || ids?.includes(row.id)) row.isRead = isRead;
			return { success: true };
		},
	};
	const writes = await answerApi(page, answers);
	await page.goto("/admin/inbox");
	return { rows, answers, writes };
}

test("reading a message marks it as read and gives focus back to the list", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	const { rows } = await openInbox(page);
	const list = page.getByRole("list", { name: "Messages" });
	// A rate-limited session check retries for up to 11s before the page shows.
	await expect(list.getByRole("button", { name: "Alan Turing", exact: true })).toBeVisible({
		timeout: 15_000,
	});
	await list.getByRole("button", { name: "Grace Hopper unread" }).press("Enter");

	const open = page.getByRole("article", { name: "Grace Hopper" });
	await expect(open).toContainText("A question from Grace Hopper");
	await expect(open.getByRole("link", { name: /^Reply/ })).toHaveAttribute(
		"href",
		/^mailto:grace(@|%40)example\.com/,
	);
	await expect.poll(() => rows[0]?.isRead).toBe(true);
	await expect(page.getByRole("link", { name: "Inbox", exact: true })).toBeVisible();
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
	).toBeLessThanOrEqual(0);

	if (isMobile) await page.goBack();
	else await page.keyboard.press("Escape");
	await expect(list.getByRole("button", { name: "Grace Hopper", exact: true })).toBeFocused();
	await page.unrouteAll({ behavior: "wait" });
});

test("a message that can't be marked stays unread and says so", async ({
	page,
	baseURL,
	isMobile,
}) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await openInbox(page);
	await answerApi(page, {
		"forms.setRead": () => {
			throw new ApiError("INTERNAL_SERVER_ERROR");
		},
	});
	await page.getByRole("button", { name: "Grace Hopper unread" }).click();
	await expect(page.getByText("Couldn't mark the message as read. Try again.")).toBeVisible();
	await expect(page.getByRole("article")).toContainText("A question from Grace Hopper");
	await expect(page.getByRole("link", { name: "Inbox, 1 unread" })).toBeVisible();
	// The footer is the end of the page, so only its own room can lift the link over the toast.
	if (isMobile) {
		const link = page.getByRole("link", { name: /Powered by LinkDen/ });
		await link.focus();
		await expect
			.poll(async () => {
				const [foot, toast] = await Promise.all([
					link.boundingBox(),
					page.locator("[data-sonner-toast]").boundingBox(),
				]);
				return foot !== null && toast !== null && foot.y + foot.height <= toast.y;
			})
			.toBe(true);
	}
	await page.unrouteAll({ behavior: "wait" });
});
