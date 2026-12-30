import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	pressSave,
	renderDesignPage,
	resetServer,
	server,
	type,
} from "@/components/admin/appearance/design-test-kit";

vi.mock("@/utils/trpc", async () =>
	(await import("@/components/admin/appearance/design-test-kit")).trpcMock(),
);
vi.mock("@/lib/auth-client", () => ({
	authClient: { useSession: () => ({ data: { user: { name: "Account Name" } } }) },
}));
// The upload field has its own tests: here only what it does to the profile matters.
vi.mock("@/components/admin/image-upload-field", () => ({
	ImageUploadField: ({
		label,
		hint,
		value,
		onUploadComplete,
	}: {
		label: string;
		hint?: string;
		value: string;
		onUploadComplete: (url: string) => void;
	}) => (
		<fieldset aria-label={label} data-value={value}>
			<p>{hint}</p>
			<button type="button" onClick={() => onUploadComplete("/api/images/new.webp")}>
				Upload
			</button>
			<button type="button" onClick={() => onUploadComplete("")}>
				Remove
			</button>
		</fieldset>
	),
}));

import LinksProfilePage from "@/app/admin/links/profile/page";

const SAVED = {
	profile_name: "Rowan Ellis",
	bio: "Studio",
	avatar_url: "/api/images/old.webp",
};

beforeEach(() => resetServer({ ...SAVED }));
afterEach(cleanup);

const nameField = () => screen.getByLabelText<HTMLInputElement>("Name");
const bioField = () => screen.getByLabelText<HTMLTextAreaElement>("Bio");
async function open() {
	const page = renderDesignPage(<LinksProfilePage />);
	await screen.findByLabelText("Name");
	const profile = () => page.preview.current?.overrides?.profile;
	await waitFor(() => expect(profile()?.name).toBe("Rowan Ellis"));
	return { ...page, profile };
}

it("labels every field, and puts owner text in its own direction", async () => {
	await open();
	expect(screen.getByRole("heading", { level: 2, name: "Your profile" })).toBeTruthy();
	const hint = screen.getByText(
		"Up to 50 characters. If you leave this blank, your page shows your account name.",
	);
	expect(nameField().getAttribute("aria-describedby")).toBe(hint.id);
	const limit = screen.getByText("Up to 300 characters.");
	expect(bioField().getAttribute("aria-describedby")).toBe(limit.id);
	expect(nameField().autocomplete).toBe("name");
	expect(nameField().dir).toBe("auto");
	expect(bioField().dir).toBe("auto");
	expect(bioField().rows).toBe(3);
});

it("marks its card title with an icon", async () => {
	await open();
	const title = screen.getByRole("heading", { level: 2, name: "Your profile" });
	expect(title.querySelector("svg[aria-hidden=true]")).toBeTruthy();
});

it("says where the check mark by the name is set, and has no switch for it", async () => {
	await open();
	const link = screen.getByRole("link", { name: "Theme" });
	expect(link.getAttribute("href")).toBe("/admin/design");
	expect(link.parentElement?.textContent).toBe("To show a check mark by your name, go to Theme.");
	expect(screen.queryByRole("switch")).toBeNull();
});

it("keeps its fields 16px apart, and the check mark line 8px under Name", async () => {
	await open();
	const group = nameField().closest("[data-slot=form-field]")?.parentElement;
	expect(group?.className).toBe("space-y-2");
	expect(group?.contains(screen.getByRole("link", { name: "Theme" }))).toBe(true);
	expect(group?.contains(bioField())).toBe(false);
	const stack = group?.parentElement;
	expect(stack?.className).toBe("space-y-4");
	expect(stack?.contains(bioField())).toBe(true);
	expect(stack?.contains(screen.getByRole("group", { name: "Photo" }))).toBe(true);
});

it("says what visitors see with no photo", async () => {
	await open();
	expect(screen.getByText("With no photo, your page shows your initials.")).toBeTruthy();
});

it("counts an emoji in Name the way the server does", async () => {
	await open();
	type(nameField(), "😀".repeat(26));
	pressSave();
	await screen.findByRole("button", { name: "1 field needs fixing" });
	expect(screen.getByText("Shorten this to 50 characters or fewer.")).toBeTruthy();
	expect(server.calls).toEqual([]);
	type(nameField(), "😀".repeat(25));
	expect(nameField().getAttribute("aria-invalid")).toBeNull();
	pressSave();
	await waitFor(() => expect(server.calls[0]?.sent).toEqual({ profile_name: "😀".repeat(25) }));
});

it("sends only what changed, in one request, and says so once", async () => {
	await open();
	type(bioField(), "New bio");
	expect(server.calls).toEqual([]);
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([{ name: "settings", sent: { bio: "New bio" } }]),
	);
	await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
});

it("keeps a new or removed photo in the preview until Save, and Discard brings back the old one", async () => {
	const { profile } = await open();
	expect(profile()?.image).toBe(SAVED.avatar_url);
	const photo = () => screen.getByRole("group", { name: "Photo" }).getAttribute("data-value");

	fireEvent.click(screen.getByRole("button", { name: "Upload" }));
	await waitFor(() => expect(profile()?.image).toBe("/api/images/new.webp"));
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(photo()).toBe(SAVED.avatar_url);

	fireEvent.click(screen.getByRole("button", { name: "Remove" }));
	await waitFor(() => expect(profile()?.image).toBeNull());
	expect(server.calls).toEqual([]);
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(photo()).toBe(SAVED.avatar_url);

	fireEvent.click(screen.getByRole("button", { name: "Remove" }));
	pressSave();
	await waitFor(() =>
		expect(server.calls).toEqual([{ name: "settings", sent: { avatar_url: "" } }]),
	);
});

it("shows the account name in the preview when Name is empty or only spaces", async () => {
	const { profile } = await open();
	type(nameField(), "   ");
	await waitFor(() => expect(profile()?.name).toBe("Account Name"));
	pressSave();
	await waitFor(() => expect(server.calls[0]?.sent).toEqual({ profile_name: "" }));
});

it.each([
	["Name", SETTING_REGISTRY.profile_name?.maxLength],
	["Bio", SETTING_REGISTRY.bio?.maxLength],
])("holds %s to the server's limit", async (label, max = 0) => {
	await open();
	const field = screen.getByLabelText<HTMLInputElement>(label);
	type(field, "a".repeat(max));
	expect(field.getAttribute("aria-invalid")).toBeNull();
	type(field, "a".repeat(max + 1));
	const error = screen.getByText(`Shorten this to ${max} characters or fewer.`);
	expect(field.getAttribute("aria-describedby")).toContain(error.parentElement?.id);
	expect(field.value).toHaveLength(max + 1);
	expect(screen.getByText(`${max + 1}/${max}`)).toBeTruthy();
	pressSave();
	await screen.findByRole("button", { name: "1 field needs fixing" });
	expect(server.calls).toEqual([]);
});

it("shows a failed save in the save bar and keeps the text", async () => {
	await open();
	server.failNext.settings = Object.assign(new Error("boom"), { data: { httpStatus: 500 } });
	type(nameField(), "Someone else");
	pressSave();
	await screen.findByRole("button", { name: "Try again" });
	expect(document.querySelector("[data-save-surface]")?.textContent).toContain(
		"Couldn't save. The server had a problem. Your changes are still here.",
	);
	expect(nameField().value).toBe("Someone else");
});

it("saves nothing over a newer value without saying so", async () => {
	await open();
	type(nameField(), "Mine");
	server.settings = { ...server.settings, profile_name: "Theirs", bio: "Newer bio" };
	pressSave();
	await waitFor(() =>
		expect(document.querySelector("[data-save-surface]")?.textContent).toContain(
			"Also changed in another tab or on another device.",
		),
	);
	expect(server.calls).toEqual([]);
	expect(bioField().value).toBe("Newer bio");
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(nameField().value).toBe("Theirs");
});
