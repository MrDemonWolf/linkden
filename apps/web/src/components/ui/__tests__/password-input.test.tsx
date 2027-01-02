import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PasswordInput } from "../password-input";

afterEach(cleanup);

function setup() {
	render(
		<form aria-label="Sign in" onSubmit={(event) => event.preventDefault()}>
			<label htmlFor="password">Password</label>
			<PasswordInput
				id="password"
				name="password"
				autoComplete="current-password"
				defaultValue="hunter2hunter2"
				aria-invalid
				aria-describedby="password-error"
			/>
			<p id="password-error">Wrong password.</p>
		</form>,
	);
	return {
		input: screen.getByLabelText("Password", { selector: "input" }) as HTMLInputElement,
		toggle: screen.getByRole("button", { name: "Show password" }),
	};
}

it("shows and hides what was typed without losing it", () => {
	const { input, toggle } = setup();
	expect(input.type).toBe("password");
	expect(toggle.getAttribute("aria-pressed")).toBe("false");
	fireEvent.click(toggle);
	expect(input.type).toBe("text");
	expect(input.value).toBe("hunter2hunter2");
	expect(toggle.getAttribute("aria-pressed")).toBe("true");
	// The name stays: "Hide password, pressed" would say the opposite.
	expect(screen.getByRole("button", { name: "Show password" })).toBe(toggle);
	fireEvent.click(toggle);
	expect(input.type).toBe("password");
});

it("hides the password again when the form is sent, and the toggle does not send it", () => {
	const { input, toggle } = setup();
	expect(toggle.getAttribute("type")).toBe("button");
	fireEvent.click(toggle);
	fireEvent.submit(screen.getByRole("form", { name: "Sign in" }));
	expect(input.type).toBe("password");
});

it("passes the field's own attributes to the input", () => {
	const { input } = setup();
	expect(input.autocomplete).toBe("current-password");
	expect(input.name).toBe("password");
	expect(input.getAttribute("aria-invalid")).toBe("true");
	expect(input.getAttribute("aria-describedby")).toBe("password-error");
	expect(input.getAttribute("spellcheck")).toBe("false");
});

it("must tell the password manager which password it is", () => {
	// @ts-expect-error "off" stops password managers, so it is refused.
	render(<PasswordInput aria-label="Password" autoComplete="off" />);
});

it("a press on the field's own frame lands in the field, a press on the toggle does not", () => {
	const { input, toggle } = setup();
	const frame = input.closest('[data-slot="input-group"]') as HTMLElement;
	fireEvent.click(toggle);
	expect(document.activeElement).not.toBe(input);
	fireEvent.click(frame);
	expect(document.activeElement).toBe(input);
});
