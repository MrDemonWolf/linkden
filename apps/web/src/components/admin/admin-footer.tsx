import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** One quiet line. On a phone it ends above the tab bar. */
export function AdminFooter({ brandingEnabled }: { brandingEnabled: boolean }) {
	const version = process.env.NEXT_PUBLIC_APP_VERSION;
	return (
		<footer className="mt-auto border-t border-border px-4 pb-[calc(3.5rem+env(safe-area-inset-bottom)+1rem)] sm:px-6 md:pb-0 lg:px-8">
			<div className="flex min-h-11 flex-wrap items-center gap-x-3 text-helper text-muted-foreground">
				{brandingEnabled && (
					<a
						href="https://github.com/MrDemonWolf/linkden"
						target="_blank"
						rel="noopener noreferrer"
						className="inline-flex min-h-11 items-center gap-1 rounded-sm underline-offset-4 focus-ring-inset hover:text-foreground hover:underline"
					>
						Powered by LinkDen
						<ArrowUpRight className="size-3.5" aria-hidden="true" />
						<span className="sr-only"> (opens in new tab)</span>
					</a>
				)}
				{version && <span>Version {version}</span>}
				{process.env.NODE_ENV === "development" && <Badge>Development</Badge>}
			</div>
		</footer>
	);
}
