"use client";

import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { Input, type InputProps } from "@/components/ui/input";

/**
 * Next value of a secret field that may still hold the server's mask. The mask
 * stands for "saved, unchanged"; once the admin edits it, the mask itself must
 * never become part of the value. Pasting at the end of the hidden dots used
 * to save `••••••re_live…`, a key no provider accepts.
 */
export function editMaskedSecret(prev: string, next: string): string {
	if (prev !== SECRET_MASK) return next;
	// Typed or pasted around the mask: keep only what was entered.
	if (next.includes(SECRET_MASK)) return next.replace(SECRET_MASK, "");
	// Typed into, or deleted part of, the mask: drop what is left of it.
	return next.replaceAll(SECRET_MASK[0] ?? "", "");
}

/** The `FormField` hint for a secret: what to do with one that is already saved, else `empty`. */
export function secretHint(value: string, empty?: string): string | undefined {
	return value === SECRET_MASK ? "Saved. Paste a new key to replace it." : empty;
}

type SecretInputProps = Omit<InputProps, "value" | "onChange"> & {
	value: string;
	onValueChange: (value: string) => void;
};

/**
 * Input for a write-only secret (API key, CAPTCHA secret). The server returns a
 * saved secret as SECRET_MASK and ignores the mask on save; this keeps any edit
 * from saving the mask glued to a new value. No key has a space at its ends, and one
 * that came along with a paste would be saved as part of it. Spaces alone, pasted, dropped
 * or typed, change nothing: only deleting the text or a Remove button empties the field.
 * Put it in a `FormField` with `secretHint` as the hint.
 */
export function SecretInput({ value, onValueChange, onFocus, type, ...props }: SecretInputProps) {
	return (
		<Input
			{...props}
			type={type}
			value={value}
			autoComplete={type === "password" ? "new-password" : "off"}
			autoCapitalize="none"
			spellCheck={false}
			onFocus={(event) => {
				// Selecting the mask makes the next keystroke or paste replace it.
				if (event.currentTarget.value === SECRET_MASK) event.currentTarget.select();
				onFocus?.(event);
			}}
			onChange={(event) => {
				const entry = editMaskedSecret(value, event.target.value);
				// React puts the old value back in the field.
				if (entry && !entry.trim()) return;
				onValueChange(entry.trim());
			}}
		/>
	);
}
