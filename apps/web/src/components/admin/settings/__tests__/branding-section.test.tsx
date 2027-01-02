import { DEFAULT_BRANDING_TEXT } from "@linkden/validators/public-settings";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/admin/image-upload-field", () => ({
	ImageUploadField: ({ label }: { label: string }) => <p>{label}</p>,
}));

import {
	BrandingSection,
	type BrandingValues,
	brandingErrors,
	heldLegalFields,
} from "../branding-section";
import { PRIVACY_POLICY_TEMPLATE } from "../legal-templates";

const VALUES: BrandingValues = {
	siteName: "",
	logoUrl: "",
	faviconUrl: "",
	footerBrandingEnabled: true,
	footerBrandingText: "",
	footerBrandingLink: "",
	ppMode: "text",
	ppUrl: "",
	ppText: "",
	tosMode: "text",
	tosUrl: "",
	tosText: "",
};

const onChange = vi.fn();

function Section(start: Partial<BrandingValues>) {
	const [values, setValues] = useState({ ...VALUES, ...start });
	return (
		<BrandingSection
			values={values}
			saved={VALUES}
			profileName="Account"
			errors={brandingErrors(values)}
			onChange={(patch) => {
				onChange(patch);
				setValues((prev) => ({ ...prev, ...patch }));
			}}
		/>
	);
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Privacy policy text" });
const useTemplate = () => screen.getByRole("button", { name: "Use the privacy policy template" });
const describedBy = (element: HTMLElement) =>
	(element.getAttribute("aria-describedby") ?? "")
		.split(" ")
		.map((id) => document.getElementById(id)?.textContent ?? `missing ${id}`)
		.join(" ");
const press = (element: HTMLElement) =>
	act(async () => {
		element.focus();
		fireEvent.click(element);
	});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("site name and footer", () => {
	it("shows the new year in the footer text at New Year", () => {
		vi.useFakeTimers({ now: new Date(2026, 11, 31, 23, 59, 50) });
		try {
			render(<Section footerBrandingText="{{year}} LinkDen" />);
			expect(screen.getByText("2026 LinkDen")).toBeTruthy();
			act(() => void vi.advanceTimersByTime(11_000));
			expect(screen.getByText("2027 LinkDen")).toBeTruthy();
		} finally {
			vi.useRealTimers();
		}
	});

	it("shows how the footer text comes out, and hides both fields with the footer off", () => {
		render(<Section footerBrandingText="{{name}} on LinkDen" />);
		expect(screen.getByText("Account on LinkDen")).toBeTruthy();
		expect(describedBy(screen.getByLabelText("Footer text"))).toContain(
			"You can use {{year}} for the year, {{copyright}} for © and {{name}} for your name.",
		);
		fireEvent.click(screen.getByRole("switch", { name: "Show footer" }));
		expect(screen.queryByLabelText("Footer text")).toBeNull();
		expect(screen.queryByLabelText("Footer link")).toBeNull();
	});

	it("shows the footer line that a blank field gives", () => {
		render(<Section />);
		const footer = screen.getByLabelText("Footer text");
		expect(describedBy(footer)).toContain(
			`Leave blank to show this line: ${DEFAULT_BRANDING_TEXT} You can use`,
		);
		expect(footer.hasAttribute("placeholder")).toBe(false);
	});

	it("adds https:// when the footer link is left", () => {
		render(<Section footerBrandingLink="example.com" />);
		fireEvent.blur(screen.getByLabelText("Footer link"));
		expect(onChange).toHaveBeenCalledWith({ footerBrandingLink: "https://example.com" });
	});
});

describe("privacy policy and terms", () => {
	it("the notice always shows and names both buttons", () => {
		const { unmount } = render(<Section />);
		const notice = screen.getByText(/^You run this site/);
		expect(notice.textContent).toContain("LinkDen doesn't give legal advice");
		for (const name of ["Use the privacy policy template", "Use the terms template"]) {
			const button = screen.getByRole("button", { name });
			expect(describedBy(button)).toContain(notice.textContent);
			// Large text on a small phone: the label wraps, so the word that tells them apart stays in view.
			for (const wraps of ["whitespace-normal", "max-w-full", "h-auto"]) {
				expect(button.classList).toContain(wraps);
			}
			expect(button.classList).not.toContain("whitespace-nowrap");
		}
		unmount();
		render(<Section ppMode="url" tosMode="url" />);
		expect(screen.getByText(/^You run this site/)).toBeTruthy();
	});

	it("starts a legal text at six lines and lets it grow", () => {
		render(<Section />);
		expect(box().getAttribute("rows")).toBe("6");
		// Not only from md: up. A narrow window with a mouse, or a laptop at 200% zoom, grows too.
		for (const grows of [
			"pointer-fine:field-sizing-content",
			"pointer-fine:max-h-128",
			"pointer-fine:min-h-[calc(6lh+1.125rem)]",
			"md:pointer-fine:min-h-[calc(6lh+1.125rem)]",
		]) {
			expect(box().classList).toContain(grows);
		}
		expect(box().classList).not.toContain("md:pointer-fine:min-h-20");
	});

	it("fills an empty box at once and focuses it", async () => {
		render(<Section ppText="  " />);
		await press(useTemplate());
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(box().value).toBe(PRIVACY_POLICY_TEMPLATE);
		expect(document.activeElement).toBe(box());
		expect(box().selectionStart).toBe(0);
		expect(box().selectionEnd).toBe(0);
	});

	it("asks before replacing typed text", async () => {
		render(<Section ppText="My own words" />);
		await press(useTemplate());
		const dialog = screen.getByRole("alertdialog", { name: "Replace your privacy policy text?" });
		fireEvent.click(within(dialog).getByRole("button", { name: "Keep my text" }));
		await waitFor(() => expect(document.activeElement).toBe(useTemplate()));
		expect(onChange).not.toHaveBeenCalled();
		expect(box().value).toBe("My own words");

		await press(useTemplate());
		fireEvent.click(await screen.findByRole("button", { name: "Replace text" }));
		await waitFor(() => expect(document.activeElement).toBe(box()));
		expect(onChange).toHaveBeenCalledWith({ ppText: PRIVACY_POLICY_TEMPLATE });
		expect(box().selectionStart).toBe(0);
	});

	it("does nothing when the box already holds the template", async () => {
		render(<Section ppText={PRIVACY_POLICY_TEMPLATE} />);
		await press(useTemplate());
		expect(onChange).not.toHaveBeenCalled();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("counts parts to finish, singular and plural, and hides at 0", () => {
		render(<Section ppText="[Add your name] and [Add your country]" />);
		expect(screen.getByText("2 parts in square brackets to finish")).toBeTruthy();
		fireEvent.change(box(), { target: { value: "Account and [Add your country]" } });
		expect(screen.getByText("1 part in square brackets to finish")).toBeTruthy();
		fireEvent.change(box(), { target: { value: "Account, see [1]" } });
		expect(screen.queryByText(/to finish$/)).toBeNull();
		expect(
			screen.getByText("This text still has square brackets. Visitors will see them."),
		).toBeTruthy();
		fireEvent.change(box(), { target: { value: "Account" } });
		expect(screen.queryByText(/square brackets/)).toBeNull();
		// It is a warning, so it never counts as a field to fix.
		expect(box().getAttribute("aria-invalid")).toBeNull();
	});

	it("the box is described by the hint, the count and the instructions", () => {
		render(<Section ppText="[Add your name]" />);
		const hint = "Read all of it and change what isn't true for your page.";
		expect(describedBy(box())).toMatch(
			new RegExp(`^${hint} 1 part in square brackets to finish Replace each part`),
		);
		fireEvent.change(box(), { target: { value: "Account" } });
		expect(describedBy(box())).toBe(hint);
	});

	it("shows no button or alert in Link mode", () => {
		render(<Section ppMode="url" tosMode="url" ppText="[Add your name]" />);
		expect(screen.queryByRole("button", { name: /template/ })).toBeNull();
		expect(screen.queryByText(/to finish$/)).toBeNull();
		expect(screen.getByLabelText("Link to your privacy policy")).toBeTruthy();
		expect(screen.getByLabelText("Link to your terms")).toBeTruthy();
	});

	it("keeps both when the choice changes, by keyboard as well", () => {
		render(<Section ppMode="url" ppUrl="https://example.com/privacy" ppText="My words" />);
		const choice = screen.getByRole("radiogroup", { name: "Privacy policy" });
		fireEvent.click(within(choice).getByRole("radio", { name: "Your own text" }));
		expect(box().value).toBe("My words");
		fireEvent.click(within(choice).getByRole("radio", { name: "Link" }));
		expect(screen.getByLabelText<HTMLInputElement>("Link to your privacy policy").value).toBe(
			"https://example.com/privacy",
		);
	});

	it("counts an emoji as two, as the server does before it cuts off the end", () => {
		const emoji = {
			...VALUES,
			siteName: "🐺".repeat(26),
			footerBrandingEnabled: true,
			footerBrandingText: "🐺".repeat(51),
		};
		expect(brandingErrors(emoji)).toEqual({
			siteName: "Shorten this to 50 characters or fewer.",
			footerBrandingText: "Shorten this to 100 characters or fewer.",
		});
	});

	it("refuses a login in a new address, not in the one already saved", () => {
		const login = {
			...VALUES,
			ppMode: "url" as const,
			ppUrl: "https://ada:secret@example.com/p",
		};
		expect(brandingErrors(login)).toEqual({
			ppUrl: "Take out the part before the @ in this link.",
		});
		expect(brandingErrors(login, login)).toEqual({});
		const unused = { ...login, ppMode: "text" as const };
		expect(heldLegalFields(unused)).toEqual(["ppUrl"]);
		expect(heldLegalFields(unused, login)).toEqual([]);
	});

	it("sets the footer placeholders in the code font", () => {
		render(<Section />);
		for (const name of ["{{year}}", "{{copyright}}", "{{name}}"]) {
			expect(screen.getByText(name).classList).toContain("font-mono");
			expect(screen.getByText(name).classList).toContain("bg-muted");
		}
	});

	it("only checks the choice in use", () => {
		const bad = { ...VALUES, ppUrl: "not a link", ppText: "a".repeat(20_001) };
		expect(brandingErrors(bad)).toEqual({
			ppText: "Shorten this to 20,000 characters or fewer.",
		});
		expect(brandingErrors({ ...bad, ppMode: "url" })).toEqual({
			ppUrl: "Enter a web address, like https://example.com",
		});
	});
});
