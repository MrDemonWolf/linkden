import { expect, type Page, test } from "@playwright/test";
import { devLogin } from "./dev-login";
import { answerApi } from "./editor-api";

// Authenticated coverage against an existing admin's data. Opt in on a loopback
// stack with DEV_LOGIN=true; apart from the sign-in session it writes nothing.
test("admin destinations fit their viewport and retain the shared navigation", async ({
	page,
	baseURL,
}, info) => {
	test.setTimeout(180_000); // Visits all 13 destinations, including cold Next compilations.
	await devLogin(page, baseURL);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	// Every picture the editor itself asks another site for. Embeds load in their own frames.
	const outside = outsidePictures(page, baseURL as string);
	for (const route of [
		"links",
		"links/profile",
		"links/social",
		"design",
		"design/banner",
		"design/branding",
		"design/seo",
		"inbox",
		"settings",
		"settings/email",
		"settings/integrations",
		"settings/wallet",
		"settings/data",
	]) {
		await page.goto(`/admin/${route}`);
		// A rate-limited session check retries for up to 11s before the shell renders.
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
		await expect(
			page.getByRole("navigation", { name: "Main navigation", exact: true }),
		).toBeVisible();
		// The skeleton of LoadingRegion is there from the first draw; its status has no words for 150ms.
		await expect(page.locator('[aria-busy="true"][aria-hidden="true"]')).toHaveCount(0);
		// The previews' own status. A status is not named by its text, so `name` never matches one.
		await expect(page.getByRole("status").filter({ hasText: /^\s*Loading/ })).toHaveCount(0);
		await expect
			.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
			.toBeLessThanOrEqual(1);
		// A part that failed, or the whole page: both keep the frame and the heading.
		await expect(
			page.getByText(/couldn't load|failed to load|this page didn't load|page not found/i),
		).toHaveCount(0);
		if (["links/profile", "design", "inbox", "settings"].includes(route)) {
			await page.screenshot({
				path: info.outputPath(`${route.replaceAll("/", "-")}.png`),
				fullPage: true,
			});
		}
	}
	expect(errors).toEqual([]);

	// The owner may keep pictures on other sites. Any address they did not save is a lookup.
	const saved = new Set<string>();
	for (const procedure of ["settings.getAll", "blocks.list"]) {
		const response = await page.request.get(`/trpc/${procedure}`);
		expect(response.ok()).toBe(true);
		collectAddresses(await response.json(), saved);
	}
	expect([...outside].filter((address) => !saved.has(address))).toEqual([]);
	await page.unrouteAll({ behavior: "wait" });
});

test("one Escape closes the preview sheet", async ({ page, baseURL, isMobile }) => {
	test.skip(isMobile, "Sets its own widths");
	await devLogin(page, baseURL);
	await page.setViewportSize({ width: 820, height: 1180 });
	await page.goto("/admin/links");
	const show = page.getByRole("button", { name: "Show preview" });
	await expect(show).toBeVisible({ timeout: 15_000 });
	await show.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Preview" });
	await expect(dialog).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(show).toBeFocused();
});

test("the editor asks only for the saved photo, and the account button is never cut", async ({
	page,
	baseURL,
	isMobile,
}) => {
	test.skip(isMobile, "Sets its own widths");
	await devLogin(page, baseURL);
	await page.route("https://pictures.example/**", (route) => route.abort());
	let photo = "";
	await answerApi(page, {
		"settings.getAll": async (_, real) => ({
			...((await real()) as object),
			profile_name: "Ada Lovelace",
			avatar_url: photo,
			branding_logo_url: "",
		}),
		"settings.get": () => ({ value: null }),
		// As the server answers when the account has a picture left over from before.
		"public.getPage": async (_, real) => ({
			...((await real()) as object),
			blocks: [],
			profile: {
				name: "Ada Lovelace",
				bio: null,
				isVerified: false,
				image: photo || "https://pictures.example/account.png",
			},
		}),
		"blocks.list": () => [],
	});
	const outside = outsidePictures(page, baseURL as string);
	const account = page.getByRole("button", { name: /account menu$/ }).filter({ visible: true });

	for (photo of ["", "https://pictures.example/me.png?size=2"]) {
		outside.clear();
		await page.setViewportSize({ width: 1440, height: 900 });
		for (const route of ["settings", "links/profile"]) {
			await page.goto(`/admin/${route}`);
			await expect(account).toBeVisible({ timeout: 15_000 });
			if (route === "links/profile")
				await expect(page.getByRole("img", { name: "Picture of your page" })).toContainText(
					"Ada Lovelace",
				);
			await page.waitForLoadState("networkidle");
		}
		expect([...outside]).toEqual(photo ? [photo] : []);
		// It didn't load, so the button falls back to a drawing or letters.
		await expect(account.locator("[data-slot=avatar] :is(svg, span)").first()).toBeVisible();
	}

	photo = "";
	await page.goto("/admin/settings");
	await expect(account).toBeVisible({ timeout: 15_000 });
	const measure = () =>
		account.evaluate((button) => {
			const disc = button.querySelector('[data-slot="avatar"]') as HTMLElement;
			const outer = button.getBoundingClientRect();
			const inner = disc.getBoundingClientRect();
			const count = (node: Element) => node.querySelectorAll("svg").length;
			return {
				button: [Math.round(outer.width), Math.round(outer.height)],
				disc: [Math.round(inner.width), Math.round(inner.height)],
				centered:
					Math.abs(outer.x + outer.width / 2 - inner.x - inner.width / 2) <= 1 &&
					Math.abs(outer.y + outer.height / 2 - inner.y - inner.height / 2) <= 1,
				// No name, email or chevron beside the picture.
				alone: button.textContent === disc.textContent && count(button) === count(disc),
			};
		});
	const rail = { button: [64, 56], disc: [40, 40], centered: true, alone: true };
	const header = { button: [44, 44], disc: [32, 32], centered: true, alone: true };
	const open = { disc: [32, 32], alone: false };

	await expect.poll(measure).toMatchObject(open);
	const name = await account.evaluate(
		(button) => button.getAttribute("aria-label") ?? button.textContent,
	);
	const sidebar = (label: string) => page.getByRole("button", { name: label }).last();
	await sidebar("Collapse sidebar").click();
	await expect.poll(measure).toEqual(rail);
	await sidebar("Expand sidebar").click();
	await expect.poll(measure).toMatchObject(open);
	expect(
		await account.evaluate((button) => button.getAttribute("aria-label") ?? button.textContent),
	).toBe(name);
	await page.setViewportSize({ width: 1024, height: 900 });
	await expect.poll(measure).toEqual(rail);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect.poll(measure).toEqual(header);
	await page.unrouteAll({ behavior: "wait" });
});

/** Fills up with each picture the page itself asks another site for. */
function outsidePictures(page: Page, baseURL: string) {
	const found = new Set<string>();
	const home = new URL(baseURL).hostname;
	page.on("request", (request) => {
		const url = new URL(request.url());
		if (request.resourceType() !== "image" || !/^https?:$/.test(url.protocol)) return;
		if (request.redirectedFrom() || request.frame() !== page.mainFrame()) return;
		if (url.hostname !== home) found.add(url.href);
	});
	return found;
}

/** Every whole web address stored as a value, also inside saved JSON. */
function collectAddresses(value: unknown, found: Set<string>) {
	if (typeof value === "string") {
		if (/^https?:\/\//i.test(value) && URL.canParse(value)) {
			const url = new URL(value);
			url.hash = "";
			found.add(url.href);
		} else if (/^[[{]/.test(value)) {
			try {
				collectAddresses(JSON.parse(value), found);
			} catch {
				// Text that only starts like JSON.
			}
		}
	} else if (value && typeof value === "object") {
		for (const item of Object.values(value)) collectAddresses(item, found);
	}
}
