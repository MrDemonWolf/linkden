"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { requestDiscard } from "@/hooks/use-unsaved-changes";
import { useWaitReason, WRAPS } from "./data-section";
import { LinkStackImportWizard } from "./linkstack-import-wizard";

/** Opens the LinkStack import. `onImportComplete` runs once its answer is in. */
export function MigrationSection({ onImportComplete }: { onImportComplete: () => void }) {
	const [isOpen, setIsOpen] = useState(false);
	const waitReason = useWaitReason("import");
	const reasonId = useId();

	return (
		<div className="space-y-4">
			<p className="text-helper text-muted-foreground">
				Bring over your links, name, bio and theme. Links are added to your page. Your name, bio and
				theme are replaced only if you choose that.
			</p>
			<Button
				variant="outline"
				className={WRAPS}
				disabled={waitReason !== null}
				focusableWhenDisabled={waitReason !== null}
				aria-describedby={waitReason ? reasonId : undefined}
				onClick={async () => {
					if (await requestDiscard()) setIsOpen(true);
				}}
			>
				Choose a LinkStack file…
			</Button>
			{waitReason && (
				<p id={reasonId} className="text-helper">
					{waitReason}
				</p>
			)}
			<LinkStackImportWizard
				open={isOpen}
				onOpenChange={setIsOpen}
				onImportComplete={onImportComplete}
			/>
		</div>
	);
}
