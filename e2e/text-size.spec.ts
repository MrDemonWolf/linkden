import { expect, type Page, test } from "@playwright/test";
import { devLogin } from "./dev-login";
import { answerApi, blocksInMemory } from "./editor-api";
import { damagedText, LARGE_TEXT, setBrowserTextSize, sideways, TEXT_SPACING } from "./page-checks";

// What a reader changes about the text (WCAG 1.4.4, 1.4.10 and 1.4.12), and the
// longest texts an owner can have. The data is the test's own.

const LONG_TITLE = "W".repeat(200);
const LONG_ADDRESS = `https://example.com/${"a".repeat(280)}`;
const LONG_NAME = "N".repeat(100);

const wait = async (page: Page) => {
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
	// The skeleton of LoadingRegion, then the previews' status. A status is not named by its text.
	await expect(page.locator('[aria-busy="true"][aria-hidden="true"]')).toHaveCount(0);
	await expect(page.getByRole("status").filter({ hasText: /^\s*Loading/ })).toHaveCount(0);
	await page.evaluate(() => document.fonts.ready);
};

/** Blocks, messages and a name; plain ones, or the longest there can be. */
async function fill(page: Page, isLong = false) {
	const memory = blocksInMemory([
		{ id: "shop", title: isLong ? LONG_TITLE : "Shop", url: LONG_ADDRESS },
		{ id: "bare", title: null, url: isLong ? LONG_ADDRESS : "https://example.com/" },
		{ id: "head", type: "header", title: "More of my work", status: "draft" },
		{
			id: "later",
			title: "Opens in spring",
			url: "https://example.com/spring",
			scheduledStart: "2099-03-01T09:00:00.000Z",
		},
	]);
	const message = {
		id: "grace",
		name: isLong ? LONG_NAME : "Grace Hopper",
		email: isLong ? `${"e".repeat(60)}@${"d".repeat(60)}.example.com` : "grace@example.com",
		message: isLong ? LONG_TITLE : "Do you still have room in the workshop?",
		phone: null,
		subject: null,
		company: null,
		whereMet: "Conference",
		rating: null,
		attending: null,
		guests: null,
		blockId: "form",
		blockTitle: isLong ? LONG_TITLE : "Write to me",
		isRead: true,
		createdAt: "2026-01-02T09:00:00.000Z",
		updatedAt: "2026-01-02T09:00:00.000Z",
	};
	await answerApi(page, {
		...memory.answers,
		"settings.getAll": async (_, real) => ({
			...((await real()) as object),
			...(isLong && { profile_name: LONG_NAME, avatar_url: "" }),
		}),
		"forms.list": () => [message],
		"forms.count": () => ({ total: 1 }),
		"forms.get": () => message,
		"forms.unreadCount": () => ({ count: 0 }),
	});
}

const screens = {
	Blocks: async (page: Page) => {
		await page.goto("/admin/links");
		await wait(page);
		await expect(page.getByRole("list", { name: "Page blocks" })).toBeVisible();
	},
	"the block editor": async (page: Page) => {
		await page.goto("/admin/links");
		await wait(page);
		await page.getByRole("button", { name: /^Edit (Shop|W{20})/ }).click();
		await expect(
			page.getByRole("textbox", { name: "Title (optional)", exact: true }),
		).toBeVisible();
	},
	Inbox: async (page: Page) => {
		await page.goto("/admin/inbox");
		await wait(page);
		await page
			.getByRole("list", { name: "Messages" })
			.getByRole("button", { name: /^(Grace|N{20})/ })
			.click();
		await expect(page.getByRole("article")).toBeVisible();
	},
};

test.beforeEach(({ isMobile }) => {
	test.skip(isMobile, "Sets its own widths");
});

/** Puts the style in every page that loads from now on. */
const always = (page: Page, css: string) =>
	page.addInitScript((css) => {
		document.addEventListener("DOMContentLoaded", () => {
			const style = document.createElement("style");
			style.textContent = css;
			document.head.appendChild(style);
		});
	}, css);

const CHANGES: Record<string, (page: Page) => Promise<unknown>> = {
	"text spacing": (page) => always(page, TEXT_SPACING),
	"text at 200% on the page": (page) => always(page, LARGE_TEXT),
	"text at 200% in the browser": (page) => setBrowserTextSize(page),
};

async function expectWhole(page: Page, where: string) {
	await expect.poll(() => damagedText(page), where).toEqual([]);
	expect(await sideways(page), where).toBeLessThanOrEqual(0);
}

/** Two panes or one follows the browser's text size, never the page's (5.7). At 200% two panes start at 2048px. */
const INBOX_WIDTHS: Record<string, number[]> = {
	"text at 200% on the page": [320],
	"text at 200% in the browser": [320, 1280, 2080],
};

for (const [name, open] of Object.entries(screens)) {
	for (const [what, change] of Object.entries(CHANGES))
		test(`${name} with ${what}: nothing is cut or overlaps`, async ({ page, baseURL }) => {
			await devLogin(page, baseURL);
			await fill(page);
			await change(page);
			const widths = (name === "Inbox" && INBOX_WIDTHS[what]) || [320, 1280];
			for (const width of widths) {
				await page.setViewportSize({ width, height: 900 });
				await open(page);
				// Both panes are really there, and the message has at least a phone's width.
				if (width === 2080) {
					await expect(page.getByRole("list", { name: "Messages" })).toBeVisible();
					const message = await page.getByRole("article").boundingBox();
					expect(message?.width).toBeGreaterThanOrEqual(320);
				}
				await expectWhole(page, `${width}px`);
			}
			await page.unrouteAll({ behavior: "wait" });
		});

	test(`${name} with the longest texts fits 320px`, async ({ page, baseURL }) => {
		await devLogin(page, baseURL);
		await fill(page, true);
		await page.setViewportSize({ width: 320, height: 700 });
		await open(page);
		await expect.poll(() => sideways(page)).toBeLessThanOrEqual(0);
		await expect.poll(() => damagedText(page)).toEqual([]);
		await page.unrouteAll({ behavior: "wait" });
	});
}

test("the check sees words cut across the way a box scrolls", async ({ page }) => {
	const box = (style: string, words: string) =>
		`<div style="width:60px;height:40px;white-space:pre;${style}">${words}</div>`;
	const long = "A label that is much too long";
	const tall = "One\nTwo\nThree\nFour\nFive\nSix";
	for (const [style, words, isCut] of [
		["overflow-x:hidden;overflow-y:auto", long, true],
		["overflow-x:auto;overflow-y:hidden", tall, true],
		["overflow-x:auto;overflow-y:hidden", long, false],
		["overflow-x:hidden;overflow-y:auto", tall, false],
		["overflow:auto", long, false],
	] as const) {
		await page.setContent(box(style, words));
		expect(await damagedText(page), `${style}: ${words}`).toHaveLength(isCut ? 1 : 0);
	}
});

for (const [what, change] of Object.entries(CHANGES))
	test(`sign-in with ${what}: nothing is cut or overlaps`, async ({ page }) => {
		// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
		test.skip(process.env.PW_ADMIN_REVIEW !== "1", "Requires an existing local review stack");
		await change(page);
		for (const width of [320, 1280]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto("/admin/login");
			await expect(page).toHaveURL(/\/admin\/login$/);
			// Both boxes are shown wrong, so their messages are held to it too.
			await page.getByRole("button", { name: "Sign in", exact: true }).click();
			await expect(page.getByRole("textbox", { name: "Email" })).toBeFocused();
			await expectWhole(page, `${width}px`);
		}
	});
