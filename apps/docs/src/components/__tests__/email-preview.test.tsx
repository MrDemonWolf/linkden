import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EmailPreview } from "../email-preview";

const draw = vi.hoisted(() => vi.fn(async (..._: unknown[]) => "<p>Preview</p>"));
vi.mock("@react-email/render", () => ({ render: draw }));

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(private run: () => void) {}
			observe() {
				this.run();
			}
		},
	);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("keeps the site's focus outline on every field and draws the email without the formatter", async () => {
	render(<EmailPreview />);
	expect(await screen.findByTitle("Email preview")).toBeTruthy();
	expect(draw.mock.calls[0]).toHaveLength(1);
	// The article's heading style must not reach the label of the box.
	expect(screen.queryByRole("heading")).toBeNull();
	// The words of the email itself.
	expect(screen.getByLabelText("Where you met")).toBeTruthy();
	const fields = screen.getAllByRole("textbox");
	expect(fields).toHaveLength(5);
	for (const field of fields) {
		expect(field.className).not.toMatch(/outline-none|ring-|\/60/);
		expect([...field.classList]).toEqual(
			expect.arrayContaining([
				"border-(--ld-control-edge)",
				"placeholder:text-fd-muted-foreground",
			]),
		);
	}
});

it("shows the whole email", async () => {
	render(<EmailPreview />);
	const frame = await screen.findByTitle("Email preview");
	const body = document.createElement("body");
	Object.defineProperty(body, "offsetHeight", { value: 799 });
	Object.defineProperty(frame, "contentDocument", { value: { body } });
	fireEvent.load(frame);
	expect(frame.style.height).toBe("799px");
});

it("without JavaScript hides the fields and the empty preview, and says why", () => {
	// React leaves the content of a noscript out in the browser, so this reads the server's page.
	const html = renderToStaticMarkup(<EmailPreview />).replaceAll("noscript>", "x-notice>");
	const page = new DOMParser().parseFromString(html, "text/html");
	const fields = [...page.querySelectorAll("input, textarea")];
	expect(fields).toHaveLength(5);
	expect(fields.every((field) => field.closest("[data-ld-needs-js]"))).toBe(true);
	const notice = page.querySelector("x-notice");
	expect(notice?.textContent).toBe("This preview needs JavaScript.");
	expect(notice?.closest("[data-ld-needs-js]")).toBeNull();
	for (const hidden of page.querySelectorAll("[data-ld-needs-js]")) hidden.remove();
	expect(page.body.textContent).toBe("This preview needs JavaScript.");
});
