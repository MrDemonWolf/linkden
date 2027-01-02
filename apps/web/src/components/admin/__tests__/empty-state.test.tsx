import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Inbox } from "lucide-react";
import { afterEach, expect, it, vi } from "vitest";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyState } from "../empty-state";
import { SectionHeader } from "../section-header";

afterEach(cleanup);

it("an empty section's heading has no 0 beside it", () => {
	const { rerender } = render(<SectionHeader title="Links" count={0} />);
	expect(screen.getByRole("heading", { name: "Links" })).toBeTruthy();
	expect(screen.queryByText("0")).toBeNull();
	rerender(<SectionHeader title="Links" count={2} />);
	expect(screen.getByText("2")).toBeTruthy();
});

it("gives a first run a heading, a sentence and one filled button", () => {
	const onClick = vi.fn();
	const { container } = render(
		<EmptyState
			icon={Inbox}
			title="No messages yet"
			description="They show up here."
			action={{ label: "Add a contact form", onClick }}
		/>,
	);
	expect(screen.getByRole("heading", { name: "No messages yet" })).toBeTruthy();
	expect(container.querySelector("svg")).toBeTruthy();
	const button = screen.getByRole("button", { name: "Add a contact form" });
	expect(button.className).toBe(buttonVariants());
	fireEvent.click(button);
	expect(onClick).toHaveBeenCalledOnce();
});

it("uses a quiet button when a filter hides everything, unless told otherwise", () => {
	const props = { kind: "filtered", title: "No drafts" } as const;
	const { rerender } = render(
		<EmptyState {...props} action={{ label: "Show all", onClick: vi.fn() }} />,
	);
	expect(screen.getByRole("button").className).toBe(cn(buttonVariants({ variant: "outline" })));
	rerender(
		<EmptyState {...props} action={{ label: "Show all", onClick: vi.fn(), primary: true }} />,
	);
	expect(screen.getByRole("button").className).toBe(buttonVariants());
});

it("is one quiet line in a pane: no icon, button or heading", () => {
	const { container } = render(
		<EmptyState
			kind="pane"
			icon={Inbox}
			title="Choose a message to read it"
			action={{ label: "x", onClick: vi.fn() }}
		/>,
	);
	expect(screen.getByText("Choose a message to read it").tagName).toBe("P");
	expect(container.childElementCount).toBe(1);
	expect(container.querySelector("svg, button, a, h1, h2, h3")).toBeNull();
});

it("renders an address as a link", () => {
	render(
		<EmptyState
			icon={Inbox}
			title="x"
			action={{ label: "Open settings", href: "/admin/settings" }}
		/>,
	);
	expect(screen.getByRole("link", { name: "Open settings" }).getAttribute("href")).toBe(
		"/admin/settings",
	);
});
