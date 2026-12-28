import { afterEach, describe, expect, it, vi } from "vitest";
import { focusFirstInvalid } from "../focus-first-invalid";

const show = (html: string) => {
	document.body.innerHTML = html;
};
const focused = () => document.activeElement?.id;

afterEach(() => {
	document.body.replaceChildren();
});

describe("focusFirstInvalid", () => {
	it("goes to the first invalid field in page order", () => {
		show('<input id="a"><input id="b" aria-invalid="true"><input id="c" aria-invalid="true">');
		expect(focusFirstInvalid()).toBe(true);
		expect(focused()).toBe("b");
	});

	it.each(["id", "name", "data-field"])("finds the field a name points at by %s", (attribute) => {
		show(
			`<input id="first" aria-invalid="true"><input class="x" ${attribute}="url" aria-invalid="true">`,
		);
		focusFirstInvalid(document, "url");
		expect(document.activeElement?.className).toBe("x");
	});

	it("skips fields in a closed group and a control's own hidden input", () => {
		show(
			'<div inert><input id="a" aria-invalid="true"></div>' +
				'<input id="b" aria-hidden="true" aria-invalid="true">' +
				'<div hidden><input id="c" aria-invalid="true"></div><input id="d" aria-invalid="true">',
		);
		focusFirstInvalid();
		expect(focused()).toBe("d");
	});

	it("goes to the checked radio of a group, else the first", () => {
		const group = (checked: string) =>
			`<div role="radiogroup" id="g" aria-invalid="true"><button role="radio" id="r1" aria-checked="false"></button><button role="radio" id="r2" aria-checked="${checked}"></button></div>`;
		show(group("true"));
		focusFirstInvalid(document, "g");
		expect(focused()).toBe("r2");
		show(group("false"));
		focusFirstInvalid(document, "g");
		expect(focused()).toBe("r1");
	});

	it("skips a disabled field, also when named", () => {
		show(
			'<input id="a" name="url" disabled aria-invalid="true">' +
				'<fieldset disabled><input id="x" aria-invalid="true"></fieldset>' +
				'<input id="b" aria-invalid="true">',
		);
		expect(focusFirstInvalid(document, "url")).toBe(true);
		expect(focused()).toBe("b");
	});

	it("goes into a wrapper", () => {
		show(
			'<div data-field="color" aria-invalid="true"><button disabled id="a"></button><input id="b"></div>',
		);
		expect(focusFirstInvalid(document, "color")).toBe(true);
		expect(focused()).toBe("b");
	});

	it("skips a disabled checked radio", () => {
		show(
			'<div role="radiogroup" id="g" aria-invalid="true"><button role="radio" id="r1" aria-checked="true" disabled></button><button role="radio" id="r2" aria-checked="false"></button></div>',
		);
		expect(focusFirstInvalid(document, "g")).toBe(true);
		expect(focused()).toBe("r2");
	});

	it("skips a disabled kit control, which is a span, but not a busy button", () => {
		const off = 'aria-disabled="true" data-disabled="" tabindex="-1"';
		show(
			`<span role="switch" id="s" data-field="on" aria-invalid="true" ${off}></span>` +
				'<input id="b" aria-invalid="true">',
		);
		expect(focusFirstInvalid(document, "on")).toBe(true);
		expect(focused()).toBe("b");
		show(
			`<div role="radiogroup" id="g" aria-invalid="true"><span role="radio" id="r1" aria-checked="true" ${off}></span><span role="radio" id="r2" aria-checked="false" tabindex="0"></span></div>`,
		);
		expect(focusFirstInvalid(document, "g")).toBe(true);
		expect(focused()).toBe("r2");
		show(
			'<button id="u" aria-disabled="true" data-disabled="" tabindex="0" aria-invalid="true"></button>',
		);
		expect(focusFirstInvalid(document, "u")).toBe(true);
		expect(focused()).toBe("u");
	});

	it("brings the field into view, also when it already had focus", () => {
		show('<input id="a" aria-invalid="true">');
		const field = document.getElementById("a") as HTMLElement;
		field.scrollIntoView = vi.fn();
		field.focus();
		expect(focusFirstInvalid()).toBe(true);
		expect(field.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
	});

	it("says false when nothing takes focus", () => {
		show('<p id="g" aria-invalid="true">x</p>');
		expect(focusFirstInvalid(document, "g")).toBe(false);
	});

	it("never leaves the root, and says when there is nothing to focus", () => {
		show('<form></form><input id="outside" name="url" aria-invalid="true">');
		const form = document.querySelector("form") as HTMLFormElement;
		expect(focusFirstInvalid(form, "url")).toBe(false);
		expect(document.activeElement).toBe(document.body);
	});
});
