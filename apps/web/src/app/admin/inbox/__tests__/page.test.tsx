import { focusManager, type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	button,
	closeSlow,
	confirmDelete,
	contactForm,
	errorToasts,
	heading,
	type ListInput,
	type Message,
	many,
	markAllRead,
	matching,
	message,
	pollUnread,
	queryRow,
	quickButton,
	renderInbox,
	row,
	rowCount,
	rowNames,
	server,
	setPanes,
	settle,
	showInbox,
	startSelecting,
	toast,
} from "./inbox-harness";

const LIMIT_TEXT =
	"Your page reached its limit of 7 messages a day. Visitors can write to you again on January 1 at 6:00 PM.";
const POLICY_TEXT =
	/Your form collects names and email addresses, but your page has no privacy policy\./;
const EMAIL_ONLY = {
	contact_delivery: "email",
	email_api_key: "••••••",
	email_from: "den@example.com",
};
/** As in a browser: a closing dialog stays in the page until its fade is done. */
const withFade = () => {
	Element.prototype.getAnimations = function () {
		if (!this.closest('[role="alertdialog"]')) return [];
		const finished = new Promise<void>((done) => void setTimeout(done, 120));
		const timing = { endTime: 120, iterations: 1 };
		const effect = { target: this, getComputedTiming: () => timing, getTiming: () => timing };
		return [{ finished, pending: false, playState: "running", effect }] as never;
	};
};

describe("a read state under a filter", () => {
	beforeEach(() => {
		server.messages = [
			message("ada", "Ada", { isRead: false }),
			message("sam", "Sam", { isRead: false }),
		];
	});

	it("keeps the message in its place, in its new state, until the filter changes", async () => {
		renderInbox("?filter=unread");
		fireEvent.click(await row("Ada"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		await waitFor(() => expect(queryRow("Ada")).toHaveAccessibleName("Ada"));
		expect(rowNames()).toEqual(["Ada", "Sam"]);
		// The other one, of one message, comes with a load under Unread.
		expect(server.list.mock.calls.filter(([input]) => input.limit === 51)).toHaveLength(1);

		fireEvent.click(button(/^Read$/));
		await waitFor(() => expect(rowNames()).toEqual(["Ada"]));
		fireEvent.click(button(/^Unread/));
		await waitFor(() => expect(rowNames()).toEqual(["Sam"]));
	});

	it("puts the old state back in the same row when marking fails", async () => {
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox("?filter=unread");
		fireEvent.click(await row("Ada"));
		await waitFor(() => expect(errorToasts()).toHaveLength(1));
		expect(rowNames()).toEqual(["Ada", "Sam"]);
		expect(button("Ada unread")).toBeTruthy();
	});

	it("keeps the open message when a refresh takes its row away", async () => {
		const client = renderInbox("?filter=unread");
		fireEvent.click(await row("Ada"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await waitFor(() => expect(rowNames()).toEqual(["Sam"]));
		expect(await heading("Ada")).toBeTruthy();
	});

	it("moves focus to the next row when a refresh removes the one that has it", async () => {
		const client = renderInbox("?filter=unread");
		(await row("Ada")).focus();
		(server.messages[0] as Message).isRead = true;
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await waitFor(() => expect(rowNames()).toEqual(["Sam"]));
		await waitFor(() => expect(button("Sam unread")).toHaveFocus());
	});

	it("moves focus to the empty heading when the last row goes", async () => {
		server.messages.length = 1;
		const client = renderInbox("?filter=unread");
		(await row("Ada")).focus();
		server.messages = [];
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await waitFor(async () => expect(await heading("No unread messages")).toHaveFocus());
	});

	it("leaves focus alone when the last row goes while it is somewhere else", async () => {
		server.messages.length = 1;
		const client = renderInbox("?filter=unread");
		(await row("Ada")).focus();
		button(/^Unread/).focus();
		server.messages = [];
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await heading("No unread messages");
		expect(button(/^Unread/)).toHaveFocus();
	});
});

describe("a linked message", () => {
	it("opens past the loaded rows with one request and leaves the list alone", async () => {
		server.messages = many(60, { isRead: false });
		renderInbox("?message=m60");
		await heading("Sender 60");
		await waitFor(() =>
			expect(server.setRead).toHaveBeenCalledExactlyOnceWith({ ids: ["m60"], isRead: true }),
		);
		expect(server.get).toHaveBeenCalledExactlyOnceWith({ id: "m60" });
		expect(server.list).toHaveBeenCalledOnce();
		expect(rowCount()).toBe(50);
	});

	it("does not ask for a message that is in the list", async () => {
		renderInbox("?message=sam");
		await heading("Sam");
		expect(server.get).not.toHaveBeenCalled();
	});

	it("says when it is gone and offers the list", async () => {
		renderInbox("?message=gone&filter=read");
		expect(await heading("This message isn't here anymore")).toBeTruthy();
		fireEvent.click(button("Show all messages"));
		expect(window.location.search).toBe("");
		expect(screen.queryByText("This message isn't here anymore")).toBeNull();
		await waitFor(() => expect(button("Ada Lovelace")).toHaveFocus());
	});

	it("says a message with an impossible id is gone, without asking", async () => {
		renderInbox(`?message=${"x".repeat(101)}`);
		expect(await heading("This message isn't here anymore")).toBeTruthy();
		await row("Sam");
		expect(server.get).not.toHaveBeenCalled();
	});

	it("shows a failed read in the message pane", async () => {
		server.get.mockRejectedValueOnce(new Error("no"));
		renderInbox("?message=other");
		expect(await screen.findByText("Couldn't load this message")).toBeTruthy();
		// The list had loaded before Otto was added.
		server.messages.push(message("other", "Otto"));
		fireEvent.click(button("Try again"));
		expect(await heading("Otto")).toBeTruthy();
	});
});

describe("one pane at a time", () => {
	beforeEach(() => setPanes(1));

	it("adds a step to the address, and Back returns to the same row and scroll position", async () => {
		renderInbox();
		const sam = await row("Sam");
		vi.stubGlobal("scrollY", 640);
		fireEvent.click(sam);
		expect(window.location.search).toBe("?message=sam");
		await waitFor(() => expect(screen.getByRole("heading", { level: 2 })).toHaveFocus());
		act(() => window.history.back());
		await waitFor(() => expect(window.location.search).toBe(""));
		await waitFor(() => expect(button("Sam")).toHaveFocus());
		expect(window.scrollTo).toHaveBeenLastCalledWith(0, 640);
	});

	it("does the same from Back to Inbox", async () => {
		renderInbox();
		fireEvent.click(await row("Sam"));
		const steps = window.history.length;
		fireEvent.click(await screen.findByRole("button", { name: "Back to Inbox" }));
		await waitFor(() => expect(button("Sam")).toHaveFocus());
		expect(window.location.search).toBe("");
		expect(window.history.length).toBe(steps);
	});

	it("replaces the address of a linked message and goes to its row", async () => {
		renderInbox("?message=sam");
		const back = vi.spyOn(window.history, "back");
		fireEvent.click(await screen.findByRole("button", { name: "Back to Inbox" }));
		expect(back).not.toHaveBeenCalled();
		back.mockRestore();
		await waitFor(() => expect(button("Sam")).toHaveFocus());
	});

	it("goes to the page heading when that row is not loaded", async () => {
		server.messages = many(60);
		renderInbox("?message=m60");
		await heading("Sender 60");
		fireEvent.click(button("Back to Inbox"));
		await waitFor(() =>
			expect(screen.getByRole("heading", { level: 1, name: "Inbox" })).toHaveFocus(),
		);
	});

	it("goes to the heading of a message that is gone", async () => {
		renderInbox();
		await row("Sam");
		act(() => window.history.pushState(null, "", "?message=gone"));
		await waitFor(async () =>
			expect(await heading("This message isn't here anymore")).toHaveFocus(),
		);
	});

	it("keeps focus on something visible when the window gets narrower or wider", async () => {
		let isWide = true;
		const listeners = new Set<() => void>();
		vi.stubGlobal("matchMedia", () => ({
			get matches() {
				return isWide;
			},
			addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
			removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
		}));
		const resize = (wide: boolean) =>
			act(() => {
				isWide = wide;
				for (const listener of [...listeners]) listener();
			});
		renderInbox("?message=sam");
		const name = await heading("Sam");
		(await row("Sam")).focus();
		resize(false);
		await waitFor(() => expect(name).toHaveFocus());
		button("Back to Inbox").focus();
		resize(true);
		await waitFor(() => expect(name).toHaveFocus());
		button("Delete").focus();
		resize(false);
		expect(button("Delete")).toHaveFocus();
	});

	it("goes back to the list after a delete, with focus on the next row", async () => {
		server.messages.push(message("zoe", "Zoe"));
		renderInbox();
		fireEvent.click(await row("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(window.location.search).toBe(""));
		await waitFor(() => expect(button("Zoe")).toHaveFocus());
		expect(queryRow("Sam")).toBeNull();
	});
});

describe("new messages", () => {
	it("wait for the button: nothing changes before it is pressed", async () => {
		const client = renderInbox();
		fireEvent.click(await row("Sam"));
		await startSelecting("Ada Lovelace");
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await pollUnread(client);
		const show = await screen.findByRole("button", { name: "Show new messages" });
		expect(rowNames()).toEqual(["Ada Lovelace", "Sam"]);
		expect(await heading("Sam")).toBeTruthy();
		expect(screen.getByText("1 of 2 selected")).toBeTruthy();
		// The newest message is asked for alone; the list itself is not loaded again.
		expect(server.list.mock.calls.filter(([input]) => input.limit === 51)).toHaveLength(1);

		fireEvent.click(show);
		await waitFor(() => expect(rowNames()).toEqual(["Nia", "Ada Lovelace", "Sam"]));
		await waitFor(() =>
			expect(screen.getByRole("checkbox", { name: "Select message from Nia" })).toHaveFocus(),
		);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
	});

	it.each(["", "?filter=unread"])("arrive in an empty list too (%s)", async (search) => {
		server.messages = [];
		const client = renderInbox(search);
		await heading(search ? "No unread messages" : "No messages yet");
		server.messages = [message("new", "Nia", { isRead: false })];
		await pollUnread(client);
		const show = await screen.findByRole("button", { name: "Show new messages" });
		expect(screen.getByText("New messages arrived.")).toHaveAttribute("role", "status");
		show.focus();
		fireEvent.click(show);
		await waitFor(() => expect(button("Nia unread")).toHaveFocus());
	});

	it("are noticed when the first count failed", async () => {
		server.unreadCount.mockRejectedValueOnce(new Error("no"));
		const client = renderInbox();
		await row("Sam");
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"], "newest"] }));
		expect(await screen.findByRole("button", { name: "Show new messages" })).toBeTruthy();
	});

	it("are not the messages marked unread here", async () => {
		const client = renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Mark as unread"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		await pollUnread(client);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
	});

	it("are noticed after some were read somewhere else", async () => {
		server.messages = many(3, { isRead: false });
		const client = renderInbox();
		await row("Sender 1");
		for (const m of server.messages) m.isRead = true;
		await pollUnread(client);
		// The list is loaded again first: a refresh for that may show what is new without the button.
		await waitFor(() => expect(button("Sender 1")).toBeTruthy());
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await pollUnread(client);
		expect(await screen.findByRole("button", { name: "Show new messages" })).toBeTruthy();
	});
});

describe("Accept messages", () => {
	const accept = () => screen.getByRole("switch", { name: "Accept messages" });

	it("is the header's one action and says that it saves by itself", async () => {
		renderInbox();
		await row("Sam");
		const header = document.querySelector("header") as HTMLElement;
		expect(within(header).getAllByRole("switch")).toEqual([accept()]);
		expect(within(header).queryByRole("button")).toBeNull();
		expect(accept()).toHaveAccessibleDescription(
			"Visitors can write to you. Takes effect right away.",
		);
		fireEvent.click(accept());
		expect(accept()).toHaveAccessibleDescription(
			"Your page doesn't show the contact form while this is off. Messages you already have stay here. Takes effect right away.",
		);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can't write to you", expect.anything()),
		);
	});

	it("names the way to a hidden form while there are messages", async () => {
		server.blocks = [contactForm({ isEnabled: false })];
		renderInbox();
		await row("Sam");
		await waitFor(() =>
			expect(accept()).toHaveAccessibleDescription(
				"Your contact form is hidden. Show it on your page so people can write to you. Go to your blocks",
			),
		);
		expect(screen.getByRole("link", { name: "Go to your blocks" })).toHaveAttribute(
			"href",
			"/admin/links",
		);
		cleanup();
		// The empty state has that button itself.
		server.messages = [];
		renderInbox();
		await heading("Your contact form is hidden");
		expect(screen.getAllByRole("link", { name: "Go to your blocks" })).toHaveLength(1);
	});

	it("says that new messages go to email while the list has older ones", async () => {
		Object.assign(server.settings, EMAIL_ONLY);
		renderInbox();
		await row("Sam");
		await waitFor(() =>
			expect(accept()).toHaveAccessibleDescription(
				"Visitors can write to you. Takes effect right away. New messages go to your email. Email settings",
			),
		);
		expect(screen.getByRole("link", { name: "Email settings" })).toHaveAttribute(
			"href",
			"/admin/settings/email",
		);
		cleanup();
		// The server stores what it can't send.
		server.settings.email_api_key = "";
		renderInbox();
		await row("Sam");
		await waitFor(() =>
			expect(accept()).toHaveAccessibleDescription(
				"Visitors can write to you. Takes effect right away. Email isn't set up, so new messages show up here. Email settings",
			),
		);
		cleanup();
		server.settings.email_api_key = EMAIL_ONLY.email_api_key;
		// The missing step comes first.
		server.blocks = [contactForm({ isEnabled: false })];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).toHaveAccessibleDescription(/Go to your blocks$/));
		expect(accept()).not.toHaveAccessibleDescription(/email/);
		cleanup();
		// The empty state says it itself.
		server.blocks = [contactForm()];
		server.messages = [];
		renderInbox();
		await heading("Messages go to your email");
		expect(accept()).not.toHaveAccessibleDescription(/email/);
	});

	it.each([
		["", "Email isn't set up, so new messages show up here."],
		["••••••", "New messages go to your email."],
	])(
		"asks for the key of the chosen service, not for Resend's: %s",
		async (brevo_api_key, note) => {
			Object.assign(server.settings, EMAIL_ONLY, { email_provider: "brevo", brevo_api_key });
			renderInbox();
			await row("Sam");
			await waitFor(() =>
				expect(accept()).toHaveAccessibleDescription(
					`Visitors can write to you. Takes effect right away. ${note} Email settings`,
				),
			);
		},
	);

	it("promises no delivery while a spam protection key is missing", async () => {
		const noSecret = { captcha_provider: "turnstile", captcha_site_key: "0x1" };
		// A restored backup has neither secret.
		for (const email_api_key of [EMAIL_ONLY.email_api_key, ""]) {
			Object.assign(server.settings, EMAIL_ONLY, noSecret, { email_api_key });
			renderInbox();
			await row("Sam");
			await waitFor(() =>
				expect(accept()).toHaveAccessibleDescription(
					"Messages are on, but a spam protection key is missing. Email settings",
				),
			);
			cleanup();
		}
	});

	it("does not draw the switch before the setting is known", async () => {
		let answer = () => {};
		server.getAll.mockReturnValue(
			new Promise((done) => (answer = () => done({ ...server.settings }))),
		);
		renderInbox();
		await row("Sam");
		expect(accept()).toHaveClass("invisible");
		await act(async () => answer());
		await waitFor(() => expect(accept()).not.toHaveClass("invisible"));
		expect(accept()).toBeChecked();
	});

	it("asks for the hidden form to be shown, not for a second one", async () => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [contactForm({ status: "draft" })];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Messages are on. Show your contact form so people can write to you.",
				expect.anything(),
			),
		);
	});

	it("changes at once, saves, and says what visitors can do", async () => {
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		expect(accept()).not.toBeChecked();
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can't write to you", expect.anything()),
		);
		expect(server.update).toHaveBeenCalledWith({ key: "contact_form_enabled", value: "false" });
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can write to you", expect.anything()),
		);
	});

	it.each([
		["true", "Couldn't turn messages off. Try again."],
		["false", "Couldn't turn messages on. Try again."],
	])("goes back when it can't be saved (was %s)", async (value, text) => {
		server.settings.contact_form_enabled = value;
		server.update.mockRejectedValue(new Error("no"));
		renderInbox();
		await waitFor(() => expect(accept()).toHaveAttribute("aria-checked", value));
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() => expect(errorToasts()).toEqual([text]));
		expect(accept()).toHaveAttribute("aria-checked", value);
	});

	it("asks for a contact form when none is on the page", async () => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Messages are on. Add a contact form so people can write to you.",
				expect.anything(),
			),
		);
	});

	it("does not claim that a static page shows the form before the next publish", async () => {
		server.settings.contact_form_enabled = "false";
		server.publication.mockReturnValue({ mode: "static", available: true });
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Messages are on. Publish to update your page.",
				expect.anything(),
			),
		);
	});

	/** Each write waits for `answer`: "ok", "refused" (nothing stored) or "lost" (stored, no answer). */
	const hold = () => {
		const waiting: ((how: "ok" | "refused" | "lost") => void)[] = [];
		server.update.mockImplementation(
			({ key, value }: { key: string; value: string }) =>
				new Promise((resolve, reject) => {
					waiting.push((how) => {
						if (how !== "refused") server.settings[key] = value;
						if (how === "ok") resolve(undefined);
						else reject(new TypeError("Failed to fetch"));
					});
				}),
		);
		return async (how: "ok" | "refused" | "lost") => {
			await waitFor(() => expect(waiting).toHaveLength(1));
			await act(async () => waiting.shift()?.(how));
		};
	};

	it("shows what is stored when the answer to a change is lost", async () => {
		const answer = hold();
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		await answer("lost");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can't write to you", expect.anything()),
		);
		expect(accept()).not.toBeChecked();
		expect(errorToasts()).toEqual([]);
	});

	it("says it doesn't know when that can't be read either, and asks again on Try again", async () => {
		const answer = hold();
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		server.getSetting.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await answer("lost");
		await waitFor(() => expect(errorToasts()).toEqual(["Couldn't check whether messages are on."]));
		const action: unknown = vi.mocked(toast.error).mock.lastCall?.[1]?.action;
		const retry = action as { onClick: () => void };
		let saidAt = 0;
		vi.mocked(toast.success).mockImplementationOnce(() => {
			saidAt = performance.now();
			return "said";
		});
		const pressedAt = performance.now();
		await act(async () => retry.onClick());
		// The answer is there, but the pressed toast is still leaving and would take this one along.
		expect(toast.success).not.toHaveBeenCalled();
		await waitFor(() => expect(accept()).not.toBeChecked());
		expect(toast.success).toHaveBeenCalledWith("Visitors can't write to you", expect.anything());
		// Sonner takes 200ms and two animation frames (33ms each on a slow screen) to remove a
		// pressed toast, and everything with its id.
		expect(saidAt - pressedAt).toBeGreaterThan(300);
		expect(server.update).toHaveBeenCalledTimes(1);
	});

	it.each(["ok", "lost", "refused"] as const)(
		"takes a second press while it saves, and the last choice wins (first answer %s)",
		async (first) => {
			const answer = hold();
			renderInbox();
			await waitFor(() => expect(accept()).toBeChecked());
			fireEvent.click(accept());
			fireEvent.click(accept());
			expect(accept()).toBeChecked();
			await answer(first);
			await answer("ok");
			await waitFor(() =>
				expect(toast.success).toHaveBeenCalledWith("Visitors can write to you", expect.anything()),
			);
			expect(server.settings.contact_form_enabled).toBe("true");
			expect(accept()).toBeChecked();
			expect(errorToasts()).toEqual([]);
		},
	);

	const successToasts = () => vi.mocked(toast.success).mock.calls.map(([text]) => text);
	/** Turning off failed, nothing is stored, and the read failed too. Gives the toast's Try again. */
	const toTryAgain = async () => {
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		server.getSetting.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		server.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		fireEvent.click(accept());
		await waitFor(() => expect(errorToasts()).toEqual(["Couldn't check whether messages are on."]));
		const action: unknown = vi.mocked(toast.error).mock.lastCall?.[1]?.action;
		return (action as { onClick: () => void }).onClick;
	};

	it("keeps a change made and saved while Try again still waits", async () => {
		const tryAgain = await toTryAgain();
		await act(async () => tryAgain());
		await settle(20);
		fireEvent.click(accept());
		await settle(500);
		expect(server.settings.contact_form_enabled).toBe("false");
		expect(accept()).not.toBeChecked();
		expect(successToasts()).toEqual(["Visitors can't write to you"]);
	});

	it("does not judge a change by a read that began before it", async () => {
		const tryAgain = await toTryAgain();
		let answerOldRead = () => {};
		server.getSetting.mockImplementationOnce(
			({ key }: { key: string }) =>
				new Promise((resolve) => {
					answerOldRead = () => resolve({ key, value: "true" });
				}),
		);
		await act(async () => tryAgain());
		const answer = hold();
		fireEvent.click(accept());
		await answer("lost");
		await act(async () => answerOldRead());
		await settle(500);
		expect(server.settings.contact_form_enabled).toBe("false");
		expect(accept()).not.toBeChecked();
		expect(successToasts()).toEqual(["Visitors can't write to you"]);
		// Only the one from before Try again.
		expect(errorToasts()).toHaveLength(1);
	});

	/** Opens the Inbox again after `cleanup()`, with the answers the app already has. */
	const comeBack = async (client: QueryClient) => {
		// Imported here, after the harness has set its mocks.
		const { default: InboxPage } = await import("../page");
		render(
			<QueryClientProvider client={client}>
				<InboxPage />
			</QueryClientProvider>,
		);
	};

	it.each(["ok", "lost", "refused"] as const)(
		"drops a choice that waited from before leaving once it is pressed again (first answer %s)",
		async (first) => {
			const answer = hold();
			const client = renderInbox();
			await waitFor(() => expect(accept()).toBeChecked());
			fireEvent.click(accept());
			fireEvent.click(accept());
			await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
			cleanup();
			await comeBack(client);
			await waitFor(() => expect(accept()).toBeChecked());
			fireEvent.click(accept());
			await answer(first);
			await answer("ok");
			await settle(50);
			expect(server.update.mock.calls.map(([input]) => input.value)).toEqual(["false", "false"]);
			expect(server.settings.contact_form_enabled).toBe("false");
			expect(successToasts()).toEqual(["Visitors can't write to you"]);
			expect(errorToasts()).toEqual([]);
			expect(accept()).not.toBeChecked();
		},
	);

	it("still sends the choice that waited when nobody presses again after leaving", async () => {
		const answer = hold();
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		fireEvent.click(accept());
		cleanup();
		await answer("ok");
		await answer("ok");
		expect(server.update.mock.calls.map(([input]) => input.value)).toEqual(["false", "true"]);
		expect(server.settings.contact_form_enabled).toBe("true");
	});

	it("says nothing from a Try again of before leaving once the switch is pressed again", async () => {
		const answer = hold();
		const client = renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		server.getSetting.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		fireEvent.click(accept());
		await answer("refused");
		await waitFor(() => expect(errorToasts()).toHaveLength(1));
		const action: unknown = vi.mocked(toast.error).mock.lastCall?.[1]?.action;
		cleanup();
		await comeBack(client);
		await waitFor(() => expect(accept()).toBeChecked());
		await act(async () => (action as { onClick: () => void }).onClick());
		fireEvent.click(accept());
		await settle(500);
		expect(successToasts()).toEqual([]);
		await answer("ok");
		await waitFor(() => expect(successToasts()).toEqual(["Visitors can't write to you"]));
	});

	it("saves one change at a time, also after leaving the Inbox and coming back", async () => {
		const answer = hold();
		const client = renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
		cleanup();
		await comeBack(client);
		// Not saved yet, so it still shows on: off again, then on.
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		fireEvent.click(accept());
		await settle(50);
		expect(server.update).toHaveBeenCalledTimes(1);
		await answer("ok");
		await answer("ok");
		await answer("ok");
		await waitFor(() => expect(successToasts().at(-1)).toBe("Visitors can write to you"));
		expect(accept()).toBeChecked();
		expect(server.update.mock.calls.map(([input]) => input.value)).toEqual([
			"false",
			"false",
			"true",
		]);
		expect(server.settings.contact_form_enabled).toBe("true");
	});

	it("says when you are signed out", async () => {
		server.update.mockRejectedValue(Object.assign(new Error(), { data: { httpStatus: 401 } }));
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		await waitFor(() => expect(errorToasts()).toEqual(["You're signed out."]));
	});
});

describe("filters", () => {
	beforeEach(() => {
		server.blocks = [contactForm(), contactForm({ id: "form-2", title: "" })];
		server.messages = [
			message("ada", "Ada", { isRead: false, blockId: "form-1" }),
			message("sam", "Sam", { isRead: false, blockId: "form-2" }),
		];
	});

	it("restores them from the address and writes changes back", async () => {
		renderInbox("?filter=unread");
		await row("Ada");
		expect(server.list).toHaveBeenCalledWith({ isRead: false, limit: 51 });
		expect(button(/^Unread, ?2$/)).toHaveAttribute("aria-pressed", "true");
		fireEvent.click(button(/^Read$/));
		expect(window.location.search).toBe("?filter=read");
		fireEvent.click(await screen.findByRole("button", { name: "All" }));
		expect(window.location.search).toBe("");
	});

	it("ignores a form that no control can clear", async () => {
		server.blocks = [contactForm()];
		renderInbox("?form=deleted-block");
		await waitFor(() => expect(server.list.mock.lastCall?.[0]).toEqual({ limit: 51 }));
	});

	it("tells two forms with one title apart", async () => {
		server.blocks = ["Contact", "Contact", "All forms", "Hire me"].map((title, i) =>
			contactForm({ id: `form-${i + 1}`, title }),
		);
		renderInbox("?form=form-2");
		await row("Sam");
		const box = screen.getByRole("combobox", { name: "Filter by form" });
		expect(box).toHaveTextContent("Contact (form 2)");
		fireEvent.click(box);
		await screen.findByRole("option", { name: "Hire me" });
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
			"All forms",
			"Contact (form 1)",
			"Contact (form 2)",
			"All forms (form 3)",
			"Hire me",
		]);
	});

	it("never gives two forms one label", async () => {
		server.blocks = ["Contact", "Contact", "Contact (form 1)"].map((title, i) =>
			contactForm({ id: `form-${i + 1}`, title }),
		);
		renderInbox();
		await row("Sam");
		fireEvent.click(screen.getByRole("combobox", { name: "Filter by form" }));
		await screen.findByRole("option", { name: "Contact (form 2)" });
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
			"All forms",
			"Contact (form 1)",
			"Contact (form 2)",
			"Contact (form 1) (form 3)",
		]);
	});

	it("keeps no room for the select bar when nothing matches", async () => {
		server.messages = many(3, { isRead: true });
		renderInbox();
		await row("Sender 1");
		expect(screen.getByText("Select all shown")).toBeTruthy();
		fireEvent.click(button("Unread"));
		await heading("No unread messages");
		expect(screen.queryByText("Select all shown")).toBeNull();
	});

	it("keeps no room for the select bar when a filtered list does not load", async () => {
		server.messages = many(3, { isRead: true });
		renderInbox();
		await row("Sender 1");
		expect(screen.getByText("Select all shown")).toBeTruthy();
		server.list.mockRejectedValue(new Error("no"));
		fireEvent.click(button("Unread"));
		await screen.findByText("Couldn't load your messages");
		expect(screen.queryByText("Select all shown")).toBeNull();
	});

	it("marks all as read only for the form that is chosen", async () => {
		renderInbox("?form=form-1");
		await row("Ada");
		expect(screen.getByRole("combobox", { name: "Filter by form" })).toHaveTextContent("Contact");
		const dialog = await markAllRead();
		expect(dialog).toHaveAccessibleName("Mark all messages from this form as read?");
		expect(dialog).toHaveAccessibleDescription(
			"This also marks messages that aren't in the list yet. You can't undo this.",
		);
		await waitFor(() => expect(server.markAllRead).toHaveBeenCalledWith({ blockId: "form-1" }));
		await waitFor(() => expect(button("Ada")).toBeTruthy());
		expect(server.messages.map((m) => m.isRead)).toEqual([true, false]);
	});

	it("shows every message when the forms can't be loaded", async () => {
		server.listBlocks.mockRejectedValue(new Error("no"));
		renderInbox("?form=gone");
		await row("Sam");
		expect(server.list).toHaveBeenCalledWith({ limit: 51 });
		expect(rowNames()).toEqual(["Ada", "Sam"]);
	});

	it("counts, offers and announces only what belongs to the form that is chosen", async () => {
		server.messages = [
			message("ada", "Ada", { blockId: "form-1" }),
			message("sam", "Sam", { isRead: false, blockId: "form-2" }),
		];
		const client = renderInbox("?form=form-1");
		await row("Ada");
		expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
		server.messages.unshift(message("kim", "Kim", { isRead: false, blockId: "form-2" }));
		const poll = () => act(() => client.refetchQueries({ queryKey: [["forms", "count"]] }));
		await pollUnread(client);
		await poll();
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
		server.messages.unshift(message("nia", "Nia", { isRead: false, blockId: "form-1" }));
		await pollUnread(client);
		await poll();
		fireEvent.click(await screen.findByRole("button", { name: "Show new messages" }));
		await waitFor(() => expect(button("Nia unread")).toHaveFocus());
		expect(button(/^Unread, ?1$/)).toBeTruthy();
		expect(button("Mark all as read")).toBeTruthy();
	});

	it("loads the list again after Mark all as read, and keeps focus on the filter", async () => {
		renderInbox("?filter=unread");
		await row("Ada");
		button("Mark all as read").focus();
		await markAllRead();
		expect(await heading("No unread messages")).toBeTruthy();
		await waitFor(() => expect(button("Unread")).toHaveFocus());
	});

	it("asks before it marks all", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		await row("Sender 1");
		const all = button("Mark all as read");
		all.focus();
		fireEvent.click(all);
		const dialog = await screen.findByRole("alertdialog", { name: "Mark all messages as read?" });
		expect(dialog).toHaveAccessibleDescription(
			"This also marks messages that aren't in the list yet. You can't undo this.",
		);
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await waitFor(() => expect(all).toHaveFocus());
		expect(server.markAllRead).not.toHaveBeenCalled();
	});

	it("says in the question when marking all fails", async () => {
		server.markAllRead.mockRejectedValue(new Error("no"));
		renderInbox();
		await row("Ada");
		const dialog = await markAllRead();
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't mark all messages as read. Try again.",
		);
		await settle();
		expect(screen.getByRole("alertdialog")).toBe(dialog);
		expect(errorToasts()).toEqual([]);
	});

	it("puts focus on the filter on Cancel when a failure took Mark all as read away", async () => {
		server.markAllRead.mockRejectedValueOnce(new Error("no"));
		renderInbox("?form=form-1");
		await row("Ada");
		const all = button("Mark all as read");
		all.focus();
		fireEvent.click(all);
		const dialog = await screen.findByRole("alertdialog", {
			name: "Mark all messages from this form as read?",
		});
		// Focus is in the question by the time a person answers it.
		await waitFor(() =>
			expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus(),
		);
		fireEvent.click(within(dialog).getByRole("button", { name: "Mark all as read" }));
		await waitFor(() => expect(dialog).toHaveTextContent("Couldn't mark all messages as read."));
		await settle();
		expect(document.querySelector("[data-mark-all]")).toBeNull();
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await waitFor(() => expect(button("All")).toHaveFocus());
	});

	/** The list of all forms, then that of one form with its question open. */
	const askInForm = async () => {
		server.messages = [
			...many(3, { isRead: false, blockId: "form-1" }),
			message("sam", "Sam", { isRead: false }),
		];
		renderInbox();
		await row("Sam");
		act(() => window.history.pushState(null, "", "/admin/inbox?form=form-1"));
		await waitFor(() => expect(queryRow("Sam")).toBeNull());
		await row("Sender 1");
		fireEvent.click(button("Mark all as read"));
		return screen.findByRole("alertdialog", { name: "Mark all messages from this form as read?" });
	};
	const goBack = async () => {
		act(() => window.history.back());
		await waitFor(() => expect(window.location.search).toBe(""));
		await row("Sam");
	};

	it("closes the question when Back chooses another form", async () => {
		await askInForm();
		await goBack();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await waitFor(() => expect(button("All")).toHaveFocus());
		expect(server.markAllRead).not.toHaveBeenCalled();
		expect(errorToasts()).toEqual([]);
	});

	it("keeps the words while it marks a form that Back left, and says when that fails", async () => {
		let fail = () => {};
		server.markAllRead.mockImplementation(
			() => new Promise((_, reject) => (fail = () => reject(new Error("no")))),
		);
		const dialog = await askInForm();
		fireEvent.click(within(dialog).getByRole("button", { name: "Mark all as read" }));
		await waitFor(() => expect(server.markAllRead).toHaveBeenCalledWith({ blockId: "form-1" }));
		await goBack();
		expect(dialog).toHaveAccessibleName(/from this form/);
		await act(async () => fail());
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(errorToasts()).toEqual(["Couldn't mark all messages as read. Try again."]);
		expect(server.markAllRead).toHaveBeenCalledOnce();
	});

	it("closes the question when only the answer was lost", async () => {
		const save = server.markAllRead.getMockImplementation() as () => void;
		server.markAllRead.mockImplementation(() => {
			save();
			throw new TypeError("Failed to fetch");
		});
		renderInbox();
		await row("Ada");
		button("Mark all as read").focus();
		await markAllRead();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(toast.success).toHaveBeenCalledExactlyOnceWith(
			"All messages marked as read",
			expect.anything(),
		);
		await waitFor(() => expect(button("All")).toHaveFocus());
		expect(errorToasts()).toEqual([]);
	});

	it("takes the number away when all are marked, before the count answers", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		await row("Sender 1");
		await waitFor(() => expect(button(/^Unread, ?3$/)).toBeTruthy());
		server.unreadCount.mockReturnValue(new Promise(() => {}));
		await markAllRead();
		await waitFor(() => expect(button("Unread")).toBeTruthy());
		// The question has a button with these words too, and it may still be closing.
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull(),
		);
	});
});

describe("an empty Inbox", () => {
	beforeEach(() => {
		server.messages = [];
	});

	it.each([
		["?filter=unread", "No unread messages"],
		["?filter=read", "No read messages"],
		["?form=form-1", "No messages from this form"],
	])("filter on %s, also while messages are off", async (search, title) => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [contactForm(), contactForm({ id: "form-2" })];
		renderInbox(search);
		await heading(title);
		expect(button("All")).toBeTruthy();
		expect(screen.queryByText("Open a message to read it.")).toBeNull();
		fireEvent.click(button("Show all messages"));
		expect(window.location.search).toBe("");
		await waitFor(async () => expect(await heading("Messages are off")).toHaveFocus());
		expect(screen.queryByRole("button", { name: "All" })).toBeNull();
	});

	it("stays when a refresh fails", async () => {
		const client = renderInbox("?filter=unread");
		await heading("No unread messages");
		server.list.mockRejectedValue(new Error("no"));
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		expect(await heading("No unread messages")).toBeTruthy();
		// The words come 150ms after the rest of the loading screen.
		expect(document.querySelector('[aria-busy="true"]')).toBeNull();
	});

	it("puts focus on All when Show all messages finds some", async () => {
		server.messages = [message("ada", "Ada")];
		renderInbox("?filter=unread");
		await heading("No unread messages");
		fireEvent.click(button("Show all messages"));
		await row("Ada");
		await waitFor(() => expect(button("All")).toHaveFocus());
	});

	it("messages off, before a missing form", async () => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [];
		renderInbox();
		await heading("Messages are off");
		expect(screen.getByText("Visitors can't write to you right now.")).toBeTruthy();
		fireEvent.click(button("Turn on messages"));
		expect(await heading("No contact form yet")).toBeTruthy();
		expect(server.update).toHaveBeenCalledWith({ key: "contact_form_enabled", value: "true" });
	});

	it("no contact form", async () => {
		server.blocks = [contactForm({ type: "link" })];
		renderInbox();
		await heading("No contact form yet");
		expect(screen.getByText("Add one to your page so people can write to you.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Add a contact form" })).toHaveAttribute(
			"href",
			"/admin/links?add=connect",
		);
	});

	it("only draft or hidden forms, before email delivery", async () => {
		server.settings.contact_delivery = "email";
		server.blocks = [contactForm({ status: "draft" }), contactForm({ isEnabled: false })];
		renderInbox();
		await heading("Your contact form is hidden");
		expect(screen.getByText("Show it on your page so people can write to you.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Go to your blocks" })).toHaveAttribute(
			"href",
			"/admin/links",
		);
	});

	it("delivery by email only", async () => {
		Object.assign(server.settings, EMAIL_ONLY);
		renderInbox();
		await heading("Messages go to your email");
		expect(screen.getByText("Change this in Settings if you want them here too.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Email settings" })).toHaveAttribute(
			"href",
			"/admin/settings/email",
		);
	});

	it("delivery by email only while email isn't set up", async () => {
		server.settings.contact_delivery = "email";
		renderInbox();
		await heading("No messages yet");
		expect(screen.getByText("Email isn't set up, so new messages show up here.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Email settings" })).toHaveAttribute(
			"href",
			"/admin/settings/email",
		);
	});

	it("delivery by email only while the blocks failed to load", async () => {
		Object.assign(server.settings, EMAIL_ONLY);
		server.listBlocks.mockRejectedValue(new Error("no"));
		renderInbox();
		await heading("Messages go to your email");
	});

	it("settings failed to load", async () => {
		server.getAll.mockRejectedValue(new Error("no"));
		renderInbox();
		await heading("No messages yet");
		expect(screen.queryByText("New messages show up here.")).toBeNull();
	});

	it("ready", async () => {
		renderInbox();
		await heading("No messages yet");
		expect(screen.getByText("New messages show up here.")).toBeTruthy();
		const link = screen.getByRole("link", { name: /^View page ?\(opens in new tab\)$/ });
		expect(link).toHaveAttribute("href", "http://localhost:3101/");
	});

	it("shows the border of View page beside an open message", async () => {
		renderInbox("?message=ada");
		await heading("No messages yet");
		const link = await screen.findByRole("link", { name: /^View page/ });
		expect(link).toHaveClass("border-input-border");
		expect(link).not.toHaveClass("border-transparent");
	});

	it.each(["listBlocks", "getAll"] as const)("does not guess when %s fails", async (request) => {
		server[request].mockRejectedValue(new Error("no"));
		renderInbox();
		await heading("No messages yet");
		expect(screen.queryByRole("link")).toBeNull();
	});
});

describe("notices", () => {
	it.each([
		[
			"live",
			[contactForm()],
			"Visitors can write to you again on January 1 at 6:00 PM.",
			"Messages are on, but your page reached its daily limit.",
		],
		[
			"hidden",
			[contactForm({ status: "draft" })],
			"The limit resets on January 1 at 6:00 PM.",
			"Your contact form is hidden. Show it on your page so people can write to you.",
		],
		[
			"none",
			[],
			"The limit resets on January 1 at 6:00 PM.",
			"Add a contact form so people can write to you.",
		],
	] as const)(
		"tells the truth at the limit with a form that is %s",
		async (_form, blocks, second, hint) => {
			server.blocks = [...blocks];
			server.quota.mockReturnValue({
				limit: 7,
				reached: true,
				resetsAt: "2026-01-02T00:00:00.000Z",
			});
			renderInbox();
			await screen.findByText(`Your page reached its limit of 7 messages a day. ${second}`);
			expect(await screen.findByText(hint)).toBeTruthy();
		},
	);

	it.each([
		["on a direct page", ""],
		["on a static page", ". Publish to update your page."],
		["when the blocks are not known", ""],
	])(
		"does not say that visitors can write when messages are turned on at the limit, %s",
		async (where, publish) => {
			if (where === "on a static page") {
				server.publication.mockReturnValue({ mode: "static", available: true });
			}
			if (where === "when the blocks are not known") {
				server.listBlocks.mockRejectedValue(new Error("no"));
			}
			server.settings.contact_form_enabled = "false";
			server.quota.mockReturnValue({
				limit: 7,
				reached: true,
				resetsAt: "2026-01-02T00:00:00.000Z",
			});
			renderInbox();
			await row("Sam");
			const accept = screen.getByRole("switch", { name: "Accept messages" });
			await waitFor(() => expect(accept).not.toHaveAttribute("aria-disabled", "true"));
			fireEvent.click(accept);
			await waitFor(() =>
				expect(toast.success).toHaveBeenCalledExactlyOnceWith(
					`Messages are on, but your page reached its daily limit${publish}`,
					expect.anything(),
				),
			);
		},
	);

	it("says when the daily limit is reached, in the owner's time zone, above an empty state too", async () => {
		server.messages = [];
		server.quota.mockReturnValue({ limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" });
		renderInbox();
		const alert = (await screen.findByText(LIMIT_TEXT)).closest('[data-slot="alert"]');
		expect(alert).not.toHaveAttribute("role");
		expect(await screen.findByRole("link", { name: "Turn on spam protection" })).toHaveAttribute(
			"href",
			"/admin/settings/integrations",
		);
		const empty = await heading("No messages yet");
		expect(
			(alert as Element).compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("says that a spam protection key is missing", async () => {
		const text = "Your contact form can't take messages, because a spam protection key is missing.";
		const noSecret = { captcha_provider: "turnstile", captcha_site_key: "0x1" };
		const both = { ...noSecret, captcha_secret_key: "••••••" };
		const saved = { ...server.settings };
		for (const [settings, form, isShown] of [
			[noSecret, contactForm(), true],
			[both, contactForm(), false],
			[{ ...noSecret, contact_form_enabled: "false" }, contactForm(), false],
			[noSecret, contactForm({ isEnabled: false }), false],
		] as const) {
			server.settings = { ...saved, ...settings };
			server.blocks = [form];
			renderInbox();
			await row("Sam");
			await waitFor(() =>
				expect(screen.getByRole("switch")).not.toHaveAttribute("aria-disabled", "true"),
			);
			if (isShown) {
				await screen.findByText(text);
				expect(screen.getByRole("link", { name: "Add the key" })).toHaveAttribute(
					"href",
					"/admin/settings/integrations",
				);
			} else expect(screen.queryByText(text)).toBeNull();
			cleanup();
		}
	});

	it("does not promise messages after the limit while a spam protection key is missing", async () => {
		server.settings.captcha_provider = "turnstile";
		server.quota.mockReturnValue({ limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" });
		renderInbox();
		expect(
			await screen.findByText(/its limit of 7 messages a day\. The limit resets/),
		).toBeTruthy();
	});

	it("leaves out the spam protection link when a check is set up", async () => {
		Object.assign(server.settings, {
			captcha_provider: "turnstile",
			captcha_site_key: "0x1",
			captcha_secret_key: "••••••",
		});
		server.quota.mockReturnValue({ limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" });
		renderInbox();
		await screen.findByText(LIMIT_TEXT);
		await row("Sam");
		expect(screen.queryByRole("link", { name: "Turn on spam protection" })).toBeNull();
	});

	it("shows nothing when the limit can't be read or is not reached", async () => {
		server.quota.mockRejectedValue(new Error("no"));
		renderInbox();
		await row("Sam");
		expect(screen.queryByText(/its limit of/)).toBeNull();
	});

	it("goes when the limit can't be read any more, and while messages are off", async () => {
		const reached = { limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" };
		server.quota.mockReturnValue(reached);
		const client = renderInbox();
		await screen.findByText(LIMIT_TEXT);
		const check = () => act(() => client.refetchQueries({ queryKey: [["forms", "quota"]] }));
		server.quota.mockRejectedValue(new Error("no"));
		await check();
		await waitFor(() => expect(screen.queryByText(LIMIT_TEXT)).toBeNull());
		server.quota.mockReset().mockReturnValue(reached);
		await check();
		await screen.findByText(LIMIT_TEXT);
		fireEvent.click(screen.getByRole("switch"));
		expect(screen.queryByText(LIMIT_TEXT)).toBeNull();
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can't write to you", expect.anything()),
		);
	});

	it("names the day in the owner's time zone, and no day until that is known", async () => {
		vi.useFakeTimers({ now: new Date("2026-01-01T18:00:00.000Z"), toFake: ["Date"] });
		try {
			server.quota.mockReturnValue({
				limit: 7,
				reached: true,
				resetsAt: "2026-01-02T00:00:00.000Z",
			});
			for (const [zone, when] of [
				["America/Chicago", " Visitors can write to you again today at 6:00 PM."],
				["Europe/Berlin", " Visitors can write to you again tomorrow at 1:00 AM."],
				[undefined, ""],
			] as const) {
				server.timeZone = zone;
				renderInbox();
				await screen.findByText(`Your page reached its limit of 7 messages a day.${when}`);
				cleanup();
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it.each<[string, Record<string, string>, boolean]>([
		["there is none", { branding_pp_url: "" }, true],
		["a link is saved", {}, false],
		["the text is in use", { branding_pp_mode: "text", branding_pp_text: "We keep it." }, false],
		["only the link not in use is saved", { branding_pp_mode: "text" }, true],
		["messages are off", { branding_pp_url: "", contact_form_enabled: "false" }, false],
	])("about a missing privacy policy when %s", async (_case, settings, isShown) => {
		Object.assign(server.settings, settings);
		renderInbox();
		await row("Sam");
		await waitFor(() =>
			expect(screen.getByRole("switch")).not.toHaveAttribute("aria-disabled", "true"),
		);
		expect(screen.queryByText(POLICY_TEXT) !== null).toBe(isShown);
		if (isShown) {
			expect(screen.getByRole("link", { name: "Add a privacy policy" })).toHaveAttribute(
				"href",
				"/admin/design/branding",
			);
		}
	});

	it("says nothing about privacy while settings load, or with no form on the page", async () => {
		server.settings.branding_pp_url = "";
		server.getAll.mockReturnValue(new Promise(() => {}));
		renderInbox();
		await row("Sam");
		expect(screen.queryByText(POLICY_TEXT)).toBeNull();
		cleanup();
		server.getAll.mockImplementation(() => server.settings);
		server.blocks = [];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
		expect(screen.queryByText(POLICY_TEXT)).toBeNull();
	});
});

describe("where focus goes", () => {
	const showTabAgain = async () => {
		focusManager.setFocused(false);
		act(() => focusManager.setFocused(true));
		await settle();
	};
	it.each([1, 2] as const)(
		"goes to what stands there when the open message is gone (%i)",
		async (panes) => {
			setPanes(panes);
			renderInbox("?message=ada");
			await heading("Ada Lovelace");
			screen.getByRole("link", { name: "Reply" }).focus();
			server.messages = server.messages.filter((m) => m.id !== "ada");
			await showTabAgain();
			expect(document.activeElement).toBe(await heading("This message isn't here anymore"));
		},
	);

	it("stays where it is when that is not in the message", async () => {
		renderInbox("?message=ada");
		await heading("Ada Lovelace");
		const unread = button("Unread");
		unread.focus();
		server.messages = server.messages.filter((m) => m.id !== "ada");
		await showTabAgain();
		await heading("This message isn't here anymore");
		expect(document.activeElement).toBe(unread);
	});

	it("goes to the message when Try again loads it", async () => {
		server.get.mockRejectedValueOnce(new Error("no"));
		server.messages = many(60);
		renderInbox("?message=m60");
		const again = await screen.findByRole("button", { name: "Try again" });
		again.focus();
		fireEvent.click(again);
		await waitFor(async () => expect(document.activeElement).toBe(await heading("Sender 60")));
	});

	it("does not take a person back who went on while the list loads", async () => {
		renderInbox("?filter=unread");
		await screen.findByText("No unread messages");
		let answer = () => {};
		const list = server.list.getMockImplementation() as (input: unknown) => unknown;
		server.list.mockImplementation(
			(input) =>
				new Promise((done) => {
					answer = () => done(list(input));
				}),
		);
		fireEvent.click(button("Show all messages"));
		await settle();
		const accept = screen.getByRole("switch");
		act(() => accept.focus());
		answer();
		await row("Ada Lovelace");
		await settle();
		expect(document.activeElement).toBe(accept);
	});

	it("leads from the checkbox that was pressed last to the actions", async () => {
		renderInbox();
		await startSelecting("Sam");
		const lead = button("Go to the actions");
		expect(lead.closest("li")).toHaveTextContent("Sam");
		fireEvent.click(lead);
		expect(button("Mark as read")).toHaveFocus();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select message from Ada Lovelace" }));
		expect(button("Go to the actions").closest("li")).toHaveTextContent("Ada");
	});
});

it("loads the rest by itself when every loaded message is deleted after an older page failed", async () => {
	server.messages = many(55);
	renderInbox();
	await row("Sender 1");
	const list = server.list.getMockImplementation() as (input: { before?: unknown }) => unknown;
	server.list.mockImplementation((input) => {
		if (input.before) throw new Error("no");
		return list(input);
	});
	fireEvent.click(quickButton("Load older messages"));
	await screen.findByText("Couldn't load older messages.");
	await startSelecting();
	fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
	fireEvent.click(quickButton("Delete"));
	await confirmDelete("Delete 50 messages?", "Delete messages");
	await screen.findByText("Sender 51");
	expect(screen.queryByText("Couldn't load your messages")).toBeNull();
});

it.each(["message", "selection"] as const)(
	"keeps a message unread that a delete opened and that was marked as unread by hand (%s)",
	async (from) => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		fireEvent.click(await row("Sender 1"));
		await heading("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await heading("Sender 2");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		if (from === "selection") {
			await startSelecting();
			const actions = document.querySelector<HTMLElement>("[data-select-actions]") as HTMLElement;
			for (const name of ["Mark as read", "Mark as unread"]) {
				fireEvent.click(screen.getByRole("checkbox", { name: "Select message from Sender 2" }));
				fireEvent.click(within(actions).getByRole("button", { name }));
				await settle();
			}
			fireEvent.click(button("Done"));
		} else {
			fireEvent.click(button("Mark as read"));
			fireEvent.click(await screen.findByRole("button", { name: "Mark as unread" }));
		}
		await settle();
		const calls = server.setRead.mock.calls.length;
		expect(server.setRead.mock.lastCall?.[0]).toEqual({ ids: ["m2"], isRead: false });
		fireEvent.click(await screen.findByRole("button", { name: "Sender 2 unread" }));
		await settle();
		expect(server.setRead).toHaveBeenCalledTimes(calls);
	},
);

it("says once that new messages arrived, also when loading them fails", async () => {
	const client = renderInbox();
	await row("Sam");
	server.messages = [
		message("new", "New", { isRead: false, createdAt: "2026-01-02T00:00:00.000Z" }),
		...server.messages,
	];
	await pollUnread(client);
	const status = await waitFor(() => {
		const found = screen.getAllByRole("status").find((s) => s.textContent?.includes("arrived"));
		if (!found) throw new Error("not said yet");
		return found;
	});
	const heard: (string | null)[] = [];
	const watch = new MutationObserver(() => heard.push(status.textContent));
	watch.observe(status, { childList: true, characterData: true, subtree: true });
	// It takes time to fail, so the page is also drawn while the list loads.
	server.list.mockImplementation(async () => {
		await new Promise((done) => setTimeout(done, 50));
		throw new Error("no");
	});
	focusManager.setFocused(false);
	act(() => focusManager.setFocused(true));
	await settle(300);
	watch.disconnect();
	expect(heard).toEqual([]);
	expect(status.textContent).toBe("New messages arrived.");
});

// Each of these is one order in which requests and answers can cross. `held` keeps an
// answer back until the test lets it go.
describe("answers that cross", () => {
	const held = () => {
		let open = () => {};
		const gate = new Promise<void>((done) => (open = done));
		return {
			gate,
			go: () =>
				act(async () => {
					open();
					await gate;
				}),
		};
	};
	type Request = "list" | "get" | "setRead" | "markAllRead" | "delete" | "deleteMultiple";
	/** The next call works out its answer at once ("late answer") or only when it is let go. */
	const hold = (name: Request, when: "late answer" | "late request" = "late request") => {
		const { gate, go } = held();
		const run = server[name].getMockImplementation() as (input: unknown) => unknown;
		server[name].mockImplementationOnce(async (input: unknown) => {
			const early = when === "late answer" ? run(input) : undefined;
			await gate;
			return when === "late answer" ? early : run(input);
		});
		return go;
	};
	const savedAs = (id: string) => server.messages.find((m) => m.id === id)?.isRead;
	const reload = (client: QueryClient) =>
		act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
	/** What the shell and the Inbox ask for every 30 seconds. */
	const poll = async (client: QueryClient) => {
		await pollUnread(client);
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"], "newest"] }));
		await settle();
	};
	const listCalls = () => server.list.mock.calls.filter(([input]) => input.limit === 51).length;
	const selectedText = () => screen.getByText(/selected$/).textContent;
	/** Asks to delete, waits until the question can be closed, and closes it. */
	const closeSlowDelete = () =>
		closeSlow(button("Delete"), "Delete this message?", "Delete message");
	/** The same for Mark all as read, whose answer waits. */
	const holdMarkAll = async () => {
		const { gate, go } = held();
		const run = server.markAllRead.getMockImplementation() as () => void;
		server.markAllRead.mockImplementationOnce(() => gate.then(run));
		await closeSlow(
			quickButton("Mark all as read"),
			/^Mark all messages .*as read\?$/,
			"Mark all as read",
		);
		return go;
	};

	it("sends Mark as unread after the read it follows", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const go = hold("setRead");
		renderInbox();
		fireEvent.click(await row("Ada"));
		await heading("Ada");
		fireEvent.click(button("Mark as unread"));
		await settle();
		expect(server.setRead).toHaveBeenCalledOnce();
		expect(button("Ada unread")).toBeTruthy();
		await go();
		await waitFor(() => expect(server.setRead).toHaveBeenCalledTimes(2));
		await settle();
		expect(button("Ada unread")).toBeTruthy();
		expect(savedAs("ada")).toBe(false);
	});

	it("shows what the server holds when a read and the unread after it both fail", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const { gate, go } = held();
		server.setRead.mockImplementation(async () => {
			await gate;
			throw new Error("no");
		});
		renderInbox();
		fireEvent.click(await row("Ada"));
		await heading("Ada");
		fireEvent.click(button("Mark as unread"));
		await go();
		await settle();
		expect(server.setRead).toHaveBeenCalledTimes(2);
		expect(button("Ada unread")).toBeTruthy();
	});

	it("marks nothing back to unread when all were marked as read meanwhile", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox();
		await row("Ada");
		const go = await holdMarkAll();
		fireEvent.click(button("Ada unread"));
		await heading("Ada");
		await go();
		await settle();
		expect(savedAs("ada")).toBe(true);
		expect(button("Ada")).toBeTruthy();
	});

	it("keeps the count of a mark as unread that waits behind Mark all as read", async () => {
		server.messages = [message("ada", "Ada"), ...many(3, { isRead: false })];
		renderInbox("?message=ada");
		await heading("Ada");
		await waitFor(() => expect(button(/^Unread, ?3$/)).toBeTruthy());
		const go = await holdMarkAll();
		fireEvent.click(button("Mark as unread"));
		// Without this the next count would put a wrong 0 right.
		server.unreadCount.mockReturnValue(new Promise(() => {}));
		await go();
		await waitFor(() => expect(savedAs("ada")).toBe(false));
		await settle();
		expect(button(/^Unread, ?4$/)).toBeTruthy();
	});

	it.each(["Mark all as read", "a delete"])(
		"loads the filter that is open when %s from before answers",
		async (write) => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox();
			await row("Sender 1");
			let go = hold(write === "a delete" ? "delete" : "markAllRead");
			if (write === "a delete") {
				await startSelecting("Sender 1");
				fireEvent.click(button("Delete"));
				await confirmDelete("Delete this message?");
			} else await markAllRead();
			await settle();
			cleanup();
			showInbox(client);
			await row("Sender 1");
			const answerWrite = go;
			go = hold("list");
			fireEvent.click(quickButton("Unread"));
			await settle();
			await answerWrite();
			await settle();
			await go();
			await settle();
			if (write === "a delete") expect(rowNames()).toEqual(["Sender 2", "Sender 3"]);
			else expect(screen.getByText("No unread messages")).toBeTruthy();
		},
	);

	it("offers no new messages for a poll during a slow mark", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const go = hold("setRead");
		const client = renderInbox();
		fireEvent.click(await row("Ada"));
		await heading("Ada");
		await poll(client);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
		await go();
	});

	it("offers no new messages for a list asked for before a mark here", async () => {
		const client = renderInbox("?message=sam");
		await heading("Sam");
		const go = hold("list", "late answer");
		void client.refetchQueries({ queryKey: [["forms", "list"], { inbox: {} }] });
		await settle();
		fireEvent.click(button("Mark as unread"));
		await go();
		await poll(client);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
		expect(button("Sam unread")).toBeTruthy();
	});

	it("leaves the next question, its message and the address alone after a late delete", async () => {
		server.messages = [
			message("ada", "Ada"),
			message("zoe", "Zoe", { isRead: false }),
			message("sam", "Sam"),
		];
		const go = hold("delete");
		renderInbox("?message=ada");
		await heading("Ada");
		await closeSlowDelete();
		fireEvent.click(button("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const next = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		await go();
		await waitFor(() => expect(queryRow("Ada")).toBeNull());
		await settle();
		expect(next).toHaveTextContent("Sam");
		expect(window.location.search).toBe("?message=sam");
		expect(savedAs("zoe")).toBe(false);
	});

	it("does not hold or close the next question about a selection", async () => {
		server.messages = many(4);
		const go = hold("delete");
		renderInbox();
		await startSelecting("Sender 1");
		// Both questions have the same words, so only the messages tell them apart.
		await closeSlowDelete();
		fireEvent.click(button("Done"));
		await startSelecting("Sender 2");
		fireEvent.click(button("Delete"));
		const next = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		expect(within(next).getByRole("button", { name: "Delete message" })).not.toHaveAttribute(
			"aria-busy",
			"true",
		);
		await go();
		await waitFor(() => expect(rowNames()).not.toContain("Sender 1"));
		await settle(400);
		expect(screen.getByRole("alertdialog", { name: "Delete this message?" })).toBeTruthy();
	});

	/** Every text the page showed from now on, also for a moment. */
	const watchWords = () => {
		const seen: string[] = [];
		const observer = new MutationObserver(() => seen.push(document.body.textContent ?? ""));
		observer.observe(document.body, { subtree: true, childList: true, characterData: true });
		return () => {
			observer.disconnect();
			return seen.join("\n");
		};
	};

	it.each([
		["the checkbox for all, with others left", 3],
		["the empty heading, with none left", 1],
	])(
		"closes the question when its message was deleted somewhere else: focus on %s",
		async (_, count) => {
			withFade();
			server.messages = many(count, { isRead: false });
			const client = renderInbox();
			await row("Sender 1");
			await poll(client);
			await startSelecting("Sender 1");
			fireEvent.click(button("Delete"));
			await screen.findByRole("alertdialog", { name: "Delete this message?" });
			const words = watchWords();
			server.messages.shift();
			await pollUnread(client);
			await waitFor(() => expect(rowNames()).not.toContain("Sender 1"));
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			await settle(300);
			await waitFor(() =>
				expect(
					count > 1
						? screen.getByRole("checkbox", { name: "Select all shown" })
						: screen.getByText("No messages yet"),
				).toHaveFocus(),
			);
			expect(words()).not.toContain("Delete 0 messages?");
			expect(server.delete).not.toHaveBeenCalled();
			expect(toast.success).not.toHaveBeenCalled();
		},
	);

	it("keeps the question while its delete runs and the list no longer has the message", async () => {
		server.messages = many(3, { isRead: false });
		const go = hold("delete");
		const client = renderInbox();
		await row("Sender 1");
		await poll(client);
		await startSelecting("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		server.messages.shift();
		// As when the tab gets focus again.
		await reload(client);
		await waitFor(() => expect(rowNames()).toEqual(["Sender 2", "Sender 3"]));
		await settle(300);
		expect(screen.getByRole("alertdialog", { name: "Delete this message?" })).toBeTruthy();
		await go();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(toast.success).toHaveBeenCalledExactlyOnceWith("Message deleted", expect.anything());
	});

	it("says that all are marked before the list has loaded again", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		await row("Sender 1");
		const go = hold("list");
		await markAllRead();
		await waitFor(() => expect(listCalls()).toBe(2));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(toast.success).toHaveBeenCalledWith("All messages marked as read", expect.anything());
		await go();
	});

	it("asks for no older messages while Mark all as read loads the list again", async () => {
		server.messages = many(60, { isRead: false });
		renderInbox();
		await row("Sender 50");
		const go = hold("list");
		await markAllRead();
		await waitFor(() => expect(listCalls()).toBe(2));
		await settle();
		const more = quickButton("Load older messages");
		fireEvent.click(more);
		await waitFor(() => expect(more).toHaveAttribute("aria-busy", "true"));
		await settle();
		expect(server.list.mock.calls.filter(([input]) => input.before)).toHaveLength(0);
		await go();
		await row("Sender 60");
	});

	describe("offers no new messages", () => {
		const expectNoNew = () => {
			expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
			expect(screen.queryByText("New messages arrived.")).toBeNull();
		};

		it("after Mark all as read under the Unread filter", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await poll(client);
			await markAllRead();
			await heading("No unread messages");
			await settle();
			expectNoNew();
		});

		it("when all were read somewhere else", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await poll(client);
			for (const m of server.messages) m.isRead = true;
			await pollUnread(client);
			await heading("No unread messages");
			await settle();
			expectNoNew();
		});

		it("for one that was marked as unread somewhere else, but for a newer one", async () => {
			server.messages = many(5).map((m, i) => ({ ...m, isRead: i < 2 }));
			const client = renderInbox("?filter=unread");
			await row("Sender 3");
			await poll(client);
			(server.messages[1] as Message).isRead = false;
			await poll(client);
			await row("Sender 2");
			expectNoNew();
			server.messages.unshift(
				message("new", "Nia", { isRead: false, createdAt: "2026-02-01T00:00:00.000Z" }),
			);
			await poll(client);
			expect(await screen.findByRole("button", { name: "Show new messages" })).toBeTruthy();
		});

		it("when a refresh drops a message that was read here", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await poll(client);
			fireEvent.click(await row("Sender 1"));
			await waitFor(() => expect(savedAs("m1")).toBe(true));
			await settle();
			await act(() =>
				client.refetchQueries({ queryKey: [["forms", "list"], { inbox: { isRead: false } }] }),
			);
			await settle();
			expect(rowNames()).toEqual(["Sender 2", "Sender 3"]);
			expectNoNew();
		});

		it("for a linked message marked as unread over an empty Unread list", async () => {
			server.messages = [message("ada", "Ada")];
			const client = renderInbox("?filter=unread&message=ada");
			await heading("Ada");
			fireEvent.click(button("Mark as unread"));
			await waitFor(() => expect(savedAs("ada")).toBe(false));
			await settle();
			await poll(client);
			expectNoNew();
		});

		it("for an answer from before the list was loaded that arrives after it", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await settle();
			const go = hold("list", "late answer");
			void client.refetchQueries({ queryKey: [["forms", "list"], "newest"] });
			await settle();
			for (const m of server.messages) m.isRead = true;
			await act(() =>
				client.refetchQueries({ queryKey: [["forms", "list"], { inbox: { isRead: false } }] }),
			);
			await heading("No unread messages");
			await go();
			await settle();
			expectNoNew();
		});

		it("once the button was pressed for one that was deleted somewhere else", async () => {
			const client = renderInbox();
			await row("Sam");
			server.messages.unshift(
				message("new", "Nia", { isRead: false, createdAt: "2026-02-01T00:00:00.000Z" }),
			);
			await poll(client);
			const show = await screen.findByRole("button", { name: "Show new messages" });
			server.messages.shift();
			fireEvent.click(show);
			await settle();
			expectNoNew();
		});
	});

	it("keeps a deleted message away when an answer about it arrives late", async () => {
		server.messages = many(60);
		const client = renderInbox("?message=m60");
		await heading("Sender 60");
		const answer = hold("get", "late answer");
		const remove = hold("delete");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		void client.refetchQueries({ queryKey: [["forms", "get"]] });
		await settle();
		await remove();
		await settle();
		await answer();
		await settle();
		// Opened again: the late answer is all there is, and it still had the message.
		server.get.mockReturnValue(new Promise(() => {}));
		act(() => window.history.pushState(null, "", "?message=m60"));
		expect(await heading("This message isn't here anymore")).toBeTruthy();
	});

	it("keeps Mark as unread over an older answer about the message", async () => {
		server.messages = many(60);
		const client = renderInbox("?message=m60");
		await heading("Sender 60");
		const answer = hold("get", "late answer");
		const mark = hold("setRead");
		fireEvent.click(button("Mark as unread"));
		await settle();
		void client.refetchQueries({ queryKey: [["forms", "get"]] });
		await settle();
		await mark();
		await answer();
		await settle();
		expect(button("Mark as read")).toBeTruthy();
		expect(savedAs("m60")).toBe(false);
	});

	it("does not select a message again that left the list and came back", async () => {
		server.messages = many(60);
		const client = renderInbox();
		await row("Sender 50");
		await startSelecting("Sender 50");
		server.messages.unshift(message("new", "New", { createdAt: "2026-02-01T00:00:00.000Z" }));
		await reload(client);
		await waitFor(() => expect(selectedText()).toBe("0 of 50 selected"));
		fireEvent.click(quickButton("Load older messages"));
		await waitFor(() => expect(rowCount()).toBe(61));
		expect(selectedText()).toBe("0 of 61 selected");
	});

	it("leaves a selection made after Done alone when a mark from before it arrives", async () => {
		const go = hold("setRead");
		renderInbox();
		await startSelecting("Sam");
		fireEvent.click(button("Mark as unread"));
		await settle();
		fireEvent.click(button("Done"));
		await startSelecting("Sam");
		await go();
		await settle();
		expect(selectedText()).toBe("1 of 2 selected");
	});

	it("counts down only for a message the total had counted", async () => {
		server.messages = [
			...many(80, { isRead: false }),
			message("old", "Old", { createdAt: "2025-01-01T00:00:00.000Z" }),
		];
		renderInbox("?filter=unread&message=old");
		await heading("Old");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(server.delete).toHaveBeenCalledOnce());
		await settle();
		expect(screen.getByText("Showing 50 of 80")).toBeTruthy();
	});

	it("gives no total when a refresh and a delete crossed", async () => {
		server.messages = many(60);
		const client = renderInbox("?message=m1");
		await heading("Sender 1");
		const go = hold("delete", "late answer");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await settle();
		await reload(client);
		await go();
		await settle();
		expect(screen.getByText("Showing the newest 50")).toBeTruthy();
	});

	it("shows the rows as read when the refresh after Mark all as read fails", async () => {
		server.blocks = [contactForm(), contactForm({ id: "form-2" })];
		server.messages = [
			message("ada", "Ada", { isRead: false, blockId: "form-1" }),
			message("sam", "Sam", { isRead: false, blockId: "form-2" }),
		];
		renderInbox("?form=form-1&message=sam");
		await row("Ada");
		await heading("Sam");
		await waitFor(() => expect(savedAs("sam")).toBe(true));
		fireEvent.click(button("Mark as unread"));
		await waitFor(() => expect(savedAs("sam")).toBe(false));
		server.list.mockRejectedValue(new Error("no"));
		await screen.findByRole("button", { name: "Mark all as read" });
		await markAllRead();
		await waitFor(() => expect(button("Ada")).toBeTruthy());
		await settle();
		// The open message is of the other form.
		expect(button("Mark as read")).toBeTruthy();
	});

	/** Two pages of messages, the second one loaded with the button. */
	const twoPages = async (extra: Partial<Message> = {}) => {
		server.messages = many(60, extra);
		const client = renderInbox();
		await row("Sender 50");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 60");
		return client;
	};
	/** Holds the next request for an older page. Its answer is worked out at once. */
	const holdOlder = () => {
		const { gate, go } = held();
		const run = server.list.getMockImplementation() as (input: ListInput) => Message[];
		let isHeld = false;
		server.list.mockImplementation((input: ListInput) => {
			if (isHeld || !input.before) return run(input);
			isHeld = true;
			const early = run(input);
			return gate.then(() => early);
		});
		return go;
	};
	/** The list of pages alone, not the question for the newest message. */
	const reloadPages = async (client: QueryClient) => {
		void client.refetchQueries({ queryKey: [["forms", "list"], { inbox: {} }] });
		await settle();
	};

	it("keeps a deleted message away while a refresh waits for its second page", async () => {
		const client = await twoPages();
		const go = holdOlder();
		await reloadPages(client);
		await startSelecting("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(savedAs("m1")).toBeUndefined());
		await go();
		await settle();
		expect(rowNames().slice(0, 2)).toEqual(["Sender 2", "Sender 3"]);
		expect(rowCount()).toBe(59);
		expect(screen.getByText("Showing all 59 messages")).toBeTruthy();
	});

	it("keeps a mark while a refresh waits for its second page, in the row and the message", async () => {
		const client = await twoPages({ isRead: false });
		const go = holdOlder();
		await reloadPages(client);
		fireEvent.click(await row("Sender 1"));
		await heading("Sender 1");
		await waitFor(() => expect(savedAs("m1")).toBe(true));
		await go();
		await settle();
		expect(queryRow("Sender 1")).toHaveAccessibleName("Sender 1");
		expect(button("Mark as unread")).toBeTruthy();
	});

	it("marks all as read after every group of a mark that was asked for earlier", async () => {
		server.messages = many(121).map((m, i) => ({ ...m, isRead: i < 120 }));
		renderInbox();
		await row("Sender 50");
		for (const name of ["Sender 100", "Sender 121"]) {
			fireEvent.click(quickButton("Load older messages"));
			await row(name);
		}
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		fireEvent.click(screen.getByRole("checkbox", { name: "Select message from Sender 121" }));
		const go = hold("setRead");
		fireEvent.click(quickButton("Mark as unread"));
		await settle();
		fireEvent.click(quickButton("Done"));
		await markAllRead();
		await settle();
		expect(server.markAllRead).not.toHaveBeenCalled();
		await go();
		await waitFor(() => expect(server.markAllRead).toHaveBeenCalledOnce());
		await settle();
		expect(server.setRead.mock.calls.map(([input]) => input.ids.length)).toEqual([100, 20]);
		expect(server.setRead.mock.invocationCallOrder[1]).toBeLessThan(
			server.markAllRead.mock.invocationCallOrder[0] as number,
		);
		expect(matching({ isRead: false })).toEqual([]);
		expect(document.querySelectorAll('li [id$="-unread"]')).toHaveLength(0);
	});

	it.each(["a poll", "the tab that is shown again"])(
		"loads the list again after an older page that %s crossed",
		async (what) => {
			server.messages = many(120, { isRead: false });
			const client = renderInbox();
			await row("Sender 50");
			await poll(client);
			const go = holdOlder();
			fireEvent.click(quickButton("Load older messages"));
			await settle();
			(server.messages[0] as Message).isRead = true;
			if (what === "a poll") await poll(client);
			else {
				act(() => focusManager.setFocused(true));
				await settle();
			}
			await go();
			await settle();
			expect(rowCount()).toBe(100);
			expect(queryRow("Sender 1")).toHaveAccessibleName("Sender 1");
		},
	);

	it("loads Unread again when Mark all as read crossed its first load", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 50");
		const goMark = await holdMarkAll();
		const go = hold("list", "late answer");
		fireEvent.click(quickButton("Unread"));
		await settle();
		// The list was read before the mark was saved, and arrives after it.
		await goMark();
		await settle();
		await go();
		await heading("No unread messages");
		await settle();
		expect(rowCount()).toBe(0);
	});

	it("loads the list again when the tab is shown again during its first load", async () => {
		server.messages = many(3);
		const go = hold("list", "late answer");
		renderInbox();
		await settle();
		server.messages.shift();
		act(() => focusManager.setFocused(true));
		await settle();
		await go();
		await row("Sender 2");
		await settle();
		expect(rowNames()).toEqual(["Sender 2", "Sender 3"]);
		expect(listCalls()).toBe(2);
	});

	it("asks for a linked message again when the tab is shown again during its first load", async () => {
		server.messages = many(60);
		const go = hold("get", "late answer");
		renderInbox("?message=m60");
		await waitFor(() => expect(server.get).toHaveBeenCalledOnce());
		server.messages.pop();
		act(() => focusManager.setFocused(true));
		await settle();
		await go();
		await settle();
		expect(server.get).toHaveBeenCalledTimes(2);
		expect(screen.queryByRole("heading", { level: 2, name: "Sender 60" })).toBeNull();
	});

	it.each(["in the list", "from a link"])(
		"keeps what the server has when a mark fails and an older answer arrives: %s",
		async (where) => {
			server.messages = many(60, { isRead: false });
			const isListed = where === "in the list";
			const [id, name] = isListed ? ["m1", "Sender 1"] : ["m60", "Sender 60"];
			const client = renderInbox();
			await row("Sender 1");
			if (!isListed) act(() => window.history.pushState(null, "", `?message=${id}`));
			else fireEvent.click(await row(name));
			await heading(name);
			await waitFor(() => expect(savedAs(id)).toBe(true));
			await settle();
			// An answer from before the message was read.
			(server.messages.find((m) => m.id === id) as Message).isRead = false;
			const go = hold(isListed ? "list" : "get", "late answer");
			if (isListed) await reloadPages(client);
			else {
				void client.refetchQueries({ queryKey: [["forms", "get"]] });
				await settle();
			}
			(server.messages.find((m) => m.id === id) as Message).isRead = true;
			server.setRead.mockRejectedValueOnce(new Error("no"));
			fireEvent.click(button("Mark as unread"));
			await waitFor(() => expect(errorToasts()).toHaveLength(1));
			await go();
			await settle();
			expect(button("Mark as unread")).toBeTruthy();
			if (isListed) expect(queryRow(name)).toHaveAccessibleName(name);
		},
	);

	it("shows what was marked as unread, or deleted while read, somewhere else", async () => {
		server.messages = many(4);
		const client = renderInbox();
		await row("Sender 1");
		await poll(client);
		(server.messages[1] as Message).isRead = false;
		await poll(client);
		await waitFor(() => expect(queryRow("Sender 2")).toHaveAccessibleName("Sender 2 unread"));
		expect(listCalls()).toBe(2);
		server.messages.splice(2, 1);
		await poll(client);
		await waitFor(() => expect(rowNames()).toEqual(["Sender 1", "Sender 2", "Sender 4"]));
		expect(listCalls()).toBe(3);
		// Nothing changed since: nothing is loaded again.
		await poll(client);
		expect(listCalls()).toBe(3);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
	});

	it("moves focus from Mark all as read to the filter that is pressed by then", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		await row("Sender 1");
		const go = await holdMarkAll();
		fireEvent.click(button(/^Unread/));
		await settle();
		quickButton("Mark all as read").focus();
		await go();
		await heading("No unread messages");
		await waitFor(() => expect(button("Unread")).toHaveFocus());
		expect(button("Unread")).toHaveAttribute("aria-pressed", "true");
	});

	it.each([1, 2] as const)(
		"closes the question about an open message that is gone (%s panes)",
		async (panes) => {
			withFade();
			setPanes(panes);
			server.messages = many(3);
			const client = renderInbox();
			fireEvent.click(await row("Sender 1"));
			await heading("Sender 1");
			fireEvent.click(button("Delete"));
			await screen.findByRole("alertdialog", { name: "Delete this message?" });
			server.messages.shift();
			await act(() => client.invalidateQueries());
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			await settle(300);
			expect(document.activeElement?.textContent).toBe("This message isn't here anymore");
			expect(server.delete).not.toHaveBeenCalled();
			expect(toast.success).not.toHaveBeenCalled();
		},
	);

	it("keeps the question about one message while its own delete runs", async () => {
		server.messages = many(3);
		// Saved at once, answered late.
		const go = hold("delete", "late answer");
		const client = renderInbox();
		fireEvent.click(await row("Sender 1"));
		await heading("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await act(() => client.invalidateQueries());
		await settle(200);
		expect(screen.getByRole("alertdialog", { name: "Delete this message?" })).toBeTruthy();
		await go();
		await heading("Sender 2");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledExactlyOnceWith("Message deleted", expect.anything()),
		);
	});

	it.each([
		[
			["Sender 1"],
			"The message you selected isn't in the list anymore, so there's nothing to delete.",
		],
		[
			["Sender 1", "Sender 2"],
			"The messages you selected aren't in the list anymore, so there's nothing to delete.",
		],
	])("says why a question about a selection closes: %s", async (names, text) => {
		withFade();
		server.messages = many(4);
		const client = renderInbox();
		await startSelecting(...names);
		fireEvent.click(button("Delete"));
		await screen.findByRole("alertdialog");
		server.messages = server.messages.filter((m) => !names.includes(m.name));
		await reload(client);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle(300);
		expect(toast.info).toHaveBeenCalledExactlyOnceWith(text, expect.anything());
		expect(screen.getByRole("checkbox", { name: "Select all shown" })).toHaveFocus();
		expect(server.delete).not.toHaveBeenCalled();
	});

	it("says it in the question when only some of the selection left", async () => {
		server.messages = many(4);
		const client = renderInbox();
		await startSelecting("Sender 1", "Sender 2", "Sender 3");
		fireEvent.click(button("Delete"));
		await screen.findByRole("alertdialog", { name: "Delete 3 messages?" });
		expect(screen.queryByText(/you selected/)).toBeNull();
		server.messages.shift();
		await reload(client);
		expect(
			await screen.findByRole("alertdialog", { name: "Delete 2 messages?" }),
		).toHaveAccessibleDescription(
			"You can't get them back. 1 message you selected isn't in the list anymore.",
		);
		server.messages.shift();
		await reload(client);
		expect(
			await screen.findByRole("alertdialog", { name: "Delete this message?" }),
		).toHaveAccessibleDescription(
			"It's from \u2068Sender 3\u2069. You can't get it back. 2 messages you selected aren't in the list anymore.",
		);
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(toast.info).not.toHaveBeenCalled();
	});

	it("does not say it about messages deleted from here before a group failed", async () => {
		server.messages = many(120);
		renderInbox();
		await row("Sender 50");
		for (const name of ["Sender 100", "Sender 120"]) {
			fireEvent.click(quickButton("Load older messages"));
			await row(name);
		}
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		fireEvent.click(quickButton("Delete"));
		const remove = server.deleteMultiple.getMockImplementation() as (input: unknown) => void;
		server.deleteMultiple.mockImplementationOnce(remove).mockRejectedValueOnce(new Error("no"));
		await confirmDelete("Delete 120 messages?", "Delete messages");
		const dialog = await screen.findByRole("alertdialog", { name: "Delete 20 messages?" });
		await within(dialog).findByText(/The ones left are still in the list/);
		expect(dialog).toHaveAccessibleDescription("You can't get them back.");
	});

	it("focuses the next row after a delete in select mode, also once the dialog has faded", async () => {
		withFade();
		server.messages = many(3);
		renderInbox();
		await startSelecting("Sender 1");
		button("Delete").focus();
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle(400);
		expect(screen.getByRole("checkbox", { name: "Select message from Sender 2" })).toHaveFocus();
	});

	it("gives focus back to Delete on Cancel", async () => {
		withFade();
		renderInbox();
		await startSelecting("Sam");
		const opener = button("Delete");
		opener.focus();
		fireEvent.click(opener);
		const dialog = await screen.findByRole("alertdialog");
		const cancel = within(dialog).getByRole("button", { name: "Cancel" });
		await waitFor(() => expect(cancel).toHaveFocus());
		fireEvent.click(cancel);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle(300);
		expect(opener).toHaveFocus();
	});

	it("loads the list again for what was read somewhere else, and never for a mark here", async () => {
		server.messages = many(3, { isRead: false });
		const client = renderInbox();
		await row("Sender 1");
		await poll(client);
		await startSelecting("Sender 3");
		fireEvent.click(button("Mark as read"));
		await waitFor(() => expect(savedAs("m3")).toBe(true));
		await settle();
		await poll(client);
		expect(listCalls()).toBe(1);
		fireEvent.click(button("Done"));

		for (const m of server.messages) m.isRead = true;
		await poll(client);
		await waitFor(() => expect(button("Sender 1")).toBeTruthy());
		expect(listCalls()).toBe(2);
	});
});

it("keeps Try again on screen while the list loads again", async () => {
	server.list.mockRejectedValueOnce(new Error("no"));
	renderInbox();
	expect(await screen.findByText("Couldn't load your messages")).toBeTruthy();
	expect(screen.queryByText("Open a message to read it.")).toBeNull();
	let answer = (_rows: Message[]) => {};
	server.list.mockImplementationOnce(() => new Promise<Message[]>((done) => (answer = done)));
	const retry = button("Try again");
	retry.focus();
	fireEvent.click(retry);
	await waitFor(() => expect(retry).toHaveAttribute("aria-busy", "true"));
	expect(retry).toHaveFocus();
	await act(async () => answer(server.messages));
	expect(await row("Sam")).toBeTruthy();
});
