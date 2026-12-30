"use client";

import { CopyValue } from "@/components/admin/connections/copy-value";

/** The way back in without email. */
export function ResetCommand({
	disablesTwoFactor = false,
}: {
	/** For someone who has lost the backup codes too. */
	disablesTwoFactor?: boolean;
}) {
	const code = "font-mono text-foreground";
	const command = `bun reset:password -- --email you@example.com${disablesTwoFactor ? " --disable-2fa" : ""}`;
	return (
		<>
			{/* With enlarged text the button goes under the command. */}
			<div className="my-3 flex flex-wrap items-start gap-2">
				<pre className="min-w-0 flex-1 basis-40 rounded-md border border-border bg-muted px-3 py-2 text-helper wrap-anywhere whitespace-pre-wrap">
					<code className={code}>{command}</code>
				</pre>
				<CopyValue name="command" value={command} />
			</div>
			<p>
				For your live site, add <code className={code}>--remote --db</code> and the name of its
				database, usually <code className={code}>linkden-db</code>.
			</p>
		</>
	);
}
