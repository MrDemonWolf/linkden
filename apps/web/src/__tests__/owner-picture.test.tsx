import { cleanup, configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	pressSave,
	renderDesignPage,
	resetServer,
	server,
} from "@/components/admin/appearance/design-test-kit";

const NEW_PHOTO = "/api/images/new.webp";
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
	usePathname: () => "/admin/links/profile",
	useRouter: () => router,
}));
vi.mock("@linkden/env/web", () => ({
	env: {
		NEXT_PUBLIC_SERVER_URL: "http://localhost:3000",
		NEXT_PUBLIC_SITE_URL: "http://localhost:3001",
	},
}));
vi.mock("@/lib/auth-client", () => {
	const session = {
		data: {
			user: {
				name: "Rowan Ellis",
				email: "rowan@example.com",
				// Never shown: the photo is the saved avatar_url, or the initials.
				image: "https://pictures.example/owner.png",
			},
		},
		error: null,
		isPending: false,
		refetch: () => {},
	};
	return {
		authClient: { useSession: () => session, getSession: async () => session, signOut: vi.fn() },
	};
});
vi.mock("@/utils/trpc", async () => {
	const { trpcMock } = await import("@/components/admin/appearance/design-test-kit");
	const { trpc, ...rest } = trpcMock();
	const unread = { queryKey: ["unread"], queryFn: async () => ({ count: 0 }) };
	// The key tRPC gives it. A save asks for [["settings"]] again, and that has to match.
	const getAll = { ...trpc.settings.getAll.queryOptions(), queryKey: [["settings", "getAll"]] };
	return {
		...rest,
		trpc: {
			...trpc,
			forms: { unreadCount: { queryOptions: () => unread } },
			settings: { ...trpc.settings, getAll: { queryOptions: () => getAll } },
		},
	};
});
// The preview draws the photo before it is saved, on purpose. Here only the button counts.
vi.mock("@/components/admin/preview-column", () => ({ PreviewColumn: () => null }));
vi.mock("@/components/admin/state-pill", () => ({ StatePill: () => null }));
vi.mock("@/components/admin/image-upload-field", () => ({
	ImageUploadField: ({ onUploadComplete }: { onUploadComplete: (url: string) => void }) => (
		<>
			<button type="button" onClick={() => onUploadComplete(NEW_PHOTO)}>
				Choose photo
			</button>
			<button type="button" onClick={() => onUploadComplete("")}>
				Remove photo
			</button>
		</>
	),
}));

import LinksProfilePage from "@/app/admin/links/profile/page";
import { AdminShell } from "@/components/admin/admin-shell";

// The whole shell is drawn here, so a busy machine needs longer than the default second.
configure({ asyncUtilTimeout: 10_000 });

/** Every picture the account button asked for, which loads at once. */
const asked: string[] = [];
class LoadedImage {
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	set src(address: string) {
		asked.push(address);
		queueMicrotask(() => this.onload?.());
	}
}

beforeEach(() => {
	asked.length = 0;
	resetServer({ profile_name: "Rowan Ellis", bio: "", avatar_url: "" });
	vi.stubGlobal("Image", LoadedImage);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

/** The account button in the sidebar and the one in the phone header. */
const accountButtons = () => [...document.querySelectorAll('button[aria-label$=" account menu"]')];
const pictures = () =>
	accountButtons().map((button) => {
		const picture = button.querySelector('[data-slot="avatar"]');
		return picture?.querySelector("img")?.getAttribute("src") ?? picture?.textContent;
	});
const press = (name: string) => fireEvent.click(screen.getByText(name));
const allShow = (value: string) => {
	expect(pictures()).toHaveLength(2);
	expect(new Set(pictures())).toEqual(new Set([value]));
};

it("the account button changes when the profile is saved, not before", async () => {
	renderDesignPage(
		<AdminShell>
			<LinksProfilePage />
		</AdminShell>,
	);
	await screen.findByText("Choose photo");
	await waitFor(() => allShow("RE"));
	const buttons = accountButtons();

	press("Choose photo");
	await screen.findAllByText("Save changes");
	allShow("RE");
	expect(asked).toEqual([]);

	pressSave();
	await waitFor(() => allShow(NEW_PHOTO));
	expect(server.settings.avatar_url).toBe(NEW_PHOTO);
	await waitFor(() => expect(screen.queryByText("Discard")).toBeNull());

	press("Remove photo");
	await screen.findAllByText("Save changes");
	allShow(NEW_PHOTO);

	pressSave();
	await waitFor(() => allShow("RE"));
	expect(server.settings.avatar_url).toBe("");
	await waitFor(() => expect(screen.queryByText("Discard")).toBeNull());

	press("Choose photo");
	pressSave();
	await waitFor(() => allShow(NEW_PHOTO));

	// The same two buttons all along, no page change, and never another address.
	const now = accountButtons();
	for (const [index, button] of buttons.entries()) expect(now[index]).toBe(button);
	expect(new Set(asked)).toEqual(new Set([NEW_PHOTO]));
	for (const call of Object.values(router)) expect(call).not.toHaveBeenCalled();
}, 30_000);
