let isPressed = false;
const waiting = new Set<() => void>();

function endPress() {
	isPressed = false;
	for (const run of waiting) {
		waiting.delete(run);
		run();
	}
}

if (typeof window !== "undefined") {
	window.addEventListener(
		"mousedown",
		() => {
			endPress();
			isPressed = true;
		},
		true,
	);
	window.addEventListener("mouseup", endPress, true);
	// The release can stay away: after a drag, over a disabled button or in a native menu.
	// A key that repeats was down before, like Ctrl held for a Ctrl+click, and ends nothing.
	window.addEventListener("keydown", (event) => event.repeat || endPress(), true);
	window.addEventListener("mousemove", (event) => event.buttons === 0 && endPress(), true);
}

/**
 * Runs `run` at once, or when the mouse press in progress ends. What moves the page
 * during a press moves the pressed control away from the release, and the click is lost.
 * Returns a function that drops a `run` that still waits.
 */
export function afterPress(run: () => void) {
	if (isPressed) waiting.add(run);
	else run();
	return () => {
		waiting.delete(run);
	};
}
