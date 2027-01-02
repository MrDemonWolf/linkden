"use client";

import { useRef } from "react";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** Asked when a field edited here was saved somewhere else meanwhile. Nothing has been written yet. */
export function BlockConflictDialog({
	open,
	fields = [],
	replacesLinks = false,
	onKeepEditing,
	onUseOther,
	onSaveMine,
}: {
	open: boolean;
	/** Names of the fields changed in both places. */
	fields?: string[];
	/** "Save my version" replaces the other list of links as a whole. */
	replacesLinks?: boolean;
	/** Also Escape. */
	onKeepEditing: () => void;
	onUseOther: () => void;
	/** Sends only the fields edited here, over the newest values. */
	onSaveMine: () => void;
}) {
	const keep = useRef<HTMLButtonElement>(null);
	return (
		<AlertDialog open={open} onOpenChange={(next) => !next && onKeepEditing()}>
			{/* Wide enough for the three buttons in one row. */}
			<AlertDialogContent initialFocus={keep} className="sm:max-w-lg">
				<AlertDialogHeader>
					<AlertDialogTitle>This block changed somewhere else</AlertDialogTitle>
					<AlertDialogDescription render={<div className="space-y-2" />}>
						<p>
							{
								'It was saved in another tab or on another device after you opened it. Your changes are still here. "Keep editing" changes nothing, and the next save asks again.'
							}
						</p>
						{fields.length > 0 && <p>Changed in both places: {fields.join(", ")}.</p>}
						<p>
							"Use the other version" drops your changes. You can undo that until your next edit or
							save.
						</p>
						<p>
							{replacesLinks
								? '"Save my version" replaces only what you changed here, but your whole list of links counts as one change. Links added or changed in the other version are lost, and links removed there come back.'
								: '"Save my version" replaces only what you changed here.'}
						</p>
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter className="sm:flex-wrap">
					<AlertDialogCancel ref={keep}>Keep editing</AlertDialogCancel>
					<Button variant="outline" onClick={onUseOther}>
						Use the other version
					</Button>
					<AlertDialogAction onClick={onSaveMine}>Save my version</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
