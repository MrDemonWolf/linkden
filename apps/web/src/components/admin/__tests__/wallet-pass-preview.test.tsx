import { WALLET_DEFAULTS } from "@linkden/validators/wallet";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WalletPassPreview } from "../wallet-pass-preview";

afterEach(cleanup);

describe("WalletPassPreview primary field", () => {
	it("draws no name when the pass has no primary field", () => {
		render(<WalletPassPreview organizationName="Studio" primaryFields={[]} showQrCode={false} />);
		expect(screen.getByText("Studio")).toBeTruthy();
		expect(screen.queryByText("Your Name")).toBeNull();
	});

	const LEFT_OFF = "A field that shows “—” has no text yet. It's left off the pass.";
	it("never shows example text for a field with no text, and says it is left off", () => {
		const field = (value: string) => ({ key: "name", label: "Full name", value });
		const { rerender } = render(
			<WalletPassPreview primaryFields={[field(" ")]} showQrCode={false} />,
		);
		expect(screen.queryByText("Your Name")).toBeNull();
		expect(screen.getByText("Full name").nextElementSibling?.textContent).toBe("—");
		expect(screen.getByText(LEFT_OFF)).toBeTruthy();
		rerender(<WalletPassPreview primaryFields={[field("Ada")]} showQrCode={false} />);
		expect(screen.getByText("Full name").nextElementSibling?.textContent).toBe("Ada");
		expect(screen.queryByText(LEFT_OFF)).toBeNull();
	});

	it("says it only for the side that shows", () => {
		const blank = { key: "about", label: "About", value: "" };
		render(<WalletPassPreview backFields={[blank]} showQrCode={false} />);
		expect(screen.queryByText(LEFT_OFF)).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Back of the pass" }));
		expect(screen.getByText(LEFT_OFF)).toBeTruthy();
	});
});

describe("WalletPassPreview", () => {
	const about = { key: "about", label: "About", value: "Hello" };
	const group = () => within(screen.getByRole("group", { name: "Wallet pass preview" }));

	it("turns over inside one group and moves focus to the other button", () => {
		render(<WalletPassPreview backFields={[about]} showQrCode={false} />);
		fireEvent.click(group().getByRole("button", { name: "Back of the pass" }));
		expect(group().getByText("Hello")).toBeTruthy();
		const front = group().getByRole("button", { name: "Front of the pass" });
		expect(document.activeElement).toBe(front);
		fireEvent.click(front);
		expect(document.activeElement).toBe(group().getByRole("button", { name: "Back of the pass" }));
		expect(group().queryByText("Hello")).toBeNull();
	});

	it("names its pictures", async () => {
		const { rerender } = render(
			<WalletPassPreview
				organizationName="Studio"
				logoUrl="/logo.png"
				stripUrl="/strip.png"
				qrUrl="https://example.com"
			/>,
		);
		expect(group().getByRole("img", { name: "Studio logo" })).toBeTruthy();
		expect(group().getByRole("img", { name: "Strip image" })).toBeTruthy();
		expect(await group().findByRole("img", { name: "QR code for your page" })).toBeTruthy();
		rerender(<WalletPassPreview logoUrl="/logo.png" thumbnailUrl="/me.png" />);
		expect(group().getByRole("img", { name: "Logo" })).toBeTruthy();
		expect(group().getByRole("img", { name: "Thumbnail" })).toBeTruthy();
	});

	it("shows the empty place while no thumbnail is uploaded", () => {
		const { container } = render(
			<WalletPassPreview organizationName="Studio" showQrCode={false} />,
		);
		const empty = container.querySelector('[data-slot="thumbnail-empty"]');
		expect(empty).toHaveAttribute("aria-hidden", "true");
		expect(empty?.textContent).toBe("");
		expect(group().queryByText("Photo")).toBeNull();
		expect(group().queryByRole("img")).toBeNull();
	});

	it("draws labels at full strength and keeps the stand-in letter out of the words", () => {
		const { container } = render(
			<WalletPassPreview
				organizationName="Studio"
				headerFields={[{ key: "a", label: "Tier", value: "Gold" }]}
				auxiliaryFields={[{ key: "b", label: "Zone", value: "North" }]}
				showQrCode={false}
			/>,
		);
		expect(container.innerHTML).not.toContain("opacity:");
		expect(group().getByText("S").closest("[aria-hidden]")).toBeTruthy();
	});

	it("has no words under the QR code", async () => {
		render(<WalletPassPreview qrUrl="https://example.com" />);
		const qr = await group().findByRole("img", { name: "QR code for your page" });
		expect(qr.parentElement?.parentElement?.textContent).toBe("");
	});

	it("keeps the third row and the thumbnail beside a strip image", () => {
		const { container } = render(
			<WalletPassPreview
				organizationName="Studio"
				stripUrl="/strip.png"
				thumbnailUrl="/me.png"
				auxiliaryFields={[{ key: "b", label: "Zone", value: "North" }]}
				showQrCode={false}
			/>,
		);
		expect(group().getByRole("img", { name: "Strip image" })).toBeTruthy();
		expect(group().getByRole("img", { name: "Thumbnail" })).toBeTruthy();
		expect(group().getByText("Zone")).toBeTruthy();
		expect(group().getByText("North")).toBeTruthy();
		expect(group().getByText("Studio")).toBeTruthy();
		expect(container.querySelector('[data-slot="thumbnail-empty"]')).toBeNull();
	});

	it("keeps the organization and the empty thumbnail place beside a strip on its own", () => {
		const { container } = render(
			<WalletPassPreview organizationName="Studio" stripUrl="/strip.png" showQrCode={false} />,
		);
		expect(group().getByText("Studio")).toBeTruthy();
		expect(container.querySelectorAll('[data-slot="thumbnail-empty"]')).toHaveLength(1);
	});

	it("puts no heading on the back when the pass has no name", () => {
		render(<WalletPassPreview organizationName="" backFields={[about]} showQrCode={false} />);
		fireEvent.click(screen.getByRole("button", { name: "Back of the pass" }));
		expect(screen.getByText("Hello")).toBeTruthy();
		expect(screen.queryByText("Back")).toBeNull();
	});

	it.each(["", "  "])(
		"shows no name while the organization is empty, like the pass (%j)",
		(name) => {
			render(<WalletPassPreview organizationName={name} showQrCode={false} />);
			expect(group().queryByText(WALLET_DEFAULTS.organizationName)).toBeNull();
			expect(group().getByText("W").closest("[aria-hidden]")).toBeTruthy();
		},
	);

	it.each([undefined, "/strip.png"])("never cuts a value (strip: %s)", (stripUrl) => {
		const field = { key: "a", label: "Email", value: `${"long".repeat(15)}@example.com` };
		const { container } = render(
			<WalletPassPreview
				organizationName="Studio"
				stripUrl={stripUrl}
				headerFields={[field]}
				primaryFields={[field]}
				secondaryFields={[field]}
				auxiliaryFields={[field]}
				showQrCode={false}
			/>,
		);
		expect(group().getAllByText(field.value)).toHaveLength(4);
		expect(container.querySelector(".truncate, [title]")).toBeNull();
	});

	it("keeps the height of the front on the back", () => {
		const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(355);
		render(<WalletPassPreview backFields={[about]} showQrCode={false} />);
		fireEvent.click(group().getByRole("button", { name: "Back of the pass" }));
		expect(group().getByText("Hello").closest('[style*="min-height"]')).toHaveStyle({
			minHeight: "355px",
		});
		height.mockRestore();
	});

	it("casts the shared overlay shadow, not a heavy one of its own", () => {
		// Not from the DOM: jsdom may drop a var() from a shadow.
		const html = renderToStaticMarkup(<WalletPassPreview organizationName="Ellis Studio" />);
		expect(html).toContain("var(--shadow-overlay)");
		expect(html).not.toContain("45px");
	});

	it("keeps the pass defaults", () => {
		expect(WALLET_DEFAULTS).toEqual({
			backgroundColor: "#091533",
			foregroundColor: "#FFFFFF",
			labelColor: "#0FACED",
			organizationName: "LinkDen",
		});
	});
});
