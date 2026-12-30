import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionListItem, preview } from "../connection-list-item";

vi.mock("@/components/admin/analytics/admin-time-zone", () => ({
	formatInTimeZone: () => "11/5/2026",
}));

afterEach(cleanup);

const connection = {
	id: "message-1",
	name: "Ada Lovelace",
	message: "Hello from the conference.",
	isRead: false,
	createdAt: "2026-01-01T00:00:00.000Z",
};

function renderItem(props: Partial<React.ComponentProps<typeof ConnectionListItem>> = {}) {
	const onSelect = vi.fn();
	const onCheck = vi.fn();
	render(
		<ul>
			<ConnectionListItem
				connection={connection}
				isSelected={false}
				isChecked={false}
				onSelect={onSelect}
				onCheck={onCheck}
				showCheckbox={false}
				onGoToMessage={() => {}}
				onGoToActions={() => {}}
				isLastChecked={false}
				timeZone="UTC"
				now={Date.parse("2026-11-05T12:00:00.000Z")}
				{...props}
			/>
		</ul>,
	);
	return { onSelect, onCheck, row: screen.getByRole("listitem") };
}

describe("a row that opens its message", () => {
	it("works its time out from the minute it is given, never from the clock", () => {
		// The compiler keeps what is read from the clock in a component. Vitest runs without it.
		renderItem({ now: Date.parse(connection.createdAt) + 6 * 60_000 });
		expect(document.querySelector("time")?.textContent).toBe("6 min ago");
	});

	it("is one button named by the sender and the unread state", () => {
		const { onSelect } = renderItem();
		const button = screen.getByRole("button", { name: "Ada Lovelace unread" });
		expect(button).toHaveAccessibleDescription("11/5/2026 Hello from the conference.");
		fireEvent.click(button);
		expect(onSelect).toHaveBeenCalledOnce();
		expect(screen.queryByRole("checkbox")).toBeNull();
	});

	it("reads out only the start of a long message, cut at a word", () => {
		renderItem({ connection: { ...connection, message: `Hello\n\n${"word ".repeat(1000)}` } });
		const text = screen.getByText(/^Hello word/).textContent as string;
		expect(text.length).toBeLessThanOrEqual(161);
		expect(text).toMatch(/ word…$/);
		// No spaces, and the 160th place is the first half of an emoji.
		expect(preview(`${"x".repeat(159)}😀 tail`)).toBe(`${"x".repeat(159)}…`);
		expect(preview(" \n ")).toBe("No message");
	});

	it.each([
		["Japanese", `田中様\n${"長い文章です。".repeat(60)}`],
		["a long link", `Hi https://example.com/${"a".repeat(300)}`],
	])("keeps most of the start when its only space comes early (%s)", (_, text) => {
		expect(preview(text).length).toBeGreaterThan(100);
		expect(preview(text).length).toBeLessThanOrEqual(161);
	});

	it("carries the tint on the button and not on the row", () => {
		const { row } = renderItem();
		expect(row.className).not.toMatch(/hover|state-layer/);
		expect(screen.getByRole("button").className).toContain("state-layer");
	});

	it("shows the open message with a fill, a bar and aria-current", () => {
		const { row } = renderItem({ isSelected: true });
		expect(row).toHaveClass("bg-accent", "before:w-[3px]", "before:bg-accent-foreground");
		const open = screen.getByRole("button", { name: "Ada Lovelace unread" });
		expect(open).toHaveAttribute("aria-current", "true");
		// The way to the message is the next stop of Tab.
		expect(open.nextElementSibling).toBe(screen.getByRole("button", { name: "Go to message" }));
		expect(row.querySelector("p")).toHaveClass("text-foreground");
	});

	it("gives names and messages their own direction and cuts them with CSS", () => {
		renderItem({ connection: { ...connection, name: "דוד לוי" } });
		const name = screen.getByText("דוד לוי");
		expect(name).toHaveAttribute("dir", "auto");
		// Large text on a narrow phone: a name takes a second line before it is cut.
		expect(name).toHaveClass("line-clamp-2", "wrap-anywhere");
		expect(name).not.toHaveClass("truncate");
		const text = screen.getByText(connection.message);
		expect(text).toHaveAttribute("dir", "auto");
		// Under the name in every language, whichever way its words run.
		expect(text).toHaveClass("truncate", "text-left");
	});
});

it("needs no viewport query to keep the name beside a long date", () => {
	const { row } = renderItem();
	expect(row.innerHTML).not.toContain("max-[");
	const group = screen.getByText("Ada Lovelace").parentElement;
	expect(group).toHaveClass("flex-[1_1_6rem]");
	expect(group?.parentElement).toHaveClass("flex-wrap");
});

it.each([false, true])("exposes its words once (select mode: %s)", (showCheckbox) => {
	const { row } = renderItem({ showCheckbox });
	const words = row.querySelectorAll(
		'[id$="-name"], [id$="-unread"], [id$="-time"], [id$="-text"]',
	);
	expect(words).toHaveLength(4);
	for (const word of words) expect(word.closest('[aria-hidden="true"]')).not.toBeNull();
	const control = screen.getByRole(showCheckbox ? "checkbox" : "button");
	expect(control.closest('[aria-hidden="true"]')).toBeNull();
});

describe("a row in select mode", () => {
	it("has one control, its checkbox", () => {
		renderItem({ showCheckbox: true, isSelected: true });
		expect(screen.getByRole("checkbox", { name: "Select message from Ada Lovelace" })).toBeTruthy();
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("says unread in the checkbox's description, and only then", () => {
		renderItem({ showCheckbox: true });
		expect(screen.getByRole("checkbox")).toHaveAccessibleDescription(
			"unread 11/5/2026 Hello from the conference.",
		);
		cleanup();
		renderItem({ showCheckbox: true, connection: { ...connection, isRead: true } });
		expect(screen.getByRole("checkbox")).toHaveAccessibleDescription(
			"11/5/2026 Hello from the conference.",
		);
	});

	it("selects once from anywhere in the row, or the checkbox itself", () => {
		const { onSelect, onCheck, row } = renderItem({ showCheckbox: true });
		fireEvent.click(row.querySelector("label") as HTMLElement);
		expect(onCheck).toHaveBeenCalledExactlyOnceWith("message-1", true);
		fireEvent.click(screen.getByRole("checkbox"));
		expect(onCheck).toHaveBeenCalledTimes(2);
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("darkens the edges on the accent fill", () => {
		const { row } = renderItem({ showCheckbox: true, isChecked: true });
		expect(row).toHaveClass("bg-accent");
		expect(screen.getByRole("checkbox")).toHaveClass("border-accent-foreground!");
	});
});
