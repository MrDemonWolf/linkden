"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useId, useSyncExternalStore } from "react";

const options = [
	["light", "Light", Sun],
	["dark", "Dark", Moon],
	["system", "Match device", Monitor],
] as const;

/** The key next-themes uses, inside the Fumadocs provider. */
const KEY = "theme";

/**
 * A choice the browser refused to store. Every switch on the page reads it. It counts until
 * another tab stores a different one.
 */
let unsaved: string | undefined;

function subscribe(onChange: () => void) {
	const onStorage = (event: StorageEvent) => {
		// next-themes ignores other keys too, so the switch and the page stay in step.
		if (event.key !== KEY) return;
		if (event.newValue !== unsaved) unsaved = undefined;
		onChange();
	};
	window.addEventListener("storage", onStorage);
	return () => window.removeEventListener("storage", onStorage);
}

function stored(): string {
	if (unsaved) return unsaved;
	try {
		return localStorage.getItem(KEY) ?? "system";
	} catch {
		return "system";
	}
}

function choose(value: string) {
	try {
		localStorage.setItem(KEY, value);
		unsaved = undefined;
	} catch {
		unsaved = value;
		// Private windows may refuse storage. The page still changes, it just isn't remembered.
	}
	// next-themes follows this event to stay in step with other tabs. Fumadocs does not hand on
	// its `useTheme`, so this tells it about a change in the same tab.
	window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: value }));
}

/** Three radio buttons. Fumadocs' own switch does not say which one is on. */
export function ThemeSwitch() {
	const name = useId();
	const current = useSyncExternalStore(subscribe, stored, () => null);
	return (
		<fieldset className="ld-theme-switch" data-ld-needs-js="">
			<legend className="sr-only">Site theme</legend>
			{options.map(([value, label, Icon]) => (
				<label key={value} title={label}>
					<input
						type="radio"
						name={name}
						value={value}
						checked={current === value}
						onChange={() => choose(value)}
					/>
					<Icon aria-hidden="true" />
					<span className="sr-only">{label}</span>
				</label>
			))}
		</fieldset>
	);
}
