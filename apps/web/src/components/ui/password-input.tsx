"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { InputProps } from "@/components/ui/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@/components/ui/input-group";

/** `Input` props without `type`. Tell the password manager which password it is: `off` is refused. */
type PasswordInputProps = Omit<InputProps, "type" | "autoComplete"> & {
	autoComplete: "current-password" | "new-password";
};

/**
 * A password field with a button that shows what was typed. The button keeps one
 * name and reports its state with `aria-pressed`: a name that changes as well
 * reads as "Hide password, pressed". Sending the form hides the password again.
 */
function PasswordInput({ className, size, disabled, ...props }: PasswordInputProps) {
	const [shown, setShown] = useState(false);
	const group = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const form = group.current?.querySelector("input")?.form;
		if (!form) return;
		const hide = () => setShown(false);
		form.addEventListener("submit", hide);
		return () => form.removeEventListener("submit", hide);
	}, []);

	return (
		<InputGroup ref={group} size={size} className={className}>
			<InputGroupInput
				autoCapitalize="none"
				spellCheck={false}
				disabled={disabled}
				{...props}
				type={shown ? "text" : "password"}
			/>
			<InputGroupAddon align="inline-end">
				<InputGroupButton
					size="icon-sm"
					aria-label="Show password"
					aria-pressed={shown}
					disabled={disabled}
					onClick={() => setShown((value) => !value)}
				>
					{shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
				</InputGroupButton>
			</InputGroupAddon>
		</InputGroup>
	);
}

export type { PasswordInputProps };
export { PasswordInput };
