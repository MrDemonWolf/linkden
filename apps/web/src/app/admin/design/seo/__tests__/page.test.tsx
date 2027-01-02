import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	pressSave,
	renderDesignPage,
	resetServer,
	server,
	type,
} from "@/components/admin/appearance/design-test-kit";

vi.mock("@linkden/env/web", () => ({
	env: { NEXT_PUBLIC_SITE_URL: "https://links.example.com/x" },
}));
vi.mock("@/utils/trpc", async () =>
	(await import("@/components/admin/appearance/design-test-kit")).trpcMock(),
);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({
	toast: { success: vi.fn(() => "id"), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

import { notify } from "@/lib/notify";
import DesignSeoPage from "../page";

// The countdown of the last toast would outlive the page of this file.
afterAll(() => notify.dismiss("id"));

beforeEach(() => resetServer({}));
afterEach(cleanup);

async function open() {
	const view = renderDesignPage(<DesignSeoPage />);
	await screen.findByLabelText("Title");
	return view;
}
const field = (label: string) =>
	screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(label);
type Preview = Awaited<ReturnType<typeof open>>["preview"];
/** What the preview column draws. The form itself has no copy of it. */
const drawAlt = ({ current }: Preview) => within(render(current?.altView?.node).container);

it("has three cards, and opens the preview on Sharing", async () => {
	const { preview } = await open();
	expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
		"Search result",
		"Share image",
		"Page language",
	]);
	expect(screen.getByText("Share image type")).toBeTruthy();
	for (const name of ["Share image type", "Template"]) {
		expect(screen.getByRole("radiogroup", { name })).toBeTruthy();
	}
	// In rem, so large text gets fewer columns.
	expect(screen.getByRole("radiogroup", { name: "Template" }).classList).toContain(
		"@min-[35rem]/choices:grid-cols-3",
	);
	expect(preview.current?.altView?.label).toBe("Sharing");
	expect(preview.current?.altDefault).toBe(true);
	expect(screen.queryByText("When shared")).toBeNull();
});

it("previews the live page's own fallbacks and host while the fields are empty", async () => {
	server.settings = { profile_name: "Ada Lovelace", bio: "Notes on engines" };
	const { preview } = await open();
	const title = field("Title");
	const description = field("Description");
	expect(title.value).toBe("");
	expect(title.placeholder).toContain("Ada Lovelace");
	expect(description.placeholder).toContain("Notes on engines");
	// Said in words too: a placeholder alone reads as an example.
	expect(screen.getByText(/Leave blank to use your name\./)).toBeTruthy();
	expect(screen.getByText(/Leave blank to use your bio\./)).toBeTruthy();
	// The search result and the share card show exactly what the placeholders promise.
	const alt = drawAlt(preview);
	for (const text of [title.placeholder, description.placeholder, "links.example.com"]) {
		expect(alt.getAllByText(text)).toHaveLength(2);
	}
});

it("uses the account name when the saved name is only spaces", async () => {
	server.settings = { profile_name: "  ", bio: "  " };
	await open();
	await waitFor(() => expect(field("Title").placeholder).toContain("Account"));
	expect(field("Description").placeholder).toContain("Links from Account, all on one page.");
});

it("previews the saved title and description, and unsaved edits as they are made", async () => {
	server.settings = { profile_name: "Ada", seo_title: "Custom title", seo_description: "Custom" };
	const { preview } = await open();
	expect(field("Title").value).toBe("Custom title");
	type(field("Title"), "New title", { leave: false });
	await waitFor(() => expect(preview.current?.overrides?.settings?.seoTitle).toBe("New title"));
	expect(drawAlt(preview).getAllByText("New title")).toHaveLength(2);
});

it("shows the template while Your image has no picture, as visitors will see it", async () => {
	server.settings = { seo_og_mode: "custom", seo_og_template: "bold", profile_name: "Ada" };
	const { preview } = await open();
	const src = () => preview.current && drawAlt(preview).getByRole("img").getAttribute("src");
	expect(src()).toMatch(/^\/og\?template=bold/);
	const hint =
		/^Until you upload an image, shared links use the Bold template\. Best at 1200 × 630 pixels\. PNG/;
	expect(screen.getByText(hint)).toBeTruthy();
	cleanup();

	server.settings = { ...server.settings, seo_og_image: "/api/images/og_image/share.png" };
	const second = await open();
	expect(drawAlt(second.preview).getByRole("img").getAttribute("src")).toBe(
		"/api/images/og_image/share.png",
	);
	expect(screen.queryByText(hint)).toBeNull();
	// The whole card counts, so the field cuts nothing off.
	expect(screen.getByRole("img", { name: "Share image" }).style.objectFit).toBe("contain");
	fireEvent.click(screen.getByRole("button", { name: "Remove Share image" }));
	expect(screen.getByText(hint)).toBeTruthy();
	cleanup();
	const alt = drawAlt(second.preview);
	expect(alt.getByRole("img").getAttribute("src")).toMatch(/^\/og\?template=bold/);
});

it("says when the templates can't show the whole name", async () => {
	const text = "These templates can't show your full name";
	server.settings = { profile_name: "山田 花子" };
	await open();
	expect(screen.getByText(text)).toBeTruthy();
	expect(screen.getByText(/To show your name, choose Your image above\.$/)).toBeTruthy();
	fireEvent.click(screen.getByRole("radio", { name: "Your image" }));
	expect(screen.queryByText(text)).toBeNull();
	cleanup();

	server.settings = { profile_name: "Zoë Wolf 🐺" };
	await open();
	expect(screen.queryByText(/These templates can't show/)).toBeNull();
});

it.each([
	["Zoë Wolf", "مرحبا", "bio"],
	["山田 花子", "مرحبا", "name and bio"],
	["Zoë Wolf", "Hi 🐺", null],
])("says when the templates can't show the whole bio (%s, %s)", async (name, bio, missing) => {
	server.settings = { profile_name: name, bio };
	await open();
	const title = screen.queryByText(/^These templates can't show/)?.textContent;
	expect(title).toBe(missing ? `These templates can't show your full ${missing}` : undefined);
});

it("saves the template that is picked, and only that", async () => {
	await open();
	fireEvent.click(screen.getByRole("radio", { name: "Gradient" }));
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([{ name: "settings", sent: { seo_og_template: "gradient" } }]),
	);
});

it("a title over the server's limit blocks Save and takes focus", async () => {
	await open();
	type(field("Title"), "t".repeat(101));
	expect(screen.getByText("Shorten this to 100 characters or fewer.")).toBeTruthy();
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(field("Title")));
	expect(server.calls).toEqual([]);
	// Past what search engines show, but allowed.
	type(field("Title"), "t".repeat(90));
	expect(field("Title").getAttribute("aria-invalid")).toBeNull();
	// Most emoji are two characters for the server, which would cut off the end.
	type(field("Title"), "🐺".repeat(51));
	expect(screen.getByText("Shorten this to 100 characters or fewer.")).toBeTruthy();
});

it("counts against the advice from the first character", async () => {
	await open();
	const hint = (label: string) =>
		(field(label).getAttribute("aria-describedby") ?? "")
			.split(" ")
			.map((id) => document.getElementById(id)?.textContent)
			.join(" ");
	expect(hint("Title")).toMatch(/Keep it under 70 characters\.$/);
	type(field("Title"), "Hello");
	expect(hint("Title")).toMatch(/Keep it under 70 characters\. 5 so far\.$/);
	expect(document.querySelector("#s-seo-title-hint span.tabular-nums")?.textContent).toBe("5");
	type(field("Title"), "t".repeat(75));
	expect(hint("Title")).toContain(
		"Keep it under 70 characters. 75 so far, so search results may cut off the end.",
	);
	type(field("Description"), "d".repeat(170));
	expect(hint("Description")).toContain(
		"Keep it under 160 characters. 170 so far, so search results may cut off the end.",
	);
	for (const label of ["Title", "Description"]) {
		expect(field(label).getAttribute("aria-invalid")).toBeNull();
	}
	// Over the hard limit only the error speaks, so there is one number to aim for.
	type(field("Title"), "t".repeat(100));
	expect(hint("Title")).toContain("100 so far");
	type(field("Title"), "t".repeat(101));
	expect(hint("Title")).not.toContain("Keep it under");
	type(field("Description"), "d".repeat(251));
	expect(hint("Description")).not.toContain("Keep it under");
});

it("previews a new page language before it is saved", async () => {
	const { preview } = await open();
	const language = screen.getByRole("combobox", { name: "Language" });
	language.focus();
	fireEvent.keyDown(language, { key: "ArrowDown" });
	const option = await screen.findByRole("option", { name: "العربية" });
	fireEvent.pointerDown(option, { pointerType: "mouse" });
	fireEvent.mouseMove(option);
	fireEvent.click(option);
	await waitFor(() => expect(preview.current?.overrides?.settings?.siteLanguage).toBe("ar"));
	expect(server.calls).toEqual([]);
});

it("keeps a saved language that isn't in the list", async () => {
	server.settings = { site_language: "cy" };
	const { preview } = await open();
	expect(screen.getByRole("combobox", { name: "Language" }).textContent).toContain("cy");
	expect(preview.current?.overrides?.settings?.siteLanguage).toBe("cy");
});
