import "@testing-library/jest-dom/vitest";
import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CaptchaSection, type CaptchaState } from "../captcha-section";

const changed = vi.fn();
function Host({ start }: { start: CaptchaState }) {
	const [state, setState] = useState(start);
	return (
		<CaptchaSection
			state={state}
			saved={start}
			errors={{}}
			touch={() => {}}
			onChange={(patch) => {
				changed(patch);
				setState({ ...state, ...patch });
			}}
		/>
	);
}
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});
const secret = () => screen.getByLabelText("Secret key");

describe("CaptchaSection", () => {
	it.each([SECRET_MASK, "typed"])("keeps the secret %s when only spaces are put in", (value) => {
		render(
			<Host
				start={{ captchaProvider: "turnstile", captchaSiteKey: "0x4", captchaSecretKey: value }}
			/>,
		);
		fireEvent.change(secret(), { target: { value: "   " } });
		expect(secret()).toHaveValue(value);
		expect(changed).not.toHaveBeenCalled();
		// Deleting the text is a choice of the person.
		fireEvent.change(secret(), { target: { value: "" } });
		expect(changed).toHaveBeenCalledWith({ captchaSecretKey: "" });
	});

	it("explains the two keys, and hides them while there is no service", () => {
		render(<Host start={{ captchaProvider: "none", captchaSiteKey: "", captchaSecretKey: "" }} />);
		expect(screen.getByRole("combobox", { name: "Service" })).toHaveAccessibleDescription(
			"A CAPTCHA is a quick check for visitors before they send a message. Get the site key and the secret key for the same site from the service you pick.",
		);
		expect(screen.queryByLabelText("Site key")).toBeNull();
		expect(screen.queryByLabelText("Secret key")).toBeNull();
	});

	it.each([
		["turnstile", "Cloudflare Turnstile", "https://dash.cloudflare.com/?to=/:account/turnstile"],
		["recaptcha", "Google reCAPTCHA", "https://www.google.com/recaptcha/admin"],
		["hcaptcha", "hCaptcha", "https://dashboard.hcaptcha.com/sites"],
	])("links to where %s shows its keys", (captchaProvider, name, href) => {
		render(<Host start={{ captchaProvider, captchaSiteKey: "", captchaSecretKey: "" }} />);
		const link = screen.getByRole("link", {
			name: new RegExp(`^Get keys from ${name} ?\\(opens in a new tab\\)$`),
		});
		expect(link).toHaveAttribute("href", href);
		expect(link).toHaveClass("py-1.25", "pointer-coarse:py-3.75");
		expect(link).not.toHaveClass("pointer-coarse:inline-flex");
	});

	it("shows only a mask for a saved secret, and never makes it part of a new one", () => {
		render(
			<Host
				start={{
					captchaProvider: "turnstile",
					captchaSiteKey: "0x4AAA",
					captchaSecretKey: SECRET_MASK,
				}}
			/>,
		);
		expect(secret()).toHaveValue(SECRET_MASK);
		expect(secret()).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
		expect(secret()).toHaveAttribute("autocomplete", "new-password");
		expect(secret()).toHaveAttribute("spellcheck", "false");
		fireEvent.change(secret(), { target: { value: `${SECRET_MASK}new-secret` } });
		expect(changed).toHaveBeenCalledWith({ captchaSecretKey: "new-secret" });
		expect(secret()).toHaveValue("new-secret");
		expect(secret()).not.toHaveAccessibleDescription();
	});
});
