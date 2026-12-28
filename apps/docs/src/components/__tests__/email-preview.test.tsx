import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { EmailPreview } from "../email-preview";

const draw = vi.hoisted(() => vi.fn(async (..._: unknown[]) => "<p>Preview</p>"));
vi.mock("@react-email/render", () => ({ render: draw }));

it("keeps the site's focus outline on every field and draws the email without the formatter", async () => {
	render(<EmailPreview />);
	expect(await screen.findByTitle("Email preview")).toBeTruthy();
	expect(draw.mock.calls[0]).toHaveLength(1);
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
