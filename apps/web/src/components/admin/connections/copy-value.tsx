"use client";

import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { notify } from "@/lib/notify";

/** Copies what stands beside it. `name` is the thing, such as "email address". */
export function CopyValue({ value, name }: { value: string; name: string }) {
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(value);
			notify.success(`${name.charAt(0).toUpperCase()}${name.slice(1)} copied`);
		} catch {
			notify.error(`Couldn't copy. Select the ${name} and copy it yourself.`);
		}
	};
	return (
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label={`Copy ${name}`}
			title={`Copy ${name}`}
			onClick={() => void copy()}
		>
			<Copy aria-hidden="true" />
		</Button>
	);
}
