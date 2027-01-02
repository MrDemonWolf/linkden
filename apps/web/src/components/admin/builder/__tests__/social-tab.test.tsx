import { getContrastRatio } from "@linkden/ui/color-contrast";
import { socialBrands } from "@linkden/ui/social-brands";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Row {
	slug: string;
	url: string;
	isActive: boolean;
	addedAt: string;
}
interface Request {
	changes: Array<{ slug: string; url: string; isActive: boolean }>;
	order?: string[];
}

/** Keeps what is saved, as `social.updateBulk` does. */
const server = vi.hoisted(() => ({
	rows: [] as Row[],
	requests: [] as Request[],
	status: { mode: "direct", available: false },
	failLoad: 0,
	failSave: null as Error | null,
	hold: null as Promise<void> | null,
	/** Holds the answer of a save that is already stored. */
	holdAnswer: null as Promise<void> | null,
}));

vi.mock("@/utils/trpc", () => {
	const list = async () => {
		if (server.failLoad > 0) {
			server.failLoad -= 1;
			throw new Error("D1 unavailable");
		}
		return [...server.rows].sort((a, b) => (a.slug < b.slug ? -1 : 1));
	};
	const updateBulk = async (request: Request) => {
		server.requests.push(request);
		await server.hold;
		if (server.failSave) throw server.failSave;
		for (const { slug, url, isActive } of request.changes) {
			const old = server.rows.find((row) => row.slug === slug);
			server.rows = server.rows.filter((row) => row !== old);
			if (!url) continue;
			const addedAt = old?.addedAt ?? new Date().toISOString();
			server.rows.push({ slug, url, isActive, addedAt });
		}
		request.order?.forEach((slug, index) => {
			const row = server.rows.find((r) => r.slug === slug);
			if (row) row.addedAt = new Date(index + 1).toISOString();
		});
		await server.holdAnswer;
	};
	return {
		trpc: {
			social: {
				list: { queryOptions: () => ({ queryKey: [["social", "list"]], queryFn: list }) },
				updateBulk: { mutationOptions: () => ({ mutationFn: updateBulk }) },
			},
			publication: {
				status: {
					queryOptions: () => ({ queryKey: ["status"], queryFn: async () => server.status }),
				},
			},
		},
	};
});
const theme = vi.hoisted(() => ({ resolvedTheme: "light" }));
vi.mock("next-themes", () => ({ useTheme: () => theme }));

import { NetworkIcon } from "@/components/admin/social/network-row";
import { Toaster } from "@/components/ui/sonner";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { type SocialLive, SocialTab } from "../social-tab";

const saved = (slug: string, place: number, isActive = true): Row => ({
	slug,
	url: `https://${slug}.com/ada`,
	isActive,
	addedAt: `2026-01-0${place}T00:00:00.000Z`,
});

const setTouch = (isTouch: boolean) => {
	window.matchMedia = ((query: string) => ({
		matches: isTouch && query === "(pointer: coarse)",
		media: query,
		addEventListener: () => {},
		removeEventListener: () => {},
	})) as unknown as typeof window.matchMedia;
};

async function open() {
	const live = { current: null as SocialLive[] | null, calls: vi.fn() };
	const onLiveChange = (networks: SocialLive[] | null) => {
		live.current = networks;
		live.calls(networks);
	};
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = render(
		<QueryClientProvider client={client}>
			<div id="main-content" tabIndex={-1}>
				<SocialTab onLiveChange={onLiveChange} />
			</div>
			<Toaster />
		</QueryClientProvider>,
	);
	await screen.findByRole("heading", { name: "Add a social link" });
	return { ...view, client, live };
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(`${name} link`);
const toggle = (name: string) => screen.getByRole("switch", { name: `Show ${name} on your page` });
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const listOrder = () =>
	screen
		.queryAllByRole("listitem")
		.map((item) => item.getAttribute("data-network"))
		.filter(Boolean);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const save = () => press(/^(Save changes|Try again)$/);
/** Saved: the bar is gone. Its text alone changes as soon as a save starts. */
const settled = () =>
	waitFor(() => expect(document.querySelector("[data-save-surface]")).toBeNull());
const menu = (name: string) => screen.getByRole("button", { name: `More actions for ${name}` });
async function choose(name: string, item: string) {
	fireEvent.click(menu(name));
	fireEvent.click(await screen.findByRole("menuitem", { name: item }));
	// While it is open, the page behind it is hidden from every query by role.
	await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
}
async function add(name: string, value: string) {
	press(new RegExp(`^Add ${name},`));
	const dialog = await screen.findByRole("dialog");
	// Focus has left the page before anyone can type.
	await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
	type(within(dialog).getByRole("textbox"), value);
	fireEvent.click(within(dialog).getByRole("button", { name: `Add ${name}` }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
const reload = (client: QueryClient) =>
	act(async () => {
		await client.refetchQueries({ queryKey: [["social", "list"]] });
		// The page hears of the answer in a later task.
		await new Promise((resolve) => setTimeout(resolve, 10));
	});
/** The toast with this text that is not on its way out. */
const toastOf = (text: string) => {
	const open = document.querySelectorAll<HTMLElement>(
		'[data-sonner-toast]:not([data-removed="true"])',
	);
	return [...open].find((item) => within(item).queryByText(text)) ?? null;
};
const toastShown = (text: string) =>
	waitFor(() => {
		const toast = toastOf(text);
		if (!toast) throw new Error(`No toast: ${text}`);
		return toast;
	});
const undo = async (text: string) =>
	fireEvent.click(within(await toastShown(text)).getByRole("button", { name: "Undo" }));
const CHANGED = "Also changed in another tab or on another device. Saving keeps what you see here.";
const barText = () => document.querySelector("[data-save-surface]")?.textContent ?? "";

describe("SocialTab", { timeout: 30_000 }, () => {
	beforeEach(() => {
		setTouch(false);
		theme.resolvedTheme = "light";
		server.rows = [saved("x", 1), saved("github", 2, false), saved("instagram", 3)];
		server.requests = [];
		server.status = { mode: "direct", available: false };
		server.failLoad = 0;
		server.failSave = null;
		server.hold = null;
		server.holdAnswer = null;
	});
	afterEach(() => {
		// Its countdown closes it seconds later, in whichever test runs by then.
		notify.dismiss(SAVED_TOAST_ID);
		// Sonner keeps its toasts outside React.
		toast.dismiss();
		cleanup();
	});

	it("shows a failed load with Try again, then the saved rows, and saves nothing", async () => {
		server.failLoad = 1;
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		render(
			<QueryClientProvider client={client}>
				<SocialTab />
			</QueryClientProvider>,
		);
		const retry = await screen.findByRole("button", { name: "Try again" });
		expect(screen.getByText("Couldn't load your social links")).toBeTruthy();
		expect(screen.queryByText("No social links yet")).toBeNull();
		fireEvent.click(retry);
		await waitFor(() => expect(field("GitHub")).toBeTruthy());
		expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
		expect(server.requests).toEqual([]);
	});

	it("keeps list, preview and page in the saved order, with new ones last", async () => {
		const { live } = await open();
		expect(listOrder()).toEqual(["x", "github", "instagram"]);
		expect(
			screen.getByText("Your page shows the icons in this order, starting at the top."),
		).toBeTruthy();
		await waitFor(() => expect(live.current?.map((n) => n.slug)).toEqual(["x", "instagram"]));

		await choose("Instagram", "Move to top");
		await add("YouTube", "@ada");
		await waitFor(() =>
			expect(live.current?.map((n) => n.slug)).toEqual(["instagram", "x", "youtube"]),
		);
		expect(server.requests).toEqual([]);

		save();
		await settled();
		const order = ["instagram", "x", "github", "youtube"];
		expect(server.requests).toEqual([
			{ changes: [{ slug: "youtube", url: "https://youtube.com/@ada", isActive: true }], order },
		]);
		const page = [...server.rows].sort((a, b) => (a.addedAt < b.addedAt ? -1 : 1));
		expect(page.map((row) => row.slug)).toEqual(order);
		expect(listOrder()).toEqual(order);
		await waitFor(() =>
			expect(live.current?.map((n) => n.slug)).toEqual(["instagram", "x", "youtube"]),
		);
	});

	it("mutes the name of a network that is off, and never what is in its field", async () => {
		await open();
		const muted = "[&_[data-slot=label]]:text-muted-foreground";
		const row = () => screen.getByText("Instagram", { selector: "label" }).closest(".grid");
		expect(row()).not.toHaveClass(muted);
		fireEvent.click(toggle("Instagram"));
		expect(row()).toHaveClass(muted);
		expect(field("Instagram")).toHaveClass("text-foreground");
	});

	it("sends every kind of edit in one request, only on Save", async () => {
		await open();
		type(field("X"), "grace");
		fireEvent.click(toggle("GitHub"));
		await choose("Instagram", "Remove");
		await add("Mastodon", "mastodon.social/@ada");
		await choose("Mastodon", "Move up");
		expect(server.requests).toEqual([]);
		save();
		await settled();
		expect(server.requests).toEqual([
			{
				changes: [
					{ slug: "instagram", url: "", isActive: false },
					{ slug: "x", url: "https://x.com/grace", isActive: true },
					{ slug: "mastodon", url: "https://mastodon.social/@ada", isActive: true },
					{ slug: "github", url: "https://github.com/ada", isActive: true },
				],
				order: ["x", "mastodon", "github"],
			},
		]);
	});

	it("moves with the menu, says where to, and keeps focus on its button", async () => {
		await open();
		fireEvent.click(menu("X"));
		const items = await screen.findAllByRole("menuitem");
		expect(items.map((item) => [item.textContent, item.hasAttribute("data-disabled")])).toEqual([
			["Move up", true],
			["Move down", false],
			["Move to top", true],
			["Move to bottom", false],
			["Remove", false],
		]);
		fireEvent.click(items[1] as HTMLElement);
		expect(listOrder()).toEqual(["github", "x", "instagram"]);
		await screen.findByText("X moved to position 2 of 3.");
		await waitFor(() => expect(document.activeElement).toBe(menu("X")));

		await choose("X", "Move to bottom");
		await screen.findByText("X moved to position 3 of 3.");
		fireEvent.click(menu("X"));
		const last = await screen.findByRole("menuitem", { name: "Move down" });
		expect(last.hasAttribute("data-disabled")).toBe(true);
		expect(document.querySelector("[draggable=true], [aria-roledescription=sortable]")).toBeNull();
	});

	describe("remove and undo", () => {
		it("puts back the address, the switch and the place, and nothing else", async () => {
			await open();
			type(field("GitHub"), "hopper");
			await choose("GitHub", "Remove");
			await choose("X", "Remove");
			expect(listOrder()).toEqual(["instagram"]);
			type(field("Instagram"), "later-edit");

			await undo("GitHub removed");
			expect(listOrder()).toEqual(["github", "instagram"]);
			expect(field("GitHub").value).toBe("hopper");
			expect(toggle("GitHub").getAttribute("aria-checked")).toBe("false");
			expect(field("Instagram").value).toBe("later-edit");
			await undo("X removed");
			expect(listOrder()).toEqual(["x", "github", "instagram"]);
		});

		it("has no timer", async () => {
			await open();
			await choose("X", "Remove");
			await toastShown("X removed");
			vi.useFakeTimers();
			act(() => vi.advanceTimersByTime(60_000));
			vi.useRealTimers();
			expect(toastOf("X removed")).toBeTruthy();
		});

		it("ends on Dismiss, and the network stays removed", async () => {
			await open();
			await choose("X", "Remove");
			const shown = await toastShown("X removed");
			fireEvent.click(within(shown).getByRole("button", { name: /dismiss|close/i }));
			await waitFor(() => expect(toastOf("X removed")).toBeNull());
			expect(listOrder()).toEqual(["github", "instagram"]);
		});

		it("ends when the same network is added again, on Discard, on a save and on leaving", async () => {
			const view = await open();
			await choose("X", "Remove");
			await choose("GitHub", "Remove");
			await toastShown("X removed");
			await toastShown("GitHub removed");
			await add("X", "again");
			await waitFor(() => expect(toastOf("X removed")).toBeNull());
			expect(toastOf("GitHub removed")).toBeTruthy();
			expect(listOrder()).toEqual(["instagram", "x"]);

			press("Discard");
			await waitFor(() => expect(toastOf("GitHub removed")).toBeNull());
			expect(listOrder()).toEqual(["x", "github", "instagram"]);
			expect(field("X").value).toBe("ada");

			await choose("X", "Remove");
			await toastShown("X removed");
			save();
			await settled();
			await waitFor(() => expect(toastOf("X removed")).toBeNull());
			expect(server.rows.map((row) => row.slug)).not.toContain("x");

			await choose("GitHub", "Remove");
			await toastShown("GitHub removed");
			view.rerender(<Toaster />);
			await waitFor(() => expect(toastOf("GitHub removed")).toBeNull());
		});

		it("moves focus to the next row, else the one before, else the search field", async () => {
			await open();
			await choose("GitHub", "Remove");
			await waitFor(() => expect(document.activeElement).toBe(field("Instagram")));
			await choose("Instagram", "Remove");
			await waitFor(() => expect(document.activeElement).toBe(field("X")));
			await choose("X", "Remove");
			await waitFor(() =>
				expect(document.activeElement).toBe(screen.getByLabelText("Search networks")),
			);
			expect(screen.getByText("No social links yet")).toBeTruthy();
			expect(
				screen.getByText(
					"They show as icons under your bio and link to your accounts. Search for a network below to add one.",
				),
			).toBeTruthy();
		});

		it("on touch, moves focus to the switch and never opens the keyboard", async () => {
			setTouch(true);
			await open();
			await choose("X", "Remove");
			await waitFor(() => expect(document.activeElement).toBe(toggle("GitHub")));
			press(/^Add YouTube/);
			const dialog = await screen.findByRole("dialog");
			await waitFor(() => expect(document.activeElement).toBe(dialog));
			type(within(dialog).getByRole("textbox"), "ada");
			fireEvent.click(within(dialog).getByRole("button", { name: "Add YouTube" }));
			await waitFor(() => expect(document.activeElement).toBe(menu("YouTube")));
		});

		it("puts a network back in its place that was also removed elsewhere", async () => {
			const { client } = await open();
			await choose("GitHub", "Remove");
			server.rows = server.rows.filter((row) => row.slug !== "github");
			await reload(client);
			await undo("GitHub removed");
			expect(listOrder()).toEqual(["x", "github", "instagram"]);
		});

		it("undone during its save, stays and is unsaved", async () => {
			let finish = () => {};
			server.hold = new Promise((resolve) => {
				finish = resolve;
			});
			await open();
			await choose("GitHub", "Remove");
			save();
			await waitFor(() => expect(server.requests).toHaveLength(1));
			await undo("GitHub removed");
			await act(async () => finish());
			await waitFor(() => expect(barText()).toContain("Unsaved changes"));
			expect(listOrder()).toEqual(["x", "github", "instagram"]);
			save();
			await waitFor(() => expect(server.requests).toHaveLength(2));
			expect(server.requests[1]?.order).toEqual(["x", "github", "instagram"]);
		});
	});

	describe("adding", () => {
		it("asks for a username, shows the address it saves, and focuses the new row", async () => {
			await open();
			press(/^Add YouTube/);
			const dialog = await screen.findByRole("dialog", { name: "Add YouTube" });
			expect(within(dialog).getByText("It shows as an icon under your bio.")).toBeTruthy();
			const input = within(dialog).getByLabelText("Username or link");
			await waitFor(() => expect(document.activeElement).toBe(input));
			expect(within(dialog).queryByText(/^Saves as/)).toBeNull();
			for (const value of ["@ada", "ada", "https://www.youtube.com/@ada/"]) {
				type(input, value);
				const line = within(dialog).getByText("Saves as https://youtube.com/@ada");
				expect(input.getAttribute("aria-describedby")).toContain(line.id);
			}
			type(input, "ada lovelace");
			expect(within(dialog).queryByText(/^Saves as/)).toBeNull();

			const button = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Add YouTube" });
			expect(button.disabled).toBe(false);
			fireEvent.click(button);
			const error = within(dialog).getByText("Enter a username, like ada, or your YouTube link.");
			expect(input.getAttribute("aria-invalid")).toBe("true");
			expect(input.getAttribute("aria-describedby")).toContain(error.parentElement?.id);
			expect(within(dialog).getByRole("status").textContent).toBe("1 field needs fixing");
			await waitFor(() => expect(document.activeElement).toBe(input));

			type(input, "ada");
			expect(input.getAttribute("aria-invalid")).toBeNull();
			fireEvent.click(button);
			await waitFor(() => expect(document.activeElement).toBe(field("YouTube")));
			expect(document.querySelector("[data-sonner-toast]")).toBeNull();
			expect(barText()).toContain("Unsaved changes");
			expect(server.requests).toEqual([]);
		});

		it("asks for a web address where a network has no usernames, and completes it", async () => {
			await open();
			press(/^Add Mastodon/);
			const dialog = await screen.findByRole("dialog");
			const input = within(dialog).getByLabelText("Handle or link");
			const message = "Enter your whole handle, like @ada@mastodon.social, or your Mastodon link.";
			type(input, "ada");
			fireEvent.blur(input);
			expect(within(dialog).getByText(message)).toBeTruthy();
			type(input, "@ada@mastodon.social");
			expect(within(dialog).getByText("Saves as https://mastodon.social/@ada")).toBeTruthy();
			// The address keyboard of a phone hides the "@".
			expect(input.getAttribute("inputmode")).toBeNull();
			type(input, "mastodon.social/@ada");
			expect(within(dialog).getByText("Saves as https://mastodon.social/@ada")).toBeTruthy();
			fireEvent.click(within(dialog).getByRole("button", { name: "Add Mastodon" }));
			await waitFor(() => expect(field("Mastodon").value).toBe("https://mastodon.social/@ada"));

			// Each of these is a stop on the way when an address is typed by hand.
			for (const text of ["hachyderm.io", "ada@mastodon.social", "hachyderm.io/@ada"]) {
				type(field("Mastodon"), text);
				expect(field("Mastodon").value).toBe(text);
			}
			fireEvent.blur(field("Mastodon"));
			expect(field("Mastodon").value).toBe("https://hachyderm.io/@ada");
			// An error goes as soon as the handle is whole, and leaving the field turns it into the address.
			type(field("Mastodon"), "@ada");
			fireEvent.blur(field("Mastodon"));
			expect(await screen.findByText(message)).toBeTruthy();
			type(field("Mastodon"), "@ada@mastodon.social");
			expect(field("Mastodon").value).toBe("@ada@mastodon.social");
			expect(screen.queryByText(message)).toBeNull();
			fireEvent.blur(field("Mastodon"));
			expect(field("Mastodon").value).toBe("https://mastodon.social/@ada");
			// Enter saves without leaving the field.
			type(field("Mastodon"), "@ada@fosstodon.org");
			fireEvent.submit(field("Mastodon").form as HTMLFormElement);
			await settled();
			expect(server.requests[0]?.changes[0]?.url).toBe("https://fosstodon.org/@ada");
		});

		it("gives focus back to the Add button, which Safari doesn't focus on a press", async () => {
			await open();
			// Moves no focus, like a mouse press in Safari.
			press(/^Add Mastodon/);
			fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
			await waitFor(() => {
				expect(screen.queryByRole("dialog")).toBeNull();
				expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Add Mastodon/ }));
			});
		});

		it("keeps the instructions for WhatsApp, also with an error or an address", async () => {
			await open();
			press(/^Add WhatsApp/);
			const dialog = await screen.findByRole("dialog");
			const input = within(dialog).getByLabelText("Phone number or link");
			const description = () =>
				input
					.getAttribute("aria-describedby")
					?.split(" ")
					.map((id) => document.getElementById(id)?.textContent?.trim())
					.join(" ");
			const hint = "Start with the country code, like +1 555 123 4567.";
			expect(description()).toBe(hint);
			type(input, "ada");
			fireEvent.click(within(dialog).getByRole("button", { name: "Add WhatsApp" }));
			expect(description()).toBe(
				`${hint} Enter your phone number with the country code, like 15551234567, or your WhatsApp link.`,
			);
			type(input, "+1 (555) 123-4567");
			expect(description()).toBe(`${hint} Saves as https://wa.me/15551234567`);
			fireEvent.click(within(dialog).getByRole("button", { name: "Add WhatsApp" }));
			await waitFor(() => expect(field("WhatsApp").value).toBe("15551234567"));
		});

		it("says what was added once the dialog has closed", async () => {
			await open();
			await add("YouTube", "ada");
			await screen.findByText("YouTube added at position 4 of 4. Not saved yet.");
			await add("Behance", "ada");
			const said = await screen.findByText("Behance added at position 5 of 5. Not saved yet.");
			expect(said.closest('[role="status"]')).toBeTruthy();
		});

		it("brings the new row on screen, but nothing when the dialog is only closed", async () => {
			const scrolled: (string | null)[] = [];
			// jsdom has no scrollIntoView.
			Element.prototype.scrollIntoView = function () {
				scrolled.push(this.getAttribute("data-network"));
			};
			try {
				await open();
				press(/^Add Twitch,/);
				fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
				await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
				expect(scrolled).toEqual([]);
				await add("Twitch", "ada");
				await waitFor(() => expect(scrolled).toEqual(["twitch"]));
			} finally {
				Reflect.deleteProperty(Element.prototype, "scrollIntoView");
			}
		});

		it("lists only networks that are not above, and a removed one at once", async () => {
			await open();
			const search = screen.getByLabelText("Search networks");
			const results = () =>
				screen
					.queryAllByRole("button", { name: /^Add / })
					.map((b) => b.getAttribute("aria-label")?.replace(/^Add |, .*$/g, ""));
			type(search, "github");
			expect(results()).toEqual([]);
			expect(screen.getByText("GitHub is already in your list.")).toBeTruthy();
			press("Go to GitHub");
			expect(document.activeElement).toBe(field("GitHub"));
			type(search, "zzz");
			expect(screen.getByText('No networks match "zzz".')).toBeTruthy();
			expect(screen.queryByRole("button", { name: /^Go to/ })).toBeNull();
			type(search, "github");
			await choose("GitHub", "Remove");
			expect(results()).toEqual(["GitHub"]);
			type(search, "  ");
			expect(results()).not.toContain("X");
			expect(results().length).toBeGreaterThan(40);
		});
	});

	it("offers a listed network by its whole name, also beside other results", async () => {
		await open();
		type(screen.getByLabelText("Search networks"), "X");
		expect(screen.getByText("X is already in your list. 2 other networks found.")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Add Xbox, Gaming" })).toBeTruthy();
		press("Go to X");
		expect(document.activeElement).toBe(field("X"));
	});

	it("reads the same number of results out again for another search", async () => {
		await open();
		const search = screen.getByLabelText("Search networks");
		type(search, "npm");
		const first = screen.getByText("1 network found");
		const region = first.closest('[role="status"]');
		fireEvent.click(toggle("X"));
		expect(screen.getByText("1 network found")).toBe(first);
		type(search, "tumblr");
		const second = screen.getByText("1 network found");
		expect(second).not.toBe(first);
		expect(second.closest('[role="status"]')).toBe(region);
	});

	it("shows the network's part of the address only beside a name", async () => {
		await open();
		const part = (name: string, text: string) =>
			within(field(name).closest("[data-network]") as HTMLElement).queryByText(text);
		expect(part("GitHub", "github.com/")).toBeTruthy();
		for (const address of [
			"github.com/ada",
			"github.com@example.org/ada",
			"https://github.com/ada",
		]) {
			type(field("GitHub"), address);
			expect(part("GitHub", "github.com/"), address).toBeNull();
		}
		type(field("GitHub"), "github.com/ada");
		fireEvent.blur(field("GitHub"));
		expect(field("GitHub").value).toBe("ada");
		expect(part("GitHub", "github.com/")).toBeTruthy();

		await add("YouTube", "ada");
		expect(part("YouTube", "youtube.com/@")).toBeTruthy();
		type(field("YouTube"), "@ada");
		expect(part("YouTube", "youtube.com/@")).toBeNull();
		expect(part("YouTube", "youtube.com/")).toBeTruthy();
	});

	it("marks its card titles with an icon", async () => {
		await open();
		for (const name of ["Your social links", "Add a social link"]) {
			const title = screen.getByRole("heading", { level: 2, name });
			expect(title.querySelector("svg[aria-hidden=true]")).toBeTruthy();
		}
	});

	it("lets the page scroll, not the list of networks", async () => {
		await open();
		const { classList } = screen.getByRole("list", { name: "Networks you can add" });
		expect(classList.contains("overflow-y-auto")).toBe(false);
		expect(classList.contains("max-h-100")).toBe(false);
	});

	it("draws a network's mark in its own color, with no square behind it", async () => {
		await open();
		const markOf = (name: string) => {
			const grid = field(name).closest("[data-network]")?.firstElementChild?.firstElementChild;
			const mark = grid?.firstElementChild as SVGElement;
			expect(mark.tagName).toBe("svg");
			expect(mark.classList.contains("size-5")).toBe(true);
			for (let box = mark.parentElement; box; box = box.parentElement) {
				expect(box.style.backgroundColor).toBe("");
				if (box.hasAttribute("data-network")) break;
			}
			return mark;
		};
		const on = markOf("Instagram");
		expect(on.style.color).toBe("rgb(228, 64, 95)");
		expect(on.classList.contains("text-muted-foreground")).toBe(false);
		const off = markOf("GitHub");
		expect(off.style.color).toBe("");
		expect(off.classList.contains("text-muted-foreground")).toBe(true);
	});

	it("keeps every mark visible in the dark dialog", async () => {
		theme.resolvedTheme = "dark";
		const contrast = (mark: SVGElement | null) => {
			const parts = mark?.style.color.match(/\d+/g) ?? [];
			expect(parts).toHaveLength(3);
			const hex = `#${parts.map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;
			return getContrastRatio(hex, "#252B38");
		};
		for (const brand of socialBrands) {
			const { container, unmount } = render(<NetworkIcon brand={brand} onPopover />);
			expect(contrast(container.querySelector("svg")), brand.name).toBeGreaterThanOrEqual(3);
			unmount();
		}
		// npm's own color is enough on a dark card, and not on the dialog.
		await open();
		press(/^Add npm,/);
		const dialog = await screen.findByRole("dialog");
		expect(contrast(dialog.querySelector("svg"))).toBeGreaterThanOrEqual(3);
	});

	it.each([
		["WhatsApp", "min-h-34", "pointer-coarse:min-h-36"],
		["Mastodon", "min-h-34", "pointer-coarse:min-h-36"],
		["GitLab", "min-h-27", "pointer-coarse:min-h-29"],
	])("keeps room for an error, so Add stays in place (%s)", async (name, ...room) => {
		await open();
		press(new RegExp(`^Add ${name},`));
		const dialog = await screen.findByRole("dialog");
		const box = within(dialog).getByRole("textbox").closest("[data-slot=form-field]");
		expect([...(box?.parentElement?.classList ?? [])]).toEqual(room);
	});

	describe("saving", () => {
		it("Try again says that it is saved when a load has shown that the failed save arrived", async () => {
			const { client } = await open();
			type(field("X"), "grace");
			await choose("GitHub", "Remove");
			await toastShown("GitHub removed");
			// Stored, and the answer is lost.
			let lose = (_: Error) => {};
			server.holdAnswer = new Promise((_, reject) => {
				lose = reject;
			});
			save();
			await waitFor(() => expect(server.requests).toHaveLength(1));
			await act(async () => lose(new Error("Failed to fetch")));
			await screen.findByRole("button", { name: "Try again" });
			server.holdAnswer = null;
			await reload(client);
			save();
			await toastShown("Changes saved. Your page is updated.");
			expect(server.requests).toHaveLength(1);
			// A removal can be undone until it is saved.
			await waitFor(() => expect(toastOf("GitHub removed")).toBeNull());
		});

		it("Try again fails again without a connection, also when the old value is typed back", async () => {
			await open();
			server.failLoad = 2;
			type(field("X"), "grace");
			save();
			await screen.findByRole("button", { name: "Try again" });
			expect(server.failLoad).toBe(1);
			const failure = barText();
			expect(failure).toContain("Couldn't save.");
			type(field("X"), "https://x.com/ada");
			save();
			await waitFor(() => expect(server.failLoad).toBe(0));
			await screen.findByRole("button", { name: "Try again" });
			expect(barText()).toBe(failure);
			expect(document.querySelector("[data-sonner-toast]")).toBeNull();
			expect(server.requests).toEqual([]);

			// Back online: now the server has said that nothing is left to save.
			save();
			await toastShown("Changes saved. Your page is updated.");
			await waitFor(() => expect(document.querySelector("[data-save-surface]")).toBeNull());
			expect(server.requests).toEqual([]);
		});

		it("shows an emptied field's error on Save, and says how to fix it", async () => {
			await open();
			type(field("X"), "");
			fireEvent.blur(field("X"));
			expect(field("X").getAttribute("aria-invalid")).toBeNull();
			const reason = screen.getByText("Add a link first");
			expect(toggle("X").getAttribute("aria-describedby")).toBe(reason.id);
			save();
			const error = await screen.findByText("Add your X link, or remove X.");
			expect(field("X").getAttribute("aria-describedby")).toContain(error.parentElement?.id);
			expect(barText()).toContain("1 field needs fixing");
			await waitFor(() => expect(document.activeElement).toBe(field("X")));
			expect(server.requests).toEqual([]);
		});

		it("shows a wrong value's error when the field is left", async () => {
			await open();
			type(field("X"), "ada lovelace");
			expect(field("X").getAttribute("aria-invalid")).toBeNull();
			fireEvent.blur(field("X"));
			expect(screen.getByText("Enter a username, like ada, or your X link.")).toBeTruthy();
			await screen.findByText("X link: Enter a username, like ada, or your X link.");
			expect(field("X").value).toBe("ada lovelace");
		});

		it("keeps a saved address of another site, says so, and lets other edits save", async () => {
			const foreign = "https://instagram.com/ada";
			server.rows = [saved("x", 1), { ...saved("github", 2), url: foreign }];
			await open();
			const why = "This link goes to Instagram. Enter a username, like ada, or your GitHub link.";
			const note = screen.getByText(`${why} The saved link stays until you change it.`);
			expect(field("GitHub").value).toBe(foreign);
			expect(field("GitHub").getAttribute("aria-describedby")).toBe(note.id);
			expect(field("GitHub").getAttribute("aria-invalid")).toBeNull();
			fireEvent.click(toggle("X"));
			await choose("GitHub", "Move up");
			save();
			await settled();
			expect(server.requests).toEqual([
				{
					changes: [{ slug: "x", url: "https://x.com/ada", isActive: false }],
					order: ["github", "x"],
				},
			]);

			type(field("GitHub"), "https://instagram.com/grace");
			fireEvent.blur(field("GitHub"));
			expect(screen.getByText(why)).toBeTruthy();
			save();
			await waitFor(() => expect(barText()).toContain("1 field needs fixing"));
			expect(server.requests).toHaveLength(1);
		});

		it("reads the whole address with the field", async () => {
			await open();
			const description = (name: string) =>
				field(name)
					.getAttribute("aria-describedby")
					?.split(" ")
					.map((id) => document.getElementById(id)?.textContent)
					.join(" ");
			expect(description("Instagram")).toBe("instagram.com/ada");
			type(field("X"), "");
			expect(description("X")).toBe("Add a link first");
			type(field("X"), "ada lovelace");
			fireEvent.blur(field("X"));
			expect(description("X")).toBe("Enter a username, like ada, or your X link.");
			await add("WhatsApp", "15551234567");
			type(field("WhatsApp"), "");
			expect(description("WhatsApp")).toBe(
				"Add a link first. Start with the country code, like +1 555 123 4567.",
			);
			save();
			await waitFor(() =>
				expect(description("WhatsApp")).toBe(
					"Add your WhatsApp link, or remove WhatsApp. Start with the country code, like +1 555 123 4567.",
				),
			);
			type(field("WhatsApp"), "ada");
			expect(description("WhatsApp")).toBe(
				"Enter your phone number with the country code, like 15551234567, or your WhatsApp link.",
			);
		});

		it("stops waiting after 30 seconds and keeps the work", async () => {
			await open();
			server.hold = new Promise(() => {});
			type(field("X"), "mine");
			vi.useFakeTimers({ shouldAdvanceTime: true });
			try {
				save();
				await vi.waitFor(() => expect(server.requests).toHaveLength(1));
				await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
			} finally {
				vi.useRealTimers();
			}
			await waitFor(() => expect(barText()).toContain("The server took too long to answer."));
			expect(field("X").value).toBe("mine");
		});

		it.each([
			[{ mode: "direct", available: false }, "Changes saved. Your page is updated."],
			[{ mode: "static", available: true }, "Changes saved. Publish to update your page."],
			[
				{ mode: "static", available: false },
				"Changes saved. Publishing isn't ready. Open the publishing status to see why.",
			],
		])("says once when visitors see it: %o", async (status, text) => {
			server.status = status;
			await open();
			fireEvent.click(toggle("X"));
			save();
			await waitFor(() => expect(toastOf(text)).toBeTruthy());
			expect(document.querySelectorAll("[data-sonner-toast]")).toHaveLength(1);
		});

		it("shows a failed save in the bar only, and keeps the work", async () => {
			server.failSave = Object.assign(new Error("boom"), { data: { httpStatus: 500 } });
			await open();
			type(field("X"), "grace");
			save();
			await screen.findByRole("button", { name: "Try again" });
			expect(barText()).toContain(
				"Couldn't save. The server had a problem. Your changes are still here.",
			);
			expect(document.querySelector("[data-sonner-toast]")).toBeNull();
			expect(field("X").value).toBe("grace");
			server.failSave = null;
			save();
			await settled();
			expect(server.requests).toHaveLength(2);
		});

		it("keeps what is typed during a save, unsaved", async () => {
			let finish = () => {};
			server.hold = new Promise((resolve) => {
				finish = resolve;
			});
			await open();
			type(field("X"), "first");
			save();
			await waitFor(() => expect(server.requests).toHaveLength(1));
			press("Saving…");
			expect(field("X").disabled).toBe(false);
			type(field("X"), "second");
			await act(async () => finish());
			await waitFor(() => expect(barText()).toContain("Unsaved changes"));
			expect(server.requests).toHaveLength(1);
			expect(field("X").value).toBe("second");
			press("Discard");
			expect(field("X").value).toBe("first");
		});

		it("brings a discarded edit back with Undo, until the next edit", async () => {
			await open();
			type(field("X"), "grace");
			await choose("X", "Move down");
			press("Discard");
			expect(field("X").value).toBe("ada");
			expect(listOrder()).toEqual(["x", "github", "instagram"]);
			await undo("Changes discarded");
			expect(field("X").value).toBe("grace");
			expect(listOrder()).toEqual(["github", "x", "instagram"]);
			await waitFor(() => expect(toastOf("Changes discarded")).toBeNull());

			press("Discard");
			await toastShown("Changes discarded");
			fireEvent.click(toggle("X"));
			await waitFor(() => expect(toastOf("Changes discarded")).toBeNull());
		});
	});

	describe("the same network changed somewhere else", () => {
		const elsewhere = (slug: string, patch: Partial<Row>) => {
			server.rows = server.rows.map((row) => (row.slug === slug ? { ...row, ...patch } : row));
		};
		const failSave = async () => {
			server.failSave = Object.assign(new Error("boom"), { data: { httpStatus: 500 } });
			save();
			await screen.findByRole("button", { name: "Try again" });
			server.failSave = null;
		};

		it("asks before it replaces a network that a refresh listed while the dialog was open", async () => {
			const { client } = await open();
			press(/^Add YouTube/);
			const dialog = await screen.findByRole("dialog");
			type(within(dialog).getByRole("textbox"), "mine");
			server.rows.push({ ...saved("youtube", 5), url: "https://youtube.com/@theirs" });
			await reload(client);
			fireEvent.click(within(dialog).getByRole("button", { name: "Add YouTube" }));
			await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
			expect(field("YouTube").value).toBe("mine");
			await waitFor(() => expect(barText()).toContain(CHANGED));
			press("Discard");
			expect(field("YouTube").value).toBe("theirs");
		});

		it("follows the server again after a failed save, once the field is put back and a load answered", async () => {
			const { client } = await open();
			type(field("X"), "mine");
			await failSave();
			type(field("X"), "ada");
			await reload(client);
			elsewhere("x", { url: "https://x.com/theirs" });
			await reload(client);
			await waitFor(() => expect(field("X").value).toBe("theirs"));
			expect(barText()).not.toContain(CHANGED);
		});

		it("keeps the value that was put back when the failed save did arrive", async () => {
			const { client } = await open();
			type(field("X"), "mine");
			await failSave();
			type(field("X"), "ada");
			elsewhere("x", { url: "https://x.com/mine" });
			await reload(client);
			expect(field("X").value).toBe("ada");
			save();
			await settled();
			expect(server.requests[1]).toEqual({
				changes: [{ slug: "x", url: "https://x.com/ada", isActive: true }],
			});
		});

		it("ends a conflict for good when both sides hold the same value", async () => {
			const { client } = await open();
			type(field("X"), "mine");
			elsewhere("x", { url: "https://x.com/theirs" });
			await reload(client);
			await waitFor(() => expect(barText()).toContain(CHANGED));
			type(field("X"), "theirs");
			type(field("X"), "mine-again");
			expect(barText()).not.toContain(CHANGED);
			elsewhere("x", { url: "https://x.com/newest" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			expect(server.requests).toEqual([]);
		});

		it("takes the old value coming back after a save as someone else's change", async () => {
			const { client } = await open();
			type(field("X"), "mine");
			save();
			await settled();
			await reload(client);
			type(field("X"), "newer");
			elsewhere("x", { url: "https://x.com/ada" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			expect(server.requests).toHaveLength(1);
		});

		it("also when a refresh brought the saved value before the save was answered", async () => {
			const { client } = await open();
			let answer = () => {};
			server.holdAnswer = new Promise((resolve) => {
				answer = resolve;
			});
			type(field("X"), "mine");
			save();
			await waitFor(() => expect(server.rows.some(({ url }) => url.endsWith("/mine"))).toBe(true));
			await reload(client);
			answer();
			await settled();
			// The load after the save, with an answer equal to the last one.
			await reload(client);
			type(field("X"), "newer");
			elsewhere("x", { url: "https://x.com/ada" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			expect(server.requests).toHaveLength(1);
		});

		it("stops once, then saves what is on screen", async () => {
			await open();
			type(field("X"), "mine");
			elsewhere("x", { url: "https://x.com/theirs" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			expect(server.requests).toEqual([]);
			save();
			await settled();
			expect(server.requests).toEqual([
				{ changes: [{ slug: "x", url: "https://x.com/mine", isActive: true }] },
			]);
		});

		it("warns again when a second network changed after the first warning", async () => {
			await open();
			type(field("X"), "mine");
			type(field("Instagram"), "mine");
			elsewhere("x", { url: "https://x.com/theirs" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			elsewhere("instagram", { url: "https://instagram.com/theirs" });
			save();
			// A running save takes the text's place, and it comes back for the second network.
			expect(barText()).not.toContain(CHANGED);
			await waitFor(() => expect(barText()).toContain(CHANGED));
			expect(server.requests).toEqual([]);
			save();
			await settled();
			expect(server.requests[0]?.changes).toHaveLength(2);
		});

		it("sends the part not edited here as the server has it now, without a warning", async () => {
			await open();
			type(field("X"), "mine");
			elsewhere("x", { isActive: false });
			elsewhere("instagram", { url: "https://instagram.com/new" });
			save();
			await settled();
			expect(server.requests).toEqual([
				{ changes: [{ slug: "x", url: "https://x.com/mine", isActive: false }] },
			]);
			expect(field("Instagram").value).toBe("new");
		});

		it("asks before it removes a network that was edited, or adds one that is there", async () => {
			await open();
			await choose("X", "Remove");
			elsewhere("x", { url: "https://x.com/theirs" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			press("Discard");
			expect(field("X").value).toBe("theirs");

			await add("YouTube", "mine");
			server.rows.push({ ...saved("youtube", 5), url: "https://youtube.com/@theirs" });
			save();
			await waitFor(() => expect(barText()).toContain(CHANGED));
			expect(server.requests).toEqual([]);
			press("Discard");
			expect(field("YouTube").value).toBe("theirs");
		});

		it("warns at once after a refresh, and then the first Save sends", async () => {
			const { client } = await open();
			fireEvent.click(toggle("X"));
			elsewhere("x", { url: "https://x.com/theirs" });
			await act(async () => void (await client.refetchQueries({ queryKey: [["social", "list"]] })));
			await waitFor(() => expect(field("X").value).toBe("theirs"));
			expect(barText()).not.toContain(CHANGED);

			type(field("X"), "mine");
			elsewhere("x", { url: "https://x.com/newer" });
			await act(async () => void (await client.refetchQueries({ queryKey: [["social", "list"]] })));
			await waitFor(() => expect(barText()).toContain(CHANGED));
			save();
			await settled();
			expect(server.requests).toEqual([
				{ changes: [{ slug: "x", url: "https://x.com/mine", isActive: false }] },
			]);
		});
	});

	it("reports a burst of typing to the preview once, after it settles", async () => {
		const { live } = await open();
		await waitFor(() => expect(live.calls).toHaveBeenCalled());
		live.calls.mockClear();
		type(field("X"), "a");
		type(field("X"), "ab");
		expect(live.calls).not.toHaveBeenCalled();
		await waitFor(() => expect(live.calls).toHaveBeenCalled());
		expect(live.calls.mock.calls).toEqual([
			[
				[
					expect.objectContaining({ slug: "x", url: "https://x.com/ab" }),
					expect.objectContaining({ slug: "instagram" }),
				],
			],
		]);
	});
});
