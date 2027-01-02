"use client";

import { ClipboardPaste, Upload } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { SettingList } from "@/components/ui/form-field";
import { requestDiscard } from "@/hooks/use-unsaved-changes";
import { useWaitReason, WRAPS } from "./data-section";
import { LinkStackImportWizard } from "./linkstack-import-wizard";
import { PasteLinksDialog } from "./paste-links-dialog";

/** Opens the two imports. `onImportComplete` runs once the answer of one is in. */
export function MigrationSection({ onImportComplete }: { onImportComplete: () => void }) {
	const [opened, setOpened] = useState<"paste" | "linkstack" | null>(null);
	const dialog = (name: "paste" | "linkstack") => ({
		open: opened === name,
		onOpenChange: (open: boolean) => setOpened(open ? name : null),
		onImportComplete,
	});

	return (
		<>
			<SettingList>
				<ImportRow
					title="Linktree, Beacons or Stan Store"
					text="Copy your links there and paste them here. You check the list before anything changes."
					onOpen={() => setOpened("paste")}
				>
					<ClipboardPaste aria-hidden="true" />
					Paste your links…
				</ImportRow>
				<ImportRow
					title="LinkStack"
					text="Bring over your links, name, bio and theme from a file. Your name, bio and theme are replaced only if you choose that."
					onOpen={() => setOpened("linkstack")}
				>
					<Upload aria-hidden="true" />
					Choose a LinkStack file…
				</ImportRow>
			</SettingList>
			<PasteLinksDialog {...dialog("paste")} />
			<LinkStackImportWizard {...dialog("linkstack")} />
		</>
	);
}

function ImportRow({
	title,
	text,
	onOpen,
	children,
}: {
	title: string;
	text: string;
	onOpen: () => void;
	children: React.ReactNode;
}) {
	const waitReason = useWaitReason("import");
	const reasonId = useId();
	return (
		<div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
			<div className="min-w-0 space-y-1">
				<h3 className="text-ui font-medium">{title}</h3>
				<p className="text-helper text-muted-foreground">{text}</p>
				{waitReason && (
					<p id={reasonId} className="text-helper">
						{waitReason}
					</p>
				)}
			</div>
			<Button
				variant="outline"
				className={WRAPS}
				disabled={waitReason !== null}
				focusableWhenDisabled={waitReason !== null}
				aria-describedby={waitReason ? reasonId : undefined}
				onClick={async () => {
					if (await requestDiscard()) onOpen();
				}}
			>
				{children}
			</Button>
		</div>
	);
}
