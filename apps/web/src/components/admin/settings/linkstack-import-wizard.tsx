"use client";

import { Checkbox } from "@linkden/ui";
import { themePresets } from "@linkden/ui/themes";
import { MAX_BLOCKS } from "@linkden/validators/blocks";
import { isLinkStackExport } from "@linkden/validators/linkstack";
import { themePresetFromName } from "@linkden/validators/settings-registry";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmProgress } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	useBusyLock,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { notify } from "@/lib/notify";
import { trpc } from "@/utils/trpc";
import { dataWrite, FileButton } from "./data-section";
import {
	BIO_MAX,
	NAME_MAX,
	type PreparedLinkStackImport,
	prepareLinkStackImport,
} from "./linkstack-payload";
import { mutationErrorMessage } from "./mutation-error";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const WRONG_FILE = {
	tooLarge: "That file is over 10 MB. Choose a LinkStack export.",
	unreadable: "Couldn't read that file. Choose a LinkStack export that ends in .json.",
	notAnExport:
		"This isn't a LinkStack export. Choose the .json file you downloaded from LinkStack.",
	nothingInIt:
		"LinkDen can't use anything in this file. Choose a LinkStack export with web links, a name, a bio or a theme LinkDen has.",
	tooManyLinks: `This file has more than ${MAX_BLOCKS} links, the most a page can hold. Choose another file.`,
};

/** What a file holds that LinkDen can use. */
function contentsOf(file: PreparedLinkStackImport) {
	const { links, littlelink_name, littlelink_description, theme } = file.payload;
	const preset = themePresetFromName(theme);
	return {
		linkCount: links.length,
		canBringLinks: links.length > 0 && links.length <= MAX_BLOCKS,
		hasProfile: !!(littlelink_name || littlelink_description),
		/** The name of the theme here, or null when LinkDen has no such theme. */
		themeLabel: preset ? (themePresets.find((t) => t.name === preset)?.label ?? preset) : null,
	};
}

async function readExport(file: File): Promise<PreparedLinkStackImport | { problem: string }> {
	if (file.size > MAX_FILE_BYTES) return { problem: WRONG_FILE.tooLarge };
	let parsed: unknown;
	try {
		parsed = JSON.parse(await file.text());
	} catch {
		return { problem: WRONG_FILE.unreadable };
	}
	if (!isLinkStackExport(parsed)) return { problem: WRONG_FILE.notAnExport };
	const prepared = prepareLinkStackImport(parsed);
	const { linkCount, canBringLinks, hasProfile, themeLabel } = contentsOf(prepared);
	if (canBringLinks || hasProfile || themeLabel) return prepared;
	return { problem: linkCount > 0 ? WRONG_FILE.tooManyLinks : WRONG_FILE.nothingInIt };
}

/** What a finished import wrote. */
interface ImportResult {
	links: number;
	/** "Name", "Bio" or "Name and bio", or null. */
	profile: string | null;
	theme: boolean;
}

/** "2 links", "Name and bio", "Theme": only what came over. */
const importedParts = ({ links, profile, theme }: ImportResult): string[] => [
	...(links > 0 ? [links === 1 ? "1 link" : `${links} links`] : []),
	...(profile ? [profile] : []),
	...(theme ? ["Theme"] : []),
];

/** Links are added. The other two replace what is on the page, so the person picks them. */
const FIRST = { links: true, profile: false, theme: false };

/** No answer that is LinkDen's own: the import may have been written all the same. */
const isUnanswered = (error: unknown) =>
	!(error as { data?: { httpStatus?: unknown } | null } | null)?.data?.httpStatus;

/** When visitors see it, in the words of the restore question. */
const WHEN_SEEN = {
	direct: "Your page changes as soon as the import finishes.",
	static: "Publish afterwards to update your page.",
	unknown: "Your page may change as soon as the import finishes.",
};

interface LinkStackImportWizardProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The page changed or may have: an answer is in, also after closing, or none came. */
	onImportComplete: () => void;
}

/** Brings links, name, bio and theme over from LinkStack: choose the file, choose what, done. */
export function LinkStackImportWizard({
	open,
	onOpenChange,
	onImportComplete,
}: LinkStackImportWizardProps) {
	const [file, setFile] = useState<PreparedLinkStackImport | null>(null);
	const [result, setResult] = useState<ImportResult | null>(null);
	const [isBusy, setIsBusy] = useState(false);
	const title = useRef<HTMLHeadingElement>(null);
	const isOpen = useRef(open);
	/** Goes up when the dialog opens or closes. A file read for an earlier opening is dropped. */
	const opening = useRef(0);
	useEffect(() => {
		isOpen.current = open;
		opening.current += 1;
		return () => {
			isOpen.current = false;
		};
	}, [open]);
	const { canPublish, mode } = useSaveEffect();

	// Each opening starts at the file, unless an import is still running.
	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open && !isBusy) {
			setFile(null);
			setResult(null);
		}
	}

	const step = result ? "done" : file ? "choices" : "file";
	const [shownStep, setShownStep] = useState(step);
	useEffect(() => {
		if (step === shownStep) return;
		setShownStep(step);
		// The button that was pressed is gone, so the new step's title is read next.
		if (open) title.current?.focus();
	}, [step, shownStep, open]);

	const isNothing = result && importedParts(result).length === 0;

	return (
		<Dialog open={open} onOpenChange={onOpenChange} busy={isBusy} disablePointerDismissal>
			<DialogContent>
				<DialogHeader>
					<DialogTitle ref={title} tabIndex={-1} className="rounded-sm focus-ring">
						{step === "file"
							? "Move from LinkStack"
							: step === "choices"
								? "What do you want to bring over?"
								: isNothing
									? "Nothing was imported"
									: "Import complete"}
					</DialogTitle>
					<DialogDescription>
						{step === "file"
							? 'In LinkStack, choose "Export all data" and save the .json file. Then choose that file here.'
							: step === "choices"
								? `Nothing changes until you choose Import. ${WHEN_SEEN[mode ?? "unknown"]}`
								: isNothing
									? "The file had nothing LinkDen could use for what you chose."
									: "This is now in LinkDen:"}
					</DialogDescription>
				</DialogHeader>
				{result ? (
					<ResultStep result={result} onDone={() => onOpenChange(false)} />
				) : file ? (
					<ChoicesStep
						file={file}
						isBusy={isBusy}
						onBusy={setIsBusy}
						onBack={() => setFile(null)}
						onResult={(answer) => {
							onImportComplete();
							if (isOpen.current) {
								setResult(answer);
								return;
							}
							// Closed meanwhile: the result step is not on screen, so a toast says it.
							const parts = importedParts(answer);
							if (parts.length === 0) {
								notify.info("The LinkStack import finished. Nothing was imported.");
							} else notify.saved(`LinkStack import complete: ${parts.join(", ")}`, { canPublish });
						}}
						onUnsure={onImportComplete}
						isOpen={() => isOpen.current}
					/>
				) : (
					<FileButton
						label="Choose file…"
						hint="A .json file, up to 10 MB."
						onFile={async (chosen) => {
							const mine = opening.current;
							const read = await readExport(chosen);
							if (mine !== opening.current) return null;
							if ("problem" in read) return read.problem;
							setFile(read);
							return null;
						}}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

interface ChoicesStepProps {
	file: PreparedLinkStackImport;
	isBusy: boolean;
	onBusy: (isBusy: boolean) => void;
	onBack: () => void;
	onResult: (result: ImportResult) => void;
	/** No answer came, so the page may have changed. */
	onUnsure: () => void;
	/** Whether the dialog is still on screen when an answer comes. */
	isOpen: () => boolean;
}

/** The choices are the confirmation, so waiting and failing happen here too. */
function ChoicesStep({
	file,
	isBusy,
	onBusy,
	onBack,
	onResult,
	onUnsure,
	isOpen,
}: ChoicesStepProps) {
	const { linkCount, canBringLinks, hasProfile, themeLabel } = contentsOf(file);
	const { payload, linksSkipped, isNameCut, isBioCut } = file;
	/** Drafts and hidden blocks count too. Until the list is in, the API's own check says it. */
	const { data: blocks } = useQuery({
		...trpc.blocks.list.queryOptions(),
		meta: { skipErrorToast: true },
	});
	const isFull =
		blocks !== undefined &&
		linkCount > 0 &&
		linkCount <= MAX_BLOCKS &&
		blocks.length + linkCount > MAX_BLOCKS;
	const canBring = canBringLinks && !isFull;
	const profileLabel =
		payload.littlelink_name && payload.littlelink_description
			? "Name and bio"
			: payload.littlelink_name
				? "Name"
				: "Bio";
	const send = useMutation({
		...trpc.backup.importLinkStack.mutationOptions(),
		meta: dataWrite("import"),
	});
	const [wanted, setWanted] = useState(FIRST);
	const [hasTried, setHasTried] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const isLocked = useBusyLock(isBusy);
	const group = useRef<HTMLFieldSetElement>(null);

	const links = wanted.links && canBring;
	const profile = wanted.profile && hasProfile;
	const theme = wanted.theme && themeLabel !== null;
	const isNothing = !links && !profile && !theme;
	const error = hasTried && isNothing ? "Choose at least one thing to bring over" : null;

	const run = async (event: React.FormEvent) => {
		event.preventDefault();
		if (isBusy) return;
		setFailure(null);
		setHasTried(true);
		if (isNothing) {
			group.current?.querySelector<HTMLElement>('[role="checkbox"]:not([data-disabled])')?.focus();
			return;
		}
		onBusy(true);
		try {
			const { stats } = await send.mutateAsync({
				// Only what was chosen: the API refuses a long list, wanted or not.
				data: {
					...(links && { links: payload.links }),
					...(profile && {
						littlelink_name: payload.littlelink_name,
						littlelink_description: payload.littlelink_description,
					}),
					...(theme && { theme: payload.theme }),
				},
				options: { importLinks: links, importProfile: profile, importTheme: theme },
			});
			onResult({
				links: stats.linksImported,
				profile: stats.settingsUpdated && profile ? profileLabel : null,
				theme: stats.settingsUpdated && theme,
			});
		} catch (cause) {
			// Links get a new id each time, so a second import would add them twice.
			const mayBeIn = links && isUnanswered(cause);
			if (mayBeIn) onUnsure();
			// The API's own reason (a full page) says more than "try again".
			const text = mayBeIn
				? "Couldn't confirm the import. Check your page for the new links before you try again."
				: mutationErrorMessage(cause, "Couldn't import from LinkStack. Try again.");
			if (isOpen()) setFailure(text);
			else notify.error(text);
		} finally {
			onBusy(false);
		}
	};

	const toggle = (name: keyof typeof FIRST) => (isOn: boolean) =>
		setWanted((before) => ({ ...before, [name]: isOn }));

	return (
		<form onSubmit={run} noValidate className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
			<div className="space-y-1 rounded-md bg-muted p-3 text-helper wrap-anywhere">
				<p className="font-medium">Found in this file:</p>
				<ul className="list-disc ps-5">
					<li>{`${linkCount} ${linkCount === 1 ? "link" : "links"}`}</li>
					{payload.littlelink_name && (
						<li>
							Name: <span dir="auto">{payload.littlelink_name}</span>
						</li>
					)}
					{payload.littlelink_description && (
						<li>
							Bio:{" "}
							<span dir="auto" className="whitespace-pre-line">
								{payload.littlelink_description}
							</span>
						</li>
					)}
					{payload.theme && <li>Theme: {payload.theme}</li>}
				</ul>
			</div>
			<fieldset
				ref={group}
				className="min-w-0 space-y-4"
				aria-describedby={error ? "linkstack-choices-error" : undefined}
			>
				<legend className="sr-only">What do you want to bring over?</legend>
				<Choice
					id="linkstack-links"
					label="Links"
					checked={links}
					onChange={toggle("links")}
					disabled={!canBring || isBusy}
					isInvalid={!!error}
				>
					{linkCount > MAX_BLOCKS
						? `This file has more than ${MAX_BLOCKS} links, the most a page can hold, so its links can't be brought over.`
						: linkCount === 0
							? "There are no web links in this file."
							: isFull
								? `Your page has ${blocks.length === 1 ? "1 block" : `${blocks.length} blocks`} and can hold ${MAX_BLOCKS}, so ${linkCount === 1 ? "this link doesn't" : `these ${linkCount} links don't`} fit. Delete some blocks first.`
								: `${linkCount === 1 ? "1 link" : `${linkCount} links`} will be added to your page. Nothing is removed.`}
					{linksSkipped > 0 &&
						linkCount <= MAX_BLOCKS &&
						!isFull &&
						(linksSkipped === 1
							? " 1 link is skipped because it isn't a web link."
							: ` ${linksSkipped} links are skipped because they aren't web links.`)}
				</Choice>
				<Choice
					id="linkstack-profile"
					label="Name and bio"
					checked={profile}
					onChange={toggle("profile")}
					disabled={!hasProfile || isBusy}
					isInvalid={!!error}
				>
					{hasProfile
						? payload.littlelink_name && payload.littlelink_description
							? "Replaces your name and bio."
							: `Replaces your ${payload.littlelink_name ? "name" : "bio"}.`
						: "There is no name or bio in this file."}
					{isNameCut && ` The name is cut to ${NAME_MAX} characters.`}
					{isBioCut && ` The bio is cut to ${BIO_MAX} characters.`}
				</Choice>
				<Choice
					id="linkstack-theme"
					label="Theme"
					checked={theme}
					onChange={toggle("theme")}
					disabled={!themeLabel || isBusy}
					isInvalid={!!error}
				>
					{themeLabel
						? `Changes your theme to ${themeLabel}.`
						: payload.theme
							? `LinkDen has no theme called "${payload.theme}", so this is skipped.`
							: "There is no theme in this file."}
				</Choice>
				{error && (
					<p id="linkstack-choices-error" className="flex gap-2 text-helper text-destructive">
						<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
						{error}
					</p>
				)}
			</fieldset>
			<p role="status" className={isBusy ? "flex items-center gap-2 text-helper" : "sr-only"}>
				{isBusy && (
					<>
						<Spinner className="size-4" />
						Bringing over your LinkStack data…
					</>
				)}
				{!isBusy && error}
			</p>
			<ConfirmProgress error={failure} isSlow={isBusy && !isLocked} />
			<DialogFooter>
				<Button variant="outline" disabled={isBusy} onClick={onBack}>
					Choose another file
				</Button>
				<Button type="submit" loading={isBusy} loadingText="Importing…">
					Import
				</Button>
			</DialogFooter>
		</form>
	);
}

function Choice({
	id,
	label,
	checked,
	onChange,
	disabled,
	isInvalid,
	children,
}: {
	id: string;
	label: string;
	checked: boolean;
	onChange: (isOn: boolean) => void;
	disabled: boolean;
	isInvalid: boolean;
	children: React.ReactNode;
}) {
	return (
		<div className="flex gap-3">
			<Checkbox
				id={id}
				name={id}
				className="mt-px"
				checked={checked}
				onCheckedChange={onChange}
				disabled={disabled}
				aria-invalid={isInvalid && !disabled ? true : undefined}
				aria-describedby={`${id}-hint`}
			/>
			<div className="min-w-0 space-y-0.5">
				<Label htmlFor={id}>{label}</Label>
				<p id={`${id}-hint`} className="text-helper wrap-anywhere text-muted-foreground">
					{children}
				</p>
			</div>
		</div>
	);
}

function ResultStep({ result, onDone }: { result: ImportResult; onDone: () => void }) {
	const { canPublish } = useSaveEffect();
	const parts = importedParts(result);
	return (
		<>
			{parts.length > 0 && (
				<div className="space-y-3">
					<ul className="list-disc space-y-1 ps-5">
						{parts.map((part) => (
							<li key={part}>{part}</li>
						))}
					</ul>
					{canPublish && <p>Publish to update your page.</p>}
				</div>
			)}
			<DialogFooter>
				<Button onClick={onDone}>Done</Button>
			</DialogFooter>
		</>
	);
}
