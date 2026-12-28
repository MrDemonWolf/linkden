import { expect, test } from "@playwright/test";
import { devLogin } from "./dev-login";

test("unsaved block edits survive layout changes and canceled deletion", async ({
	page,
	baseURL,
}) => {
	await devLogin(page, baseURL);

	// Supply a block without writing fixtures into the developer's database.
	await page.route("**/trpc/**", async (route) => {
		const request = route.request();
		const procedures = new URL(request.url()).pathname.split("/").pop()?.split(",") ?? [];
		if (request.method() !== "GET") return route.abort();
		if (!procedures.includes("blocks.list")) return route.continue();
		const response = await route.fetch();
		const body = await response.json();
		body[procedures.indexOf("blocks.list")] = {
			result: {
				data: [
					{
						id: "layout-test",
						title: "Layout fixture",
						type: "header",
						position: 0,
						isEnabled: true,
						status: "draft",
						config: "{}",
					},
				],
			},
		};
		await route.fulfill({ response, json: body });
	});

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto("/admin/links");
	await page.getByRole("button", { name: "Edit Layout fixture" }).click();
	const title = page.getByRole("textbox", { name: "Title", exact: true });
	await title.fill("Desktop draft");
	await page.setViewportSize({ width: 800, height: 900 });
	const sheet = page.getByRole("dialog", { name: "Edit block" });
	await expect(sheet.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
		"Desktop draft",
	);

	await title.fill("Tablet draft");
	await sheet.getByRole("button", { name: "Advanced" }).click();
	const config = page.getByRole("textbox", { name: "Config JSON" });
	await config.fill("");
	await sheet.getByRole("button", { name: "Delete block" }).press("Enter");
	await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
	await expect(title).toHaveValue("Tablet draft");
	await expect(config).toHaveValue("");

	await page.setViewportSize({ width: 1280, height: 900 });
	await expect(
		page
			.getByRole("complementary", { name: "Preview" })
			.getByRole("textbox", { name: "Title", exact: true }),
	).toHaveValue("Tablet draft");
	await page.getByRole("button", { name: "Advanced" }).click();
	await expect(config).toHaveValue("");
	await page.unrouteAll({ behavior: "wait" });
});
