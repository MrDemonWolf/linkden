const RADIO = '[role="radio"], input[type="radio"]';
const CHECKED = '[role="radio"][aria-checked="true"], input[type="radio"]:checked';
const CONTROL = "input, textarea, select, button, a[href], [tabindex], [contenteditable]";

/** On screen and usable: not disabled, in a closed group or hidden tab, or a control's own hidden input. */
function canFocus(element: Element): element is HTMLElement {
	if (!(element instanceof HTMLElement) || element.closest("[inert], [hidden]")) return false;
	if (element.getAttribute("aria-hidden") === "true" || element.matches('input[type="hidden"]')) {
		return false;
	}
	// The kit's switch, checkbox and tiles are spans, which `:disabled` never matches. A busy
	// button is `aria-disabled` too, but keeps its place in the tab order and takes focus.
	if (element.matches(':disabled, [aria-disabled="true"][tabindex="-1"]')) return false;
	// jsdom has no checkVisibility.
	return element.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

const isNamed = (element: Element, name: string) =>
	element.id === name ||
	element.getAttribute("name") === name ||
	element.getAttribute("data-field") === name;

/** What takes focus for a field: a group's checked or first radio, or the first control in a wrapper. */
function controlOf(field: HTMLElement): HTMLElement | undefined {
	if (field.matches('[role="radiogroup"], fieldset')) {
		const radios = [...field.querySelectorAll(RADIO)].filter(canFocus);
		if (radios.length > 0) return radios.find((radio) => radio.matches(CHECKED)) ?? radios[0];
	}
	if (field.matches(CONTROL)) return field;
	return [...field.querySelectorAll(CONTROL)].find(canFocus);
}

/**
 * Moves focus to the field called `name` (its `id`, `name` or `data-field`), else
 * to the first invalid field in page order. A radio group gets it on its checked
 * or first radio. Skips what can't take focus. Returns false when nothing took it.
 */
export function focusFirstInvalid(
	root: ParentNode | HTMLElement = document,
	name?: string,
): boolean {
	const invalid = [...root.querySelectorAll('[aria-invalid="true"]')].filter(canFocus);
	const named =
		name === undefined
			? []
			: [...invalid, ...root.querySelectorAll("[id], [name], [data-field]")].filter(
					(element): element is HTMLElement => isNamed(element, name) && canFocus(element),
				);
	for (const field of [...named, ...invalid]) {
		const control = controlOf(field);
		control?.focus();
		if (control && document.activeElement === control) {
			// `focus` scrolls nothing when the field already had it, but the save bar may have
			// grown over it. Its scroll margin keeps it clear of the bar.
			control.scrollIntoView?.({ block: "nearest" });
			return true;
		}
	}
	return false;
}
