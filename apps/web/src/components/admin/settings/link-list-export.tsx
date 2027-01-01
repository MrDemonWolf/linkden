"use client";

import { useQuery } from "@tanstack/react-query";
import { Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { notify } from "@/lib/notify";
import { saveFile } from "@/lib/save-file";
import { trpc } from "@/utils/trpc";
import { WRAPS } from "./data-section";
import { linksAsCsv, linksAsText, linksOnPage } from "./link-list";

/** The page's links as text or as a CSV file, in the Backup card. */
export function LinkListExport() {
	// Loaded before the press: Safari refuses to copy after waiting for an answer.
	const { data, isPending, refetch } = useQuery({
		...trpc.blocks.list.queryOptions(),
		meta: { skipErrorToast: true },
	});

	const { canPublish } = useSaveEffect();

	/** The links to hand over, or null once the reason is said. */
	const ready = () => {
		if (!data) {
			void refetch();
			notify.error("Couldn't load your links. Try again.");
			return null;
		}
		const links = linksOnPage(data, new Date());
		if (links.length > 0) return links;
		notify.info("There are no links on your page yet.");
		return null;
	};

	return (
		<div className="space-y-3">
			<div className="space-y-1">
				<h3 className="text-ui font-medium">List of links</h3>
				<p id="link-list-hint" className="text-helper text-muted-foreground">
					The title and address of each link on your page, to take to another service or keep in a
					spreadsheet. Drafts, hidden blocks, blocks outside their schedule, social links, messages
					and settings are not in it. To restore LinkDen, use the backup.
					{canPublish && " The list includes saved changes you have not published yet."}
				</p>
			</div>
			<div className="flex flex-wrap gap-2">
				<Button
					variant="outline"
					className={WRAPS}
					loading={isPending}
					aria-describedby="link-list-hint"
					onClick={async () => {
						const links = ready();
						if (!links) return;
						try {
							await navigator.clipboard.writeText(linksAsText(links));
							notify.success(links.length === 1 ? "1 link copied" : `${links.length} links copied`);
						} catch {
							notify.error("Couldn't copy the links. Download the CSV file instead.");
						}
					}}
				>
					<Copy aria-hidden="true" />
					Copy links
				</Button>
				<Button
					variant="outline"
					className={WRAPS}
					loading={isPending}
					aria-describedby="link-list-hint"
					onClick={() => {
						const links = ready();
						if (!links) return;
						saveFile(
							new Blob([linksAsCsv(links)], { type: "text/csv;charset=utf-8" }),
							// The day on this device. Swedish writes dates as 2026-12-27.
							`linkden-links-${new Date().toLocaleDateString("sv-SE")}.csv`,
						);
						notify.success("CSV file downloaded");
					}}
				>
					<Download aria-hidden="true" />
					Download CSV
				</Button>
			</div>
		</div>
	);
}
