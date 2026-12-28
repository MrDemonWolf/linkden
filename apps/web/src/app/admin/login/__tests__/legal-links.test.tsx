import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LegalLinks } from "../legal-links";

afterEach(cleanup);

const none = { ppUrl: null, ppText: null, tosUrl: null, tosText: null };

describe("legal links under the sign-in card", () => {
	it("opens a text privacy policy and terms in a dialog", async () => {
		render(
			<LegalLinks
				branding={{ ...none, ppText: "First line\n\nSecond line", tosText: "Be kind\nAlways" }}
			/>,
		);
		for (const [name, text] of [
			["Privacy Policy", "First line\n\nSecond line"],
			["Terms of Service", "Be kind\nAlways"],
		] as const) {
			const button = screen.getByRole("button", { name });
			fireEvent.click(button);
			const dialog = await screen.findByRole("dialog", { name });
			const body = [...dialog.querySelectorAll("*")].find((node) => node.textContent === text);
			expect(body?.className).toContain("whitespace-pre-wrap");
			fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
			await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
			await waitFor(() => expect(document.activeElement).toBe(button));
		}
	});

	it("opens a link in a new tab", () => {
		render(<LegalLinks branding={{ ...none, ppUrl: "https://example.com/privacy" }} />);
		const link = screen.getByRole("link", { name: /^Privacy Policy ?\(opens in a new tab\)$/ });
		expect(link.getAttribute("href")).toBe("https://example.com/privacy");
		expect(link.getAttribute("target")).toBe("_blank");
		expect(screen.queryByText("Terms of Service")).toBeNull();
	});

	it("shows no legal link when neither is set", () => {
		const { container } = render(<LegalLinks branding={none} />);
		expect(container.innerHTML).toBe("");
	});
});
