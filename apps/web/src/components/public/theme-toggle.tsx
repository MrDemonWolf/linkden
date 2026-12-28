import { glassStyle, modePair } from "./page-colors";

function ModeIcon({ d }: { d: string }) {
	return (
		<svg
			className="h-5 w-5"
			fill="none"
			viewBox="0 0 24 24"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d={d} />
		</svg>
	);
}

/**
 * Light and dark switch: a 44px glass circle. ColorModeScript answers the
 * press, so it works before the page's other scripts load. Both icons and both
 * names are here and CSS shows one: a hidden span is no part of the name.
 */
export function ThemeToggle() {
	return (
		<button
			type="button"
			data-ld-mode-toggle=""
			data-ld-needs-js=""
			className="inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
			style={glassStyle()}
		>
			<span style={{ display: modePair("inline-flex", "none") }}>
				<ModeIcon d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
				<span className="sr-only">Switch to dark mode</span>
			</span>
			<span style={{ display: modePair("none", "inline-flex") }}>
				<ModeIcon d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
				<span className="sr-only">Switch to light mode</span>
			</span>
		</button>
	);
}
