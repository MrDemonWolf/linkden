import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryError } from "../dashboard/query-error";
import { LoadError } from "../load-error";

afterEach(cleanup);

const HELP = "If it keeps failing, check that the server is running.";
const retry = () => screen.getByRole("button", { name: "Try again" });

it("adds the server hint after three failures", () => {
	const props = { title: "Couldn't load your blocks", onRetry: vi.fn() };
	const { rerender } = render(<LoadError {...props} description="Check your connection." />);
	const failAgain = () => {
		rerender(<LoadError {...props} description="Check your connection." isRetrying />);
		rerender(<LoadError {...props} description="Check your connection." />);
	};
	expect(screen.getByRole("alert").textContent).toContain("Couldn't load your blocks");
	failAgain();
	expect(screen.queryByText(new RegExp(HELP))).toBeNull();
	failAgain();
	expect(screen.getByText(`Check your connection. ${HELP}`)).toBeTruthy();
});

it("stands clear of what is around it on a page", () => {
	render(<LoadError title="x" size="page" />);
	expect(screen.getByRole("alert").classList.contains("py-12")).toBe(true);
});

it("keeps focus on the button while it tries, and ignores more presses", () => {
	const onRetry = vi.fn();
	const { rerender } = render(<LoadError title="x" onRetry={onRetry} />);
	retry().focus();
	fireEvent.click(retry());
	rerender(<LoadError title="x" onRetry={onRetry} isRetrying />);
	const button = screen.getByRole("button");
	expect(document.activeElement).toBe(button);
	expect(button.textContent).toContain("Trying again…");
	fireEvent.click(button);
	expect(onRetry).toHaveBeenCalledOnce();
});

const page = (failed: boolean) => (
	<main id="main-content" tabIndex={-1}>
		<button type="button">Elsewhere</button>
		{failed ? <LoadError title="x" onRetry={() => {}} /> : <p>Loaded</p>}
	</main>
);

it("moves focus to the content after a good retry", async () => {
	const { rerender } = render(page(true));
	retry().focus();
	fireEvent.click(retry());
	await act(async () => rerender(page(false)));
	expect(document.activeElement?.id).toBe("main-content");
});

it("moves it to the pane's heading in a pane", async () => {
	const pane = (failed: boolean) => (
		<main id="main-content" tabIndex={-1}>
			<section data-pane="">
				<h2>Message</h2>
				{failed ? <LoadError title="x" onRetry={() => {}} /> : <p>Loaded</p>}
			</section>
		</main>
	);
	const { rerender } = render(pane(true));
	retry().focus();
	fireEvent.click(retry());
	await act(async () => rerender(pane(false)));
	expect(document.activeElement?.textContent).toBe("Message");
});

it("leaves focus alone when it was somewhere else", async () => {
	const { rerender } = render(page(true));
	fireEvent.click(retry());
	screen.getByRole("button", { name: "Elsewhere" }).focus();
	await act(async () => rerender(page(false)));
	expect(document.activeElement?.textContent).toBe("Elsewhere");
});

it("QueryError still works as before", () => {
	const onRetry = vi.fn();
	render(<QueryError onRetry={onRetry} />);
	expect(screen.getByText("Couldn't load this")).toBeTruthy();
	fireEvent.click(retry());
	expect(onRetry).toHaveBeenCalledOnce();
});
