"use client";

import { httpUrlSchema, MAX_BLOCKS } from "@linkden/validators/blocks";
import { LINKSTACK_LIMITS } from "@linkden/validators/linkstack";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Info, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmProgress } from "@/components/admin/confirm-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { normalizeUrl } from "@/lib/validate";
import { trpc } from "@/utils/trpc";
import { dataWrite, WRAPS } from "./data-section";
import {
	addressProblem,
	type ListedLink,
	readLinks,
	rowsAsText,
	sameAddressKey,
	titleProblem,
} from "./link-list";
import { isUnanswered, WHEN_SEEN } from "./linkstack-import-wizard";
import { mutationErrorMessage } from "./mutation-error";

/** A full page of the longest links, each with room for a mark and its line breaks. */
const MAX_TEXT = MAX_BLOCKS * (LINKSTACK_LIMITS.title + Number(httpUrlSchema.maxLength) + 5);

interface Row extends ListedLink {
	id: number;
	/** Read with an address from a list that looks shifted. Ends when the title is typed or an import leaves it out. */
	isShifted: boolean;
}

const isUsable = ({ title, url }: ListedLink) => !titleProblem(title) && !addressProblem(url);
const count = (n: number) => (n === 1 ? "1 link" : `${n.toLocaleString("en-US")} links`);

const isTouch = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

const leftOut = (n: number) =>
	n === 1 ? " 1 was left out." : ` ${n.toLocaleString("en-US")} were left out.`;
const leftOutText = (n: number, hasButton = false) => {
	const it = n === 1 ? "it" : "them";
	return `${leftOut(n)} ${hasButton ? `Fix ${it} now, or` : `To fix ${it},`} open Paste your links again before you leave this page.`;
};

/** Text with a web address in it, also where `readLinks` can't read one. */
const HAS_ADDRESS = /https?:\/\//i;

/** Why a row can't be used as it is, said at its address. */
function rowProblem({ title, url }: ListedLink): string | undefined {
	if (url.trim()) return addressProblem(url);
	if (HAS_ADDRESS.test(title)) {
		return "The address is in the title, so this is left out. Move it to this field.";
	}
	// "example.com/shop" is an address, "Node.js" is not, and both look like one.
	if (HAS_ADDRESS.test(normalizeUrl(title))) {
		return "No address, so this is left out. If the title is the address, move it to this field.";
	}
	return addressProblem(url);
}

const UNCONFIRMED =
	"Couldn't confirm the import. Check your page for the new links before you try again.";
const tooMany = (links: number) =>
	`There are ${count(links)} here, and a page can hold ${MAX_BLOCKS} blocks. Remove at least ${count(links - MAX_BLOCKS)}.`;

/** The rows in the text, or why it can't be used. */
export function readRows(text: string): Row[] | string {
	if (!text.trim()) return "Paste your links first.";
	if (text.length > MAX_TEXT) return "This text is too long. Paste only your links.";
	const links = readLinks(text);
	// An address that is read but refused goes on to the list, where its row says why.
	if (!links.some(({ url }) => HAS_ADDRESS.test(url))) {
		return HAS_ADDRESS.test(text)
			? "LinkDen couldn't read the addresses. Put each one at the end of its line, or alone on the line under its title."
			: "There is no address here that LinkDen can use. Each one starts with http:// or https://.";
	}
	const usable = links.filter(isUsable).length;
	if (usable > MAX_BLOCKS) return tooMany(usable);
	const others = links.length - usable;
	// Every row is drawn, so the lines around the links have a limit too.
	if (others > MAX_BLOCKS) {
		return `This text has ${others.toLocaleString("en-US")} lines that LinkDen can't use as links. Remove them and try again.`;
	}
	/** How a list with each address above its title is read: each title goes to the next address. */
	const isShifted =
		links.length > 1 &&
		links.every(({ title, url }, n) => !title === (n === 0) && !url === (n === links.length - 1));
	return links.map((link, id) => ({ ...link, id, isShifted: isShifted && !!link.url }));
}

interface PasteLinksDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The page changed or may have: an answer is in, also after closing, or none came. */
	onImportComplete: () => void;
}

/**
 * Adds links from text the owner copied out of another service: paste, check, done. Closing
 * keeps the text and the checked rows until they are imported, so a stray Escape loses nothing.
 * Rows that an import left out stay too.
 */
export function PasteLinksDialog({ open, onOpenChange, onImportComplete }: PasteLinksDialogProps) {
	const [text, setText] = useState("");
	const [rows, setRows] = useState<Row[] | null>(null);
	/** The rows behind `text`: read again from it, a faulty row could come back as another link. */
	const [written, setWritten] = useState<{ text: string; rows: Row[] } | null>(null);
	/** The last row was removed, which brings the text back. */
	const [isEmptied, setIsEmptied] = useState(false);
	/** How many links a finished import added. */
	const [added, setAdded] = useState<number | null>(null);
	const [isBusy, setIsBusy] = useState(false);
	/** Held here, so that an import nobody could confirm is still named after "Back to the text". */
	const [failure, setFailure] = useState<string | null>(null);
	const title = useRef<HTMLHeadingElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const isOpen = useRef(open);
	useEffect(() => {
		isOpen.current = open;
		return () => {
			isOpen.current = false;
		};
	}, [open]);
	/** Off once the page was left, which takes the rows along. */
	const isOnPage = useRef(true);
	useEffect(() => {
		isOnPage.current = true;
		return () => {
			isOnPage.current = false;
		};
	}, []);
	const { canPublish, mode } = useSaveEffect();

	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) setAdded(null);
	}

	const step = added !== null ? "done" : rows ? "check" : "paste";
	const [shownStep, setShownStep] = useState(step);
	useEffect(() => {
		if (step === shownStep) return;
		setShownStep(step);
		// The button that was pressed is gone, so the new step's title is read next.
		if (open) title.current?.focus();
	}, [step, shownStep, open]);

	const toText = () => {
		if (rows) setWritten({ text, rows });
		setRows(null);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange} busy={isBusy} disablePointerDismissal>
			<DialogContent
				className={step === "check" ? "sm:max-w-2xl" : undefined}
				// Not the field on a touch screen: the keyboard would cover the text about it.
				initialFocus={() => (isTouch() ? title.current : (field.current ?? title.current))}
			>
				<DialogHeader>
					<DialogTitle ref={title} tabIndex={-1} className="rounded-sm focus-ring">
						{step === "paste"
							? "Paste your links"
							: step === "check"
								? "Check your links"
								: "Import complete"}
					</DialogTitle>
					<DialogDescription>
						{step === "paste" ? (
							<>
								Copy your links from Linktree, Beacons or Stan Store and paste them here.{" "}
								<a
									href="https://mrdemonwolf.github.io/linkden/docs/guide/export-import#move-from-linktree"
									target="_blank"
									rel="noopener"
									className="rounded-sm text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2"
								>
									Where to find them
									<span className="sr-only"> (opens in new tab)</span>
								</a>
							</>
						) : step === "check" ? (
							`Nothing changes until you choose Import. ${WHEN_SEEN[mode ?? "unknown"]}`
						) : (
							`${count(added ?? 0)} added below the blocks you had.${canPublish ? " Publish to update your page." : ""}${rows ? leftOutText(rows.length, true) : ""}`
						)}
					</DialogDescription>
				</DialogHeader>
				{step === "done" ? (
					<DialogFooter>
						{rows && (
							<Button variant="outline" onClick={() => setAdded(null)}>
								Fix what was left out
							</Button>
						)}
						<Button onClick={() => onOpenChange(false)}>Done</Button>
					</DialogFooter>
				) : rows ? (
					<CheckStep
						rows={rows}
						onRows={(left) => {
							// Without a row the text stays as it was, and so do the rows behind it.
							if (left.length === 0) {
								toText();
								setIsEmptied(text.trim() !== "");
								return;
							}
							setRows(left);
							setText(rowsAsText(left));
						}}
						isBusy={isBusy}
						onBusy={setIsBusy}
						failure={failure}
						onFailure={setFailure}
						onBack={() => {
							toText();
							setFailure((shown) => (shown === UNCONFIRMED ? shown : null));
						}}
						onAdded={(links) => {
							onImportComplete();
							setFailure(null);
							// Their list is imported by now, so the advice to paste it again is over.
							const left = rows
								.filter((row) => !isUsable(row))
								.map((row) => ({ ...row, isShifted: false }));
							setText(rowsAsText(left));
							setRows(left.length > 0 ? left : null);
							setWritten(null);
							if (isOpen.current) setAdded(links);
							else if (left.length === 0) notify.saved(`${count(links)} imported`, { canPublish });
							else {
								notify.success(
									`${count(links)} imported.${canPublish ? " Publish to update your page." : ""}${(isOnPage.current ? leftOutText : leftOut)(left.length)}`,
									{ id: SAVED_TOAST_ID },
								);
							}
						}}
						onUnsure={onImportComplete}
						isOpen={() => isOpen.current}
					/>
				) : (
					<PasteStep
						text={text}
						field={field}
						onText={(typed) => {
							setText(typed);
							setIsEmptied(false);
						}}
						// Unchanged since "Back to the text": the same rows, faults included. An empty
						// field has none: its last row was blank and was removed.
						read={() => (text.trim() && written?.text === text ? written.rows : readRows(text))}
						onRows={(read) => {
							setRows(read);
							setIsEmptied(false);
						}}
						isEmptied={isEmptied}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

function PasteStep({
	text,
	field,
	onText,
	read,
	onRows,
	isEmptied,
}: {
	text: string;
	field: React.RefObject<HTMLTextAreaElement | null>;
	onText: (text: string) => void;
	read: () => Row[] | string;
	onRows: (rows: Row[]) => void;
	isEmptied: boolean;
}) {
	const [error, setError] = useState<string | undefined>();
	/** A screen reader announces words that come into a status, not those it starts with. */
	const [isDrawn, setIsDrawn] = useState(false);
	useEffect(() => setIsDrawn(true), []);
	return (
		<form
			noValidate
			className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
			onSubmit={(event) => {
				event.preventDefault();
				const answer = read();
				if (typeof answer !== "string") {
					onRows(answer);
					return;
				}
				setError(answer);
				// The field is described by the error, so the focus reads it.
				field.current?.focus();
			}}
		>
			<FormField
				id="paste-links"
				label="Your links"
				error={error}
				hint="Put each address after its title on the same line, or on the line under it. Only titles and addresses come over. If you copied a whole page, make sure the addresses came along: often only the titles do."
			>
				{(control) => (
					<Textarea
						{...control}
						ref={field}
						name="links"
						rows={9}
						dir="auto"
						spellCheck={false}
						autoComplete="off"
						placeholder={"My shop\nhttps://example.com/shop\nBlog https://example.com/blog"}
						value={text}
						onChange={(event) => {
							onText(event.target.value);
							setError(undefined);
						}}
					/>
				)}
			</FormField>
			<p role="status" className={isEmptied ? "text-helper" : "sr-only"}>
				{isDrawn &&
					isEmptied &&
					"No links left to add. What you removed last is still here. To bring it back, select Check links."}
			</p>
			<DialogFooter>
				<Button type="submit">Check links</Button>
			</DialogFooter>
		</form>
	);
}

interface CheckStepProps {
	rows: Row[];
	onRows: (rows: Row[]) => void;
	isBusy: boolean;
	onBusy: (isBusy: boolean) => void;
	failure: string | null;
	onFailure: React.Dispatch<React.SetStateAction<string | null>>;
	onBack: () => void;
	onAdded: (links: number) => void;
	/** No answer came, so the page may have changed. */
	onUnsure: () => void;
	/** Whether the dialog is still on screen when an answer comes. */
	isOpen: () => boolean;
}

/** The list is the confirmation, so waiting and failing happen here too. */
function CheckStep({
	rows,
	onRows,
	isBusy,
	onBusy,
	failure,
	onFailure: setFailure,
	onBack,
	onAdded,
	onUnsure,
	isOpen,
}: CheckStepProps) {
	const { data: blocks, isError: isUnchecked } = useQuery({
		...trpc.blocks.list.queryOptions(),
		meta: { skipErrorToast: true },
	});
	const send = useMutation({
		...trpc.backup.importLinks.mutationOptions(),
		meta: dataWrite("import"),
	});
	/** Set at once, so a second press in the same moment sends nothing. */
	const isSending = useRef(false);
	const isLocked = useBusyLock(isBusy);
	const list = useRef<HTMLUListElement>(null);
	const summary = useRef<HTMLParagraphElement>(null);

	// Drafts and hidden blocks count too: adding the address again is a second block either way.
	const have = new Set(
		blocks?.flatMap(({ type, url }) => (type === "link" && url ? [sameAddressKey(url)] : [])),
	);
	/** An edit may fix what was refused. It can't tell whether an earlier import came through. */
	const change = (left: Row[]) => {
		setFailure((shown) => (shown === UNCONFIRMED ? shown : null));
		onRows(left);
	};
	const isHad = (row: Row) => have.has(sameAddressKey(row.url));
	const usable = rows.filter(isUsable);
	const keys = usable.map(({ url }) => sameAddressKey(url));
	/** Whether a link higher in the list goes to the same address. */
	const isAgain = (row: Row) => keys.indexOf(sameAddressKey(row.url)) < usable.indexOf(row);
	const had = rows.filter(isHad).length;
	const unusable = rows.length - usable.length;
	// A row without an address is left out, so its title can't land on a wrong link.
	const isShifted = rows.some((row) => row.isShifted && row.url.trim());
	const showFirstLeftOut = () =>
		list.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();

	const run = async () => {
		if (isSending.current) return;
		setFailure(null);
		if (usable.length === 0) {
			setFailure("None of these links can be imported. Fix one, or go back and paste others.");
			showFirstLeftOut();
			return;
		}
		if (usable.length > MAX_BLOCKS) {
			setFailure(tooMany(usable.length));
			return;
		}
		isSending.current = true;
		onBusy(true);
		try {
			const { linksImported } = await send.mutateAsync({
				links: usable.map(({ title, url }) => ({ title: title.trim(), url: normalizeUrl(url) })),
			});
			onAdded(linksImported);
		} catch (cause) {
			// Links get a new id each time, so a second import would add them twice.
			const mayBeIn = isUnanswered(cause);
			if (mayBeIn) onUnsure();
			// The API's own reason (a full page) says more than "try again".
			const words = mayBeIn
				? UNCONFIRMED
				: mutationErrorMessage(cause, "Couldn't import the links. Try again.");
			if (isOpen()) setFailure(words);
			else notify.error(words);
		} finally {
			isSending.current = false;
			onBusy(false);
		}
	};

	return (
		// Not a form: Enter in a field would import, and the links show at once.
		<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<p id="paste-summary" ref={summary} tabIndex={-1} className="rounded-sm text-ui focus-ring">
					<span className="font-medium">{count(usable.length)} to add.</span>
					{unusable > 0 &&
						` ${count(unusable)} can't be used and ${unusable === 1 ? "is" : "are"} left out.`}
					{had > 0 &&
						` You already have ${had === 1 ? "1 of these addresses" : `${had} of these addresses`}.`}
					{isUnchecked && " LinkDen couldn't check which links you already have."}
				</p>
				{(unusable > 0 || had > 0) && (
					<div className="flex min-w-0 flex-wrap gap-2">
						{unusable > 0 && (
							<Button
								variant="outline"
								size="sm"
								className={WRAPS}
								disabled={isBusy}
								onClick={showFirstLeftOut}
							>
								Show the first one left out
							</Button>
						)}
						{had > 0 && (
							<Button
								variant="outline"
								size="sm"
								className={WRAPS}
								disabled={isBusy}
								onClick={() => {
									summary.current?.focus();
									change(rows.filter((row) => !isHad(row)));
								}}
							>
								{had === 1 ? "Remove the one you have" : `Remove the ${had} you have`}
							</Button>
						)}
					</div>
				)}
			</div>
			{isShifted && (
				<Alert id="paste-shifted" variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						The titles may stand one row too low. If you copied each address above its title, go
						back and paste the list again with each title first.
					</AlertDescription>
				</Alert>
			)}
			<ul
				ref={list}
				className="max-h-[40dvh] divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border px-3 sm:max-h-[45dvh] sm:px-4"
			>
				{rows.map((row, index) => (
					<LinkRow
						key={row.id}
						row={row}
						number={index + 1}
						note={
							isHad(row)
								? "You already have a block with this address. Importing adds another."
								: isAgain(row) && "This address is also higher in the list. Importing adds another."
						}
						isBusy={isBusy}
						onChange={(typed) =>
							change(rows.map((other) => (other === row ? { ...row, ...typed } : other)))
						}
						onRemove={() => change(rows.filter((other) => other !== row))}
					/>
				))}
			</ul>
			<p role="status" className={isBusy ? "flex items-center gap-2 text-helper" : "sr-only"}>
				{isBusy && (
					<>
						<Spinner className="size-4" />
						Adding your links…
					</>
				)}
			</p>
			<ConfirmProgress error={failure} isSlow={isBusy && !isLocked} />
			<DialogFooter>
				<Button variant="outline" disabled={isBusy} onClick={onBack}>
					Back to the text
				</Button>
				<Button
					loading={isBusy}
					loadingText="Importing…"
					aria-describedby={isShifted ? "paste-summary paste-shifted" : "paste-summary"}
					onClick={() => void run()}
				>
					{usable.length > 0 ? `Import ${count(usable.length)}` : "Import"}
				</Button>
			</DialogFooter>
		</div>
	);
}

function LinkRow({
	row: { id, title, url },
	number,
	note,
	isBusy,
	onChange,
	onRemove,
}: {
	row: Row;
	number: number;
	note: string | false;
	isBusy: boolean;
	onChange: (change: Partial<Row>) => void;
	onRemove: () => void;
}) {
	return (
		<li className="py-4">
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset would put its legend in the row. */}
			<div role="group" aria-label={`Link ${number}`} className="flex items-start gap-2">
				<div className="grid min-w-0 grow gap-3 sm:grid-cols-[2fr_3fr]">
					<FormField
						id={`paste-title-${id}`}
						label="Title"
						optional
						error={titleProblem(title)}
						counter={{ value: title, max: LINKSTACK_LIMITS.title }}
					>
						{(control) => (
							<Input
								{...control}
								dir="auto"
								autoComplete="off"
								className="truncate"
								// What the page says for a link without a title, as in `link-block.tsx`.
								placeholder={
									addressProblem(url) ? undefined : `Visit ${new URL(normalizeUrl(url)).hostname}`
								}
								readOnly={isBusy}
								value={title}
								onChange={(event) => onChange({ title: event.target.value, isShifted: false })}
							/>
						)}
					</FormField>
					<FormField
						id={`paste-address-${id}`}
						label="Address"
						error={rowProblem({ title, url })}
						hint={
							note && (
								<span className="flex gap-2">
									<Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
									{note}
								</span>
							)
						}
					>
						{(control) => (
							<Input
								{...control}
								type="url"
								inputMode="url"
								autoComplete="off"
								placeholder="https://example.com"
								readOnly={isBusy}
								value={url}
								onChange={(event) => onChange({ url: event.target.value })}
							/>
						)}
					</FormField>
				</div>
				<Button
					variant="ghost"
					size="icon"
					// Under the height of a label and its gap, so it stands on the line of the fields.
					className="mt-7"
					data-remove=""
					aria-label={`Remove ${title || url || `link ${number}`}`}
					disabled={isBusy}
					onClick={(event) => {
						const item = event.currentTarget.closest("li");
						const near = item?.nextElementSibling ?? item?.previousElementSibling;
						near?.querySelector<HTMLElement>("[data-remove]")?.focus();
						onRemove();
					}}
				>
					<Trash2 aria-hidden="true" />
				</Button>
			</div>
		</li>
	);
}
