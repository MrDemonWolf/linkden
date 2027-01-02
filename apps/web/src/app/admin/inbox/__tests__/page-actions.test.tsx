import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
	button,
	confirmDelete,
	errorToasts,
	heading,
	many,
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
	startSelecting,
	toast,
} from "./inbox-harness";

// The other half of page.test.tsx: one file for both holds up the whole run.

/** What a screen reader was told last about what only shows on the screen. */
const said = () => document.querySelector('[role="status"] > span') as HTMLElement;

describe("opening a message", () => {
	it("shows a message from its start, wherever the last one was left", async () => {
		renderInbox();
		fireEvent.click(await row("Ada Lovelace"));
		await heading("Ada Lovelace");
		const card = document.querySelector('[data-pane] [data-slot="card"]') as HTMLElement;
		const scrollTo = vi.fn();
		card.scrollTo = scrollTo as never;
		fireEvent.click(button("Mark as unread"));
		await settle();
		expect(scrollTo).not.toHaveBeenCalled();
		fireEvent.click(await row("Sam"));
		await heading("Sam");
		expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
	});

	it("marks it read once, at once, and leaves it alone after Mark as unread", async () => {
		server.messages[0] = message("ada", "Ada Lovelace", { isRead: false });
		let answer = () => {};
		const save = server.setRead.getMockImplementation() as (input: unknown) => void;
		server.setRead.mockImplementationOnce(
			(input) =>
				new Promise<void>((done) => {
					answer = () => done(save(input));
				}),
		);
		renderInbox();
		fireEvent.click(await row("Ada Lovelace"));
		await heading("Ada Lovelace");
		// Not a word of "unread" while the request is still running.
		expect(button("Mark as unread")).toBeTruthy();
		expect(button("Ada Lovelace")).toHaveAttribute("aria-current", "true");
		await act(async () => answer());
		expect(said()).not.toHaveTextContent("Marked as");
		fireEvent.click(button("Mark as unread"));
		expect(await screen.findByRole("button", { name: "Mark as read" })).toBeTruthy();
		expect(said()).toHaveTextContent("Marked as unread.");
		expect(toast.success).not.toHaveBeenCalled();
		await waitFor(() => expect(server.setRead).toHaveBeenCalledTimes(2));
		expect(server.setRead.mock.calls.map(([input]) => input)).toEqual([
			{ ids: ["ada"], isRead: true },
			{ ids: ["ada"], isRead: false },
		]);
	});

	it("puts the unread state back and says so when marking fails", async () => {
		server.messages[0] = message("ada", "Ada Lovelace", { isRead: false });
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox();
		fireEvent.click(await row("Ada Lovelace"));
		await waitFor(() =>
			expect(errorToasts()).toEqual(["Couldn't mark the message as read. Try again."]),
		);
		expect(button("Ada Lovelace unread")).toBeTruthy();
		expect(server.setRead).toHaveBeenCalledOnce();
	});

	it("goes from the row to its message and back, and says that it opened", async () => {
		server.messages.push(message("ada2", "Ada Lovelace"));
		renderInbox();
		const ada = await row("Ada Lovelace");
		ada.focus();
		fireEvent.click(ada);
		const name = await heading("Ada Lovelace");
		expect(ada).toHaveFocus();
		expect(said()).toHaveTextContent("Message from \u2068Ada Lovelace\u2069 opened.");
		const lead = button("Go to message");
		expect(ada.nextElementSibling).toBe(lead);
		fireEvent.click(lead);
		expect(name).toHaveFocus();
		fireEvent.click(button("Go to the list"));
		expect(ada).toHaveFocus();
		// The same words again are a new element, so they are read out again.
		const first = said();
		fireEvent.click(document.querySelector('li [data-message="ada2"]') as HTMLElement);
		await waitFor(() => expect(window.location.search).toBe("?message=ada2"));
		expect(said()).toHaveTextContent(first.textContent as string);
		expect(said()).not.toBe(first);
		await startSelecting();
		expect(screen.queryByRole("button", { name: "Go to message" })).toBeNull();
	});

	it("does not read out a sender's initials", async () => {
		renderInbox();
		const ada = await row("Ada Lovelace");
		fireEvent.click(ada);
		await heading("Ada Lovelace");
		expect(ada).toHaveAccessibleName("Ada Lovelace");
		const circles = screen.getAllByText("AL");
		expect(circles).toHaveLength(2);
		for (const circle of circles) {
			expect(circle).toHaveAttribute("aria-hidden", "true");
			expect(circle).toHaveClass("text-muted-foreground");
		}
		// The muted circle can't be seen on the accent fill of the open row.
		expect(circles.find((circle) => circle.closest("li"))).toHaveClass("bg-card");
		expect(circles.find((circle) => circle.closest("article"))).toHaveClass("bg-muted");
		// It makes room for the name by the width it has in rem, whichever way the text got larger.
		const open = circles.find((circle) => circle.closest("article"));
		expect(open).toHaveClass("@max-[14rem]:hidden");
		expect(open?.parentElement).toHaveClass("@container");
	});

	it("shows sender, actions, message and details in that order", async () => {
		server.messages = [
			message("ada", "Ada", { subject: "Hi&bcc=x@evil.com", whereMet: "Berlin", guests: 2 }),
		];
		renderInbox("?message=ada");
		const name = await heading("Ada");
		const reply = screen.getByRole("link", { name: "Reply" });
		expect(reply).toHaveAttribute(
			"href",
			"mailto:ada@example.com?subject=Re%3A%20Hi%26bcc%3Dx%40evil.com",
		);
		const text = document.querySelector("[data-message-text]") as HTMLElement;
		const parts = [name, reply, button("Mark as unread"), text, screen.getByText("Where you met")];
		for (const [i, part] of parts.slice(1).entries()) {
			expect(
				(parts[i] as HTMLElement).compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
		}
		for (const part of [name, text]) {
			expect(part).toHaveAttribute("dir", "auto");
			expect(part?.className).not.toMatch(/truncate|line-clamp/);
		}
		const address = screen.getByText("ada@example.com");
		expect(address).toHaveAttribute("dir", "ltr");
		expect(address.className).not.toMatch(/truncate|line-clamp/);
		expect(address.closest("a")).toBeNull();
		expect(reply).toHaveAccessibleDescription(
			"Reply opens your email app, and you send your answer from there. If nothing opens, copy the email address above.",
		);
		expect(text).toHaveClass("max-w-[58ch]");
		// Under 1024px the actions stay on the screen while a long message scrolls.
		expect(reply.parentElement).toHaveClass("bg-card", "max-lg:top-(--shell-header-height,65px)");
		expect(reply.closest('[data-slot="card"]')).toHaveClass("max-lg:overflow-clip");
		expect(screen.queryByText("Rating")).toBeNull();
	});

	it("asks for a message when none is open, and for a choice in select mode", async () => {
		renderInbox();
		await row("Sam");
		expect(screen.getByText("Open a message to read it.")).toBeTruthy();
		await startSelecting();
		expect(screen.getByText("Select messages to mark or delete.")).toBeTruthy();
		fireEvent.click(button("Done"));
		expect(screen.getByText("Open a message to read it.")).toBeTruthy();
	});

	it("copies the address, and says so when it can't", async () => {
		const writeText = vi
			.fn()
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error("no"));
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Copy email address"));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Email address copied", expect.anything()),
		);
		expect(writeText).toHaveBeenCalledWith("sam@example.com");
		fireEvent.click(button("Copy email address"));
		await waitFor(() =>
			expect(errorToasts()).toEqual([
				"Couldn't copy. Select the email address and copy it yourself.",
			]),
		);
	});

	it.each([
		["+1 (555) 010-0100", "tel:+15550100100"],
		["*21*5550100#", undefined],
		["555 0100 ext 5", undefined],
		["ask me", undefined],
	])("links a phone number, and only a phone number: %s", async (phone, href) => {
		server.messages = [message("ada", "Ada", { phone })];
		renderInbox("?message=ada");
		await heading("Ada");
		expect(screen.getByText(phone).closest("a")?.getAttribute("href")).toBe(href);
		// Taller than a line of text, they take no more room than one.
		expect(button("Copy phone number").parentElement).toHaveClass(
			"-my-1.5",
			"pointer-coarse:-my-3.75",
		);
	});

	it("keeps the times true while nothing else changes", async () => {
		vi.useFakeTimers({ now: new Date("2026-01-01T00:05:00.000Z") });
		try {
			renderInbox();
			await act(() => vi.advanceTimersByTimeAsync(100));
			const time = () => queryRow("Sam")?.closest("li")?.querySelector("time")?.textContent;
			expect(time()).toBe("5 min ago");
			await act(() => vi.advanceTimersByTimeAsync(60_000));
			expect(time()).toBe("6 min ago");
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("older messages", () => {
	it("lets the buttons of the list wrap", async () => {
		server.messages = many(60);
		const client = renderInbox();
		await row("Sender 50");
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await pollUnread(client);
		await waitFor(() => expect(quickButton("Show new messages")).toBeTruthy());
		for (const name of ["Load older messages", "Show new messages"]) {
			const control = quickButton(name);
			expect(control).toHaveClass("h-auto", "max-w-full", "whitespace-normal");
			expect(control).not.toHaveClass("whitespace-nowrap");
		}
		// Over the edge of the list and not in it, so no row moves.
		const show = quickButton("Show new messages");
		const list = screen.getByRole("list", { name: "Messages" });
		expect(show.closest('[data-slot="card"]')).toBeNull();
		expect(show.parentElement).toHaveClass("@min-[16rem]:h-0", "@min-[16rem]:sticky");
		expect(show.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it("asks for 51, shows 50, and starts after the last one loaded", async () => {
		server.messages = many(120);
		renderInbox();
		await row("Sender 50");
		expect(server.list.mock.calls[0]?.[0]).toEqual({ limit: 51 });
		expect(queryRow("Sender 51")).toBeNull();
		expect(screen.getByText("Showing 50 of 120")).toHaveAttribute("role", "status");

		const more = quickButton("Load older messages");
		more.focus();
		// Someone writes meanwhile: a count of rows would now show message 50 twice.
		server.messages.unshift(message("new", "New"));
		fireEvent.click(more);
		await row("Sender 100");
		expect(server.list.mock.lastCall?.[0]).toEqual({
			limit: 51,
			before: { id: "m50", createdAt: server.messages[50]?.createdAt },
		});
		expect(rowNames()).toEqual(many(100).map((m) => m.name));
		expect(more).toHaveFocus();
		expect(screen.getByText("Showing 100 of 120")).toBeTruthy();
	});

	it("skips none when a loaded message leaves the Unread filter", async () => {
		server.messages = many(70, { isRead: false });
		renderInbox("?filter=unread");
		fireEvent.click(await row("Sender 3"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 70");
		expect(rowNames()).toEqual(many(70).map((m) => m.name));
	});

	it("ends with the status line, and focus on the first message added", async () => {
		server.messages = many(60, { isRead: false });
		renderInbox();
		await row("Sender 50");
		const more = quickButton("Load older messages");
		more.focus();
		fireEvent.click(more);
		await waitFor(() => expect(queryRow("Sender 51")).toHaveFocus());
		expect(quickButton("Load older messages")).toBeUndefined();
		expect(screen.getByText("Showing all 60 messages")).toHaveAttribute("role", "status");
		expect(window.location.search).toBe("");
		expect(server.setRead).not.toHaveBeenCalled();
	});

	it("leaves focus alone when it is somewhere else", async () => {
		server.messages = many(60);
		renderInbox();
		const first = await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		first.focus();
		await row("Sender 60");
		expect(first).toHaveFocus();
	});

	it("keeps the rows and the button when a page fails", async () => {
		server.messages = many(60);
		renderInbox();
		await row("Sender 50");
		server.list.mockRejectedValueOnce(new Error("no"));
		const more = quickButton("Load older messages");
		more.focus();
		fireEvent.click(more);
		const status = await screen.findByText("Couldn't load older messages.");
		expect(status).toHaveAttribute("role", "status");
		expect(status).toHaveClass("gap-2");
		expect(status.querySelector("svg")).toHaveClass("size-3.5");
		expect(more).toHaveTextContent("Try again");
		expect(more).toHaveFocus();
		expect(rowCount()).toBe(50);
		fireEvent.click(more);
		await row("Sender 60");
	});

	it("starts again when the filter changes, and shows no line for a list without older ones", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 100");
		fireEvent.click(button(/^Unread/));
		await row("Sender 1");
		await waitFor(() => expect(rowCount()).toBe(50));
		fireEvent.click(button(/^All$/));
		await waitFor(() => expect(rowCount()).toBe(50));
		cleanup();

		server.messages = many(50);
		renderInbox();
		await row("Sender 50");
		expect(quickButton("Load older messages")).toBeUndefined();
		expect(screen.queryByText(/^Showing/)).toBeNull();
	});
});

describe("select mode", () => {
	it("keeps the place of the longest count", async () => {
		renderInbox();
		await row("Sam");
		const count = document.querySelector("[data-longest]");
		expect(count).toHaveAttribute("data-longest", "2 of 2 selected");
		expect(count?.querySelector('[role="status"]')).toHaveTextContent("");
		await startSelecting("Sam");
		expect(screen.getByText("1 of 2 selected").parentElement).toBe(count);
	});

	it("keeps the select bar on the screen under 1024px", async () => {
		renderInbox();
		await row("Sam");
		const bar = document.querySelector("[data-longest]")?.closest("[data-list-side]");
		expect(bar).not.toHaveClass("max-lg:bg-background");
		await startSelecting();
		expect(bar).toHaveClass("@min-[17rem]:max-lg:sticky", "max-lg:bg-background");
	});

	it("puts Select all in the column of the rows' checkboxes", async () => {
		renderInbox();
		await startSelecting();
		const all = screen.getByRole("checkbox", { name: "Select all shown" });
		expect(all.closest("label")).toHaveClass("ps-[calc(min(1rem,6%)+1px)]", "me-1");
		expect(all.closest("label")?.querySelector("span")).toHaveClass("w-8", "justify-center");
	});

	it("selects with a click on the row, and opens nothing until Done", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		await startSelecting();
		expect(screen.getByRole("checkbox", { name: "Select all shown" })).toHaveFocus();
		const [first] = screen.getAllByRole("listitem");
		fireEvent.click(first?.querySelector("label") as HTMLElement);
		expect(screen.getByText("1 of 3 selected")).toHaveAttribute("role", "status");
		expect(screen.getByRole("checkbox", { name: "Select all shown" })).toHaveAttribute(
			"aria-checked",
			"mixed",
		);
		expect(window.location.search).toBe("");
		expect(server.setRead).not.toHaveBeenCalled();

		fireEvent.click(button("Done"));
		await waitFor(() => expect(button("Select messages")).toHaveFocus());
		fireEvent.click(button("Sender 1 unread"));
		await heading("Sender 1");
	});

	it("leaves on Escape", async () => {
		renderInbox();
		await startSelecting("Sam");
		fireEvent.keyDown(screen.getByRole("checkbox", { name: "Select message from Sam" }), {
			key: "Escape",
		});
		await waitFor(() => expect(button("Select messages")).toHaveFocus());
		expect(screen.queryByRole("checkbox", { name: /^Select message from/ })).toBeNull();
	});

	it("marks in groups of 100, one after the other", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 100");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 120");
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		let answer = () => {};
		const save = server.setRead.getMockImplementation() as (input: unknown) => void;
		server.setRead.mockImplementationOnce(
			(input) =>
				new Promise<void>((done) => {
					answer = () => done(save(input));
				}),
		);
		fireEvent.click(button("Mark as read"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		expect(server.setRead.mock.calls[0]?.[0].ids).toHaveLength(100);
		await act(async () => answer());
		await waitFor(() => expect(server.setRead).toHaveBeenCalledTimes(2));
		expect(server.setRead.mock.calls[1]?.[0].ids).toHaveLength(20);
		await waitFor(() => expect(screen.getByText("0 of 120 selected")).toBeTruthy());
	});

	it("keeps the rest selected when a later group fails", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 100");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 120");
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		const save = server.setRead.getMockImplementation() as (input: unknown) => void;
		server.setRead.mockImplementationOnce(save).mockRejectedValueOnce(new Error("no"));
		fireEvent.click(button("Mark as read"));
		await waitFor(() => expect(errorToasts()).toEqual(["Couldn't mark all of them. Try again."]));
		expect(await screen.findByText("20 of 120 selected")).toBeTruthy();

		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		expect(screen.getByText("120 of 120 selected")).toBeTruthy();
		const remove = server.deleteMultiple.getMockImplementation() as (input: unknown) => void;
		server.deleteMultiple.mockImplementationOnce(remove).mockRejectedValueOnce(new Error("no"));
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete 120 messages?", "Delete messages");
		expect(
			await within(dialog).findByText(
				"Couldn't delete all of them. The ones left are still in the list.",
			),
		).toBeTruthy();
		expect(server.deleteMultiple.mock.calls.map(([input]) => input.ids.length)).toEqual([100, 20]);
		expect(within(dialog).getByRole("heading")).toHaveTextContent("Delete 20 messages?");
	});

	it.each([
		[["Ada Lovelace"], "Couldn't mark the message as unread. Try again."],
		[["Ada Lovelace", "Sam"], "Couldn't mark the messages as unread. Try again."],
	])("names a failure for %s", async (names, text) => {
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox();
		await startSelecting(...names);
		fireEvent.click(button("Mark as unread"));
		await waitFor(() => expect(errorToasts()).toEqual([text]));
		expect(screen.getByText(`${names.length} of 2 selected`)).toBeTruthy();
	});
});

describe("deleting", () => {
	it("opens the next message, with focus on its row", async () => {
		server.messages.push(message("zoe", "Zoe", { isRead: false }));
		renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete this message?");
		expect(dialog).toHaveTextContent("It's from \u2068Sam\u2069. You can't get it back.");
		await heading("Zoe");
		await waitFor(() => expect(button("Zoe unread")).toHaveFocus());
		expect(window.location.search).toBe("?message=zoe");
		expect(server.delete).toHaveBeenCalledExactlyOnceWith({ id: "sam" });
	});

	it("opens the next message without marking it, until its row is pressed", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		fireEvent.click(await row("Sender 1"));
		await heading("Sender 1");
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await heading("Sender 2");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle();
		expect(server.setRead).toHaveBeenCalledOnce();
		expect(button("Mark as read")).toBeTruthy();
		fireEvent.click(button("Sender 2 unread"));
		await waitFor(() =>
			expect(server.setRead.mock.lastCall?.[0]).toEqual({ ids: ["m2"], isRead: true }),
		);
		expect(server.setRead).toHaveBeenCalledTimes(2);
		// Marked as unread by hand, it keeps that when its row is pressed again.
		fireEvent.click(await screen.findByRole("button", { name: "Mark as unread" }));
		fireEvent.click(await screen.findByRole("button", { name: "Sender 2 unread" }));
		await settle();
		expect(server.setRead).toHaveBeenCalledTimes(3);
	});

	it.each([1, 2] as const)(
		"closes the question when Back leaves the message (%i)",
		async (panes) => {
			setPanes(panes);
			renderInbox();
			fireEvent.click(await row("Sam"));
			await heading("Sam");
			fireEvent.click(button("Delete"));
			await screen.findByRole("alertdialog", { name: "Delete this message?" });
			// With two panes opening adds no step, so there another address stands in for Back.
			act(() =>
				panes === 1
					? window.history.back()
					: window.history.pushState(null, "", window.location.pathname),
			);
			await waitFor(() => expect(window.location.search).toBe(""));
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			await waitFor(() => expect(button("Sam")).toHaveFocus());
			expect(server.delete).not.toHaveBeenCalled();
		},
	);

	it("keeps the question of a delete that runs when Back leaves the message", async () => {
		setPanes(1);
		let refuse = () => {};
		server.delete.mockImplementation(
			() => new Promise((_, no) => (refuse = () => no(new Error("no")))),
		);
		renderInbox();
		fireEvent.click(await row("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete this message?");
		await waitFor(() => expect(server.delete).toHaveBeenCalledOnce());
		act(() => window.history.back());
		await waitFor(() => expect(window.location.search).toBe(""));
		await settle();
		expect(screen.getByRole("alertdialog")).toBe(dialog);
		await act(async () => refuse());
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't delete the message. Try again.",
		);
	});

	it("does not let a name turn the question around", async () => {
		server.messages = [message("ada", "Ada\u202E\u2069evil")];
		renderInbox("?message=ada");
		await heading("Adaevil");
		fireEvent.click(button("Delete"));
		const dialog = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		expect(dialog).toHaveTextContent("It's from \u2068Adaevil\u2069. You can't get it back.");
	});

	it("opens the one before when it was the last, then the empty heading has focus", async () => {
		renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await heading("Ada Lovelace");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(async () => expect(await heading("No messages yet")).toHaveFocus());
		expect(window.location.search).toBe("");
	});

	it("opens nothing after a linked message that was not loaded", async () => {
		server.messages = many(60);
		renderInbox("?message=m60");
		await heading("Sender 60");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(queryRow("Sender 1")).toHaveFocus());
		expect(window.location.search).toBe("");
		expect(screen.getByText("Open a message to read it.")).toBeTruthy();
		expect(screen.getByText("Showing 50 of 59")).toBeTruthy();
	});

	it("keeps a failure in the dialog", async () => {
		server.delete.mockRejectedValue(new Error("no"));
		renderInbox("?message=sam");
		await heading("Sam");
		button("Delete").focus();
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete this message?");
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't delete the message. Try again.",
		);
		expect(toast.error).not.toHaveBeenCalled();
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(button("Delete")).toHaveFocus());
	});

	it("can be closed after 20 seconds, and a late answer opens nothing", async () => {
		let answer = () => {};
		server.delete.mockImplementation(() => {
			server.messages = server.messages.filter((m) => m.id !== "ada");
			return new Promise<void>((done) => (answer = done));
		});
		renderInbox("?message=ada");
		await heading("Ada Lovelace");
		vi.useFakeTimers();
		try {
			fireEvent.click(button("Delete"));
			const dialog = screen.getByRole("alertdialog", { name: "Delete this message?" });
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete message" }));
			await act(() => vi.advanceTimersByTimeAsync(20_500));
			fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
			await act(() => vi.advanceTimersByTimeAsync(500));
			expect(screen.queryByRole("alertdialog")).toBeNull();
			await act(async () => answer());
			await act(() => vi.advanceTimersByTimeAsync(500));
		} finally {
			vi.useRealTimers();
		}
		expect(queryRow("Ada Lovelace")).toBeNull();
		expect(await heading("This message isn't here anymore")).toBeTruthy();
	});

	it("does not hold the next question while the first delete runs", async () => {
		server.delete.mockImplementationOnce(() => new Promise(() => {}));
		renderInbox("?message=ada");
		await heading("Ada Lovelace");
		vi.useFakeTimers();
		try {
			fireEvent.click(button("Delete"));
			const dialog = screen.getByRole("alertdialog");
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete message" }));
			await act(() => vi.advanceTimersByTimeAsync(20_500));
			fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
			await act(() => vi.advanceTimersByTimeAsync(500));
		} finally {
			vi.useRealTimers();
		}
		fireEvent.click(button("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const dialog = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		expect(within(dialog).getByRole("button", { name: "Delete message" })).not.toHaveAttribute(
			"aria-busy",
			"true",
		);
	});

	it("uses the form for one, or for many", async () => {
		renderInbox();
		await startSelecting("Ada Lovelace");
		fireEvent.click(button("Delete"));
		const one = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		expect(one).toHaveTextContent("It's from \u2068Ada Lovelace\u2069. You can't get it back.");
		expect(within(one).getByRole("button", { name: "Delete message" })).toBeTruthy();
		fireEvent.click(within(one).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		fireEvent.click(screen.getByRole("checkbox", { name: "Select message from Sam" }));
		fireEvent.click(button("Delete"));
		const both = await confirmDelete("Delete 2 messages?", "Delete messages");
		expect(both).toHaveTextContent("You can't get them back.");
		expect(await heading("No messages yet")).toBeTruthy();
		await waitFor(() => expect(screen.getByText("No messages yet")).toHaveFocus());
	});

	it("goes on with older messages when all the loaded ones are gone", async () => {
		server.messages = many(55);
		renderInbox();
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete 50 messages?", "Delete messages");
		await waitFor(() => expect(rowNames()).toHaveLength(5));
		expect(screen.queryByText("No messages yet")).toBeNull();
		await waitFor(() =>
			expect(screen.getByRole("checkbox", { name: "Select message from Sender 51" })).toHaveFocus(),
		);
	});
});
