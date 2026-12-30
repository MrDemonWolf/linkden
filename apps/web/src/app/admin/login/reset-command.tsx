"use client";

import { env } from "@linkden/env/web";
import { CopyValue } from "@/components/admin/connections/copy-value";
import { localHttpUrl } from "@/lib/local-development";

/** The way back in without email. */
export function ResetCommand({
	disablesTwoFactor = false,
}: {
	/** For someone who has lost the backup codes too. */
	disablesTwoFactor?: boolean;
}) {
	const chip = "rounded-sm bg-muted px-1 font-mono text-foreground";
	// Without --remote the script changes the databases on this computer, not the live one.
	const isLocal = localHttpUrl(env.NEXT_PUBLIC_SITE_URL) !== null;
	const command = `bun reset:password -- --email you@example.com${disablesTwoFactor ? " --disable-2fa" : ""}${isLocal ? "" : " --remote --db linkden-db"}`;
	return (
		<>
			{/* With enlarged text the button goes under the command. */}
			<div className="my-3 flex flex-wrap items-start gap-2">
				<pre className="min-w-0 flex-1 basis-40 rounded-md border border-border bg-muted px-3 py-2 text-helper wrap-anywhere whitespace-pre-wrap">
					<code className="font-mono text-foreground">{command}</code>
				</pre>
				<CopyValue name="command" value={command} />
			</div>
			{isLocal ? (
				<p>
					For your live site, add <code className={chip}>--remote --db</code> and the name of its
					database, usually <code className={chip}>linkden-db</code>.
				</p>
			) : (
				<p>
					If your site's database has another name, change <code className={chip}>linkden-db</code>{" "}
					to that name.
				</p>
			)}
		</>
	);
}
