"use client";

import type { AppRouter } from "@linkden/api/routers/index";
import {
	blockImportSchema,
	contactSubmissionImportSchema,
	MAX_BLOCKS,
	MAX_IMPORT_CONTACTS,
	socialNetworkImportSchema,
} from "@linkden/validators/blocks";
import { DEFAULT_RETENTION } from "@linkden/validators/retention";
import { MAX_SETTING_VALUE_LENGTH } from "@linkden/validators/settings-registry";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterInputs } from "@trpc/server";
import { ArrowUpRight, CircleAlert, Download, Upload } from "lucide-react";
import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { requestDiscard } from "@/hooks/use-unsaved-changes";
import { notify } from "@/lib/notify";
import { saveFile } from "@/lib/save-file";
import { trpc } from "@/utils/trpc";
import { mutationErrorMessage } from "./mutation-error";

const LINK =
	"inline-flex items-center gap-2 rounded-sm text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 min-h-6 pointer-coarse:min-h-11";

/**
 * A label wraps before its button is wider than the card or dialog. On phones the space at
 * its sides shrinks as the text grows (14px, 7px at 200%), so that a word stays whole.
 */
export const WRAPS =
	"h-auto min-h-(--control-height) max-w-full gap-[8px] py-1 whitespace-normal max-sm:px-[calc(21px_-_0.4375rem)]";

const count = (n: number, one: string, many: string) =>
	`${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

// ─── One data write at a time ──────────────────────────────────────────────

/** "read" is a backup file being read: the question about it opens next, so nothing else may start. */
type DataWrite = "restore" | "import" | "delete" | "read";

/** Marks a request that rewrites the site's data. Spread the options first, then `meta`. */
export const dataWrite = (kind: DataWrite) => ({ dataWrite: kind });

/** Whether that write is still running, also after its dialog was closed or the page left. */
function useIsWriting(kind: DataWrite): boolean {
	return useIsMutating({ predicate: ({ meta }) => meta?.dataWrite === kind }) > 0;
}

/** Why this write can't start now, or null. A running restore shows on its own button instead. */
export function useWaitReason(own: DataWrite): string | null {
	const isRestoring = useIsWriting("restore");
	const isImporting = useIsWriting("import");
	const isDeleting = useIsWriting("delete");
	const isReading = useIsWriting("read");
	if (isRestoring && own !== "restore") return "Wait until the restore finishes.";
	if (isImporting) return "Wait until the LinkStack import finishes.";
	if (isDeleting) return "Wait until the delete finishes.";
	if (isReading && own !== "restore") return "Wait until LinkDen has read the file.";
	return null;
}

// ─── File button ───────────────────────────────────────────────────────────

interface FileButtonProps {
	label: string;
	/** The accepted type and size. Always shown. */
	hint: string;
	/** Reads the file. Answers why it can't be used, or null when it can. */
	onFile: (file: File) => Promise<string | null>;
	/** Work that goes on after its dialog was closed. */
	loading?: boolean;
	loadingText?: string;
	/** Why a file can't be chosen now. */
	blocked?: string | null;
	ref?: RefObject<HTMLButtonElement | null>;
}

/**
 * A button that asks for one .json file. A file that can't be used says why under
 * the button until the next one is chosen. No toast.
 */
export function FileButton({
	label,
	hint,
	onFile,
	loading,
	loadingText,
	blocked,
	ref,
}: FileButtonProps) {
	const id = useId();
	const ownRef = useRef<HTMLButtonElement>(null);
	const button = ref ?? ownRef;
	const input = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<string | null>(null);
	const [isReading, setIsReading] = useState(false);

	const choose = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		// One file at a time: a slow read must not replace a newer choice.
		if (!file || isReading) return;
		// Another write started while the file picker was open. The hint says which.
		if (blocked) {
			event.target.value = "";
			return;
		}
		setError(null);
		setIsReading(true);
		const problem = await onFile(file).finally(() => setIsReading(false));
		// The same file can then be chosen again.
		if (input.current) input.current.value = "";
		if (!problem) return;
		setError(problem);
		button.current?.focus();
	};

	return (
		<div className="min-w-0 space-y-2">
			{/* First, so the hint is the last child and has no space under it. */}
			<p role="status" className="sr-only">
				{error}
			</p>
			<Button
				ref={button}
				variant="outline"
				className={WRAPS}
				loading={loading || isReading}
				loadingText={isReading ? "Reading the file…" : loadingText}
				disabled={!!blocked}
				focusableWhenDisabled={!!blocked}
				aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
				onClick={async () => {
					if (await requestDiscard()) input.current?.click();
				}}
			>
				<Upload aria-hidden="true" />
				{label}
			</Button>
			<input
				ref={input}
				type="file"
				accept=".json,application/json"
				hidden
				aria-label={label}
				onChange={(event) => void choose(event)}
			/>
			{error && (
				<p id={`${id}-error`} className="flex gap-2 text-helper text-destructive">
					<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
					<span className="min-w-0">{error}</span>
				</p>
			)}
			<p id={`${id}-hint`} className="text-helper text-muted-foreground">
				{blocked ?? hint}
			</p>
		</div>
	);
}

// ─── Backup ────────────────────────────────────────────────────────────────

const DOWNLOAD = ["backup-download"];

interface BackupResult {
	/** Too big to restore in the editor. */
	isTooBig: boolean;
	message: string;
}
type BackupEnd = BackupResult | "failed";

/**
 * Tells the open delete dialog how a backup ended, wherever it was started. A toast would be
 * behind that dialog. Outside React, because a download also goes on after the page was left.
 */
let tellDialog: ((end: BackupEnd) => void) | null = null;

/**
 * Downloads a backup. Answers with the words for the result, or rejects when it fails, so each
 * caller can say so in its own place.
 * The export holds every message, so nothing of it stays in memory once this has ended.
 */
export function useBackupDownload() {
	const qc = useQueryClient();
	const write = async (): Promise<BackupResult> => {
		const request = trpc.backup.export.queryOptions();
		const data = await qc
			.fetchQuery({
				...request,
				staleTime: 0,
				gcTime: 0,
				retry: false,
				meta: { skipErrorToast: true },
			})
			.finally(() => qc.removeQueries({ queryKey: request.queryKey, exact: true }));
		if (!data) throw new Error("The backup is empty");
		const file = new Blob([JSON.stringify(data)], { type: "application/json" });
		// The day on this device. Swedish writes dates as 2026-12-27.
		saveFile(file, `linkden-backup-${new Date().toLocaleDateString("sv-SE")}.json`);
		const isTooBig = file.size > MAX_FILE_BYTES;
		return {
			isTooBig,
			message: isTooBig
				? "Backup downloaded, but it's over 64 MB, too big to restore in the editor. Keep the file, and also make a full copy of the database. The Nightly copies guide shows how."
				: "Backup downloaded",
		};
	};
	const { mutateAsync } = useMutation({
		mutationKey: DOWNLOAD,
		mutationFn: write,
		gcTime: 0,
		// Before the download counts as over, so the delete never unlocks without the words.
		onSuccess: (result) => tellDialog?.(result),
		onError: () => tellDialog?.("failed"),
	});
	return {
		download: () => mutateAsync(),
		// Shared by every button that downloads, and by both delete dialogs.
		isDownloading: useIsMutating({ mutationKey: DOWNLOAD }) > 0,
	};
}

/** What a delete dialog needs to offer a backup, and to say how one from elsewhere ended. */
export function useDialogBackup(isOpen: boolean) {
	const { download, isDownloading } = useBackupDownload();
	const [backupResult, setBackupResult] = useState<BackupEnd | null>(null);
	// In a layout effect, so an old result is never painted at the next opening.
	useLayoutEffect(() => {
		if (!isOpen) return;
		setBackupResult(null);
		tellDialog = setBackupResult;
		return () => {
			tellDialog = null;
		};
	}, [isOpen]);
	return { onBackup: download, isBackupRunning: isDownloading, backupResult };
}

type ImportData = inferRouterInputs<AppRouter>["backup"]["import"]["data"];

const MAX_FILE_BYTES = 64 * 1024 * 1024;
/** Under the API's limit for one backup request (BACKUP_BODY_LIMIT, 16 MB, in apps/server/src/index.ts). */
const MAX_REQUEST_BYTES = 15 * 1024 * 1024;

/** The API's limit for settings, and for social links, in one backup (packages/api/src/routers/backup.ts). */
const MAX_ROWS = 500;

const WRONG_FILE = {
	tooLarge: "That file is over 64 MB. Choose a LinkDen backup of 64 MB or less.",
	unreadable: "Couldn't read that file. Choose a LinkDen backup that ends in .json.",
	notABackup: "This isn't a LinkDen backup. Choose the .json file you downloaded from this page.",
	empty: "This backup is empty. Choose another file.",
	tooManyBlocks: `This backup has more than ${MAX_BLOCKS} blocks, the most a page can hold. Choose another file.`,
	tooManySettings: `This backup has more than ${MAX_ROWS} settings, the most LinkDen can restore. Choose another file.`,
	tooManySocialLinks: `This backup has more than ${MAX_ROWS} social links, the most LinkDen can restore. Choose another file.`,
	sameBlockId:
		"Two blocks in this backup have the same ID, so LinkDen can't tell which one to keep. Choose another file.",
	sameSocialNetwork:
		"Two social links in this backup are for the same network, so LinkDen can't tell which one to keep. Choose another file.",
	sameMessageId:
		"Two messages in this backup have the same ID, so LinkDen can't tell which one to keep. Choose another file.",
	tooMuch:
		"The blocks and settings in this backup are over 15 MB, more than LinkDen can restore. Choose another file.",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** A number of items of each kind. */
interface Items {
	blocks: number;
	settings: number;
	socialNetworks: number;
	messages: number;
}

const total = (items: Items) => Object.values(items).reduce((sum, n) => sum + n, 0);

/** "12 blocks, 34 settings and 1 message": only the kinds there are. */
function inWords({ blocks, settings, socialNetworks, messages }: Items): string {
	const parts = [
		[blocks, "block", "blocks"],
		[settings, "setting", "settings"],
		[socialNetworks, "social link", "social links"],
		[messages, "message", "messages"],
	] as const;
	const words = parts.flatMap(([n, one, many]) => (n ? [count(n, one, many)] : []));
	const last = words.pop() ?? "";
	return words.length ? `${words.join(", ")} and ${last}` : last;
}

const sizes = (data: ImportData): Items => ({
	blocks: data.blocks?.length ?? 0,
	settings: Object.keys(data.settings ?? {}).length,
	socialNetworks: data.socialNetworks?.length ?? 0,
	messages: data.contactSubmissions?.length ?? 0,
});

const sum = (a: Items, b: Items): Items => ({
	blocks: a.blocks + b.blocks,
	settings: a.settings + b.settings,
	socialNetworks: a.socialNetworks + b.socialNetworks,
	messages: a.messages + b.messages,
});

const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export interface Backup {
	data: ImportData;
	/** Items in the file that the API would refuse, and the whole request with them. */
	unusable: Items;
}

/**
 * The rows the API takes, with only the fields it knows. Anything else in a row would count
 * toward the size of a request, and the API drops it. It checks each row again.
 */
const usable = (
	rows: unknown[] | undefined,
	schema: { safeParse: (row: unknown) => { success: boolean; data?: unknown } },
) =>
	rows?.flatMap((row) => {
		const { success, data } = schema.safeParse(row);
		return success ? [data] : [];
	});

/** The content of a backup file, or why it can't be used. */
export async function readBackup(file: File): Promise<Backup | { problem: string }> {
	if (file.size > MAX_FILE_BYTES) return { problem: WRONG_FILE.tooLarge };
	let parsed: unknown;
	try {
		parsed = JSON.parse(await file.text());
	} catch {
		return { problem: WRONG_FILE.unreadable };
	}
	const raw = isObject(parsed) ? parsed.data : undefined;
	if (!isObject(raw)) return { problem: WRONG_FILE.notABackup };
	const { settings } = raw;
	const lists = [raw.blocks, raw.socialNetworks, raw.contactSubmissions];
	if (
		lists.some((list) => list !== undefined && !Array.isArray(list)) ||
		(settings !== undefined && !isObject(settings))
	) {
		return { problem: WRONG_FILE.notABackup };
	}
	const [blocks, socialNetworks, contactSubmissions] = lists as (unknown[] | undefined)[];
	const entries = Object.entries(settings ?? {});
	if (!blocks?.length && !socialNetworks?.length && !contactSubmissions?.length) {
		if (entries.length === 0) return { problem: WRONG_FILE.empty };
	}

	// The limits of the API's own input, so one bad row doesn't stop the rest.
	const data = {
		blocks: usable(blocks, blockImportSchema),
		settings:
			settings &&
			Object.fromEntries(
				entries.filter(
					([key, value]) =>
						key.length <= 100 &&
						typeof value === "string" &&
						value.length <= MAX_SETTING_VALUE_LENGTH,
				),
			),
		socialNetworks: usable(socialNetworks, socialNetworkImportSchema),
		contactSubmissions: usable(contactSubmissions, contactSubmissionImportSchema),
	} as ImportData;
	const good = sizes(data);
	if (total(good) === 0) return { problem: WRONG_FILE.notABackup };
	if (good.blocks > MAX_BLOCKS) return { problem: WRONG_FILE.tooManyBlocks };
	if (good.settings > MAX_ROWS) return { problem: WRONG_FILE.tooManySettings };
	if (good.socialNetworks > MAX_ROWS) return { problem: WRONG_FILE.tooManySocialLinks };
	if (new Set(data.blocks?.map(({ id }) => id)).size < good.blocks) {
		return { problem: WRONG_FILE.sameBlockId };
	}
	if (new Set(data.socialNetworks?.map(({ slug }) => slug)).size < good.socialNetworks) {
		return { problem: WRONG_FILE.sameSocialNetwork };
	}
	// Two copies can go in different requests, where the API can't see it.
	if (new Set(data.contactSubmissions?.map(({ id }) => id)).size < good.messages) {
		return { problem: WRONG_FILE.sameMessageId };
	}
	if (byteLength({ ...data, contactSubmissions: undefined }) > MAX_REQUEST_BYTES) {
		return { problem: WRONG_FILE.tooMuch };
	}
	return {
		data,
		unusable: {
			blocks: (blocks?.length ?? 0) - good.blocks,
			settings: entries.length - good.settings,
			socialNetworks: (socialNetworks?.length ?? 0) - good.socialNetworks,
			messages: (contactSubmissions?.length ?? 0) - good.messages,
		},
	};
}

const sentAt = (message: { createdAt?: unknown }) =>
	message.createdAt ? new Date(message.createdAt as string | number).getTime() || 0 : 0;

/** Messages the daily cleanup deletes again. One without a date gets today's when it is restored. */
const hasExpiredMessages = ({ contactSubmissions = [] }: ImportData) => {
	const cut = Date.now() - DEFAULT_RETENTION.contactsDays * 24 * 60 * 60 * 1000;
	return contactSubmissions.some((message) => message.createdAt && sentAt(message) < cut);
};

/**
 * The requests that restore a file, in order. The first has everything but the messages,
 * and the newest of those; each later one has only messages. The API takes 500 messages
 * and 16 MB at a time. It keeps the messages it has, so sending a group twice adds nothing.
 */
function restoreRequests({ contactSubmissions = [], ...rest }: ImportData): ImportData[] {
	const groups: (typeof contactSubmissions)[] = [[]];
	let bytes = byteLength(rest);
	for (const message of [...contactSubmissions].sort((a, b) => sentAt(b) - sentAt(a))) {
		const size = byteLength(message) + 1;
		if ((groups.at(-1)?.length ?? 0) >= MAX_IMPORT_CONTACTS || bytes + size > MAX_REQUEST_BYTES) {
			groups.push([]);
			bytes = 0;
		}
		groups.at(-1)?.push(message);
		bytes += size;
	}
	return groups.map((group, index) => ({
		...(index === 0 && rest),
		...(group.length > 0 && { contactSubmissions: group }),
	}));
}

/** A group of messages didn't get through. The whole file can be sent again. */
class MessagesLeft extends Error {
	constructor(left: number, leftOut: Items) {
		const unused = total(leftOut) > 0 ? ` LinkDen couldn't use ${inWords(leftOut)}.` : "";
		super(
			`Couldn't restore ${count(left, "message", "messages")}.${unused} Everything else is restored. Try again; nothing is added twice.`,
		);
	}
}

/** Another data write started while the question was open. */
class MustWait extends Error {}

const restoreError = (error: unknown) =>
	error instanceof MessagesLeft || error instanceof MustWait
		? error.message
		: mutationErrorMessage(
				error,
				"Couldn't restore this backup. Check that it came from LinkDen, then try again.",
			);

/** Download and restore, in the Backup card. */
export function BackupSection() {
	const qc = useQueryClient();
	const { download, isDownloading } = useBackupDownload();
	const { mode } = useSaveEffect();
	const read = useMutation({
		mutationFn: readBackup,
		meta: dataWrite("read"),
		gcTime: 0,
		// Reading a file needs no connection.
		networkMode: "always",
	});
	const send = useMutation({ ...trpc.backup.import.mutationOptions(), gcTime: 0 });
	const restoreButton = useRef<HTMLButtonElement>(null);
	const doneButton = useRef<HTMLButtonElement>(null);
	/** The chosen file, which can hold private messages. It goes when the question closes. A
	 * failure keeps the question open, so the same file can be tried again. */
	const chosen = useRef<Backup | null>(null);
	/** How much is in it, for the question. */
	const [counts, setCounts] = useState<{
		usable: Items;
		unusable: Items;
		/** The page changes with the first request, before the later ones bring the other messages. */
		isInParts: boolean;
		hasExpired: boolean;
	} | null>(null);
	const [isAsking, setIsAsking] = useState(false);
	const isRestoring = useIsWriting("restore");
	const waitReason = useWaitReason("restore");
	const isGone = useRef(false);
	useEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
		};
	}, []);
	/** "500 of 1,200", or nothing before the first group is in. */
	const [progress, setProgress] = useState("");
	const [leftOut, setLeftOut] = useState<Items | null>(null);
	const [isResultOpen, setIsResultOpen] = useState(false);

	const restore = async ({ data, unusable }: Backup) => {
		const all = data.contactSubmissions?.length ?? 0;
		let done = 0;
		let out = unusable;
		const requests = restoreRequests(data);
		// Not in an effect: the restore goes on after the Data page is left.
		const askToStay = (event: BeforeUnloadEvent) => event.preventDefault();
		if (requests.length > 1) window.addEventListener("beforeunload", askToStay);
		setProgress("");
		try {
			for (const [index, request] of requests.entries()) {
				if (index > 0) {
					setProgress(`${done.toLocaleString("en-US")} of ${all.toLocaleString("en-US")}`);
				}
				const answer = send.mutateAsync({ mode: "merge", data: request });
				const { skipped } = await (index === 0
					? answer
					: answer.catch(() => {
							throw new MessagesLeft(all - done, out);
						}));
				if (index === 0) {
					out = {
						blocks: unusable.blocks + skipped.blocks,
						settings: unusable.settings + skipped.settings,
						socialNetworks: unusable.socialNetworks + skipped.socialNetworks,
						messages: unusable.messages,
					};
				}
				done += request.contactSubmissions?.length ?? 0;
			}
			if (total(out) === 0) notify.success("Backup restored");
			else if (isGone.current) {
				notify.success(`Backup restored, except ${inWords(out)} LinkDen couldn't use.`);
			} else {
				setLeftOut(out);
				setIsResultOpen(true);
			}
		} finally {
			window.removeEventListener("beforeunload", askToStay);
			setProgress("");
			// What was sent goes too.
			send.reset();
			// A restore can change every screen, and a failed one may have done a part.
			void qc.invalidateQueries();
		}
	};
	// One request for the whole restore, so the page knows that it runs between two groups,
	// and after it was left and opened again. The file does not stay in memory afterwards.
	const run = useMutation({ mutationFn: restore, meta: dataWrite("restore"), gcTime: 0 });

	return (
		<>
			<div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
				<div className="min-w-0 space-y-2">
					<Button
						variant="outline"
						// At 200% text on a narrow phone the icon has no room beside "Downloading…", so
						// the two labels inside (the button's grandchildren) may wrap.
						className={`${WRAPS} *:*:flex-wrap`}
						loading={isDownloading}
						loadingText="Downloading…"
						aria-describedby="backup-hint"
						onClick={() =>
							download().then(
								({ isTooBig, message }) => {
									if (tellDialog) return;
									if (isTooBig) notify.error(message);
									else notify.success(message);
								},
								(error: unknown) => {
									if (tellDialog) return;
									notify.error(
										mutationErrorMessage(error, "Couldn't download the backup. Try again."),
									);
								},
							)
						}
					>
						<Download aria-hidden="true" />
						Download backup
					</Button>
					<p id="backup-hint" className="text-helper text-muted-foreground">
						Includes blocks, settings, social links and messages, so keep the file private. Images,
						passwords and keys are not in it. Keep your own copies of your images.
					</p>
				</div>
				<FileButton
					ref={restoreButton}
					label="Restore from a backup…"
					hint="Choose a .json file you downloaded here, up to 64 MB. You'll see how much is in it before anything changes."
					loading={isRestoring && !isAsking}
					loadingText="Restoring…"
					blocked={waitReason}
					onFile={async (file) => {
						const backup = await read.mutateAsync(file).finally(read.reset);
						if ("problem" in backup) return backup.problem;
						chosen.current = backup;
						setCounts({
							usable: sizes(backup.data),
							unusable: backup.unusable,
							isInParts: restoreRequests(backup.data).length > 1,
							hasExpired: hasExpiredMessages(backup.data),
						});
						setIsAsking(true);
						return null;
					}}
				/>
			</div>

			<ConfirmDialog
				open={isAsking}
				onOpenChange={(open) => {
					setIsAsking(open);
					if (!open) chosen.current = null;
				}}
				title="Restore this backup?"
				description={
					counts
						? [
								[
									`This file has ${inWords(sum(counts.usable, counts.unusable))}.`,
									total(counts.unusable) > 0 &&
										`${inWords(counts.unusable)} can't be read and ${total(counts.unusable) === 1 ? "is" : "are"} left out.`,
								],
								[
									"Blocks, settings and social links that match are replaced by the copy in the file, and new ones are added.",
									counts.usable.messages > 0 && "Messages you already have stay as they are.",
									counts.hasExpired &&
										`Messages more than ${DEFAULT_RETENTION.contactsDays} days old are added, but the daily cleanup deletes them again. Keep the file if you need them.`,
									counts.hasExpired ? "The restore itself deletes nothing." : "Nothing is deleted.",
								],
								[
									// A file with only messages replaces nothing.
									counts.usable.blocks + counts.usable.settings + counts.usable.socialNetworks >
										0 &&
										"You can't undo this. To keep a copy of your page as it is now, cancel and download a backup first.",
								],
								[
									"Images aren't in the file, so they show only if they are still on this server. Your password and saved keys aren't in it either, and stay as they are.",
								],
								[
									mode === "direct" &&
										(counts.isInParts
											? "Your page changes before all the messages are restored."
											: "Your page changes as soon as the restore finishes."),
									mode === "static" && "Publish afterwards to update your page.",
									!mode &&
										(counts.isInParts
											? "Your page may change before all the messages are restored."
											: "Your page may change as soon as the restore finishes."),
									counts.isInParts && "Keep this tab open until it finishes.",
								],
							]
								// `ConfirmDialog` starts a new paragraph at a blank line.
								.map((sentences) => sentences.filter(Boolean).join(" "))
								.join("\n\n")
						: ""
				}
				confirmLabel="Restore backup"
				pendingLabel={progress ? `Restoring ${progress}…` : "Restoring…"}
				progress={progress && `${progress} messages restored`}
				errorMessage={restoreError}
				onConfirm={() => {
					if (waitReason) throw new MustWait(waitReason);
					return chosen.current ? run.mutateAsync(chosen.current).finally(run.reset) : undefined;
				}}
				// The result dialog opens as this one closes, and focus belongs in it.
				finalFocus={() => doneButton.current ?? restoreButton.current}
			/>

			{/* Not a toast: the counts stay until the person has read them. */}
			<Dialog
				open={isResultOpen}
				disablePointerDismissal
				onOpenChange={(open, details) => {
					if (!open) details.cancel();
				}}
			>
				<DialogContent showCloseButton={false} finalFocus={restoreButton}>
					<DialogHeader className="pe-0">
						<DialogTitle>Backup restored, with some items left out</DialogTitle>
						<DialogDescription>LinkDen couldn't use these:</DialogDescription>
					</DialogHeader>
					<ul className="list-disc space-y-1 ps-5">
						{leftOut && leftOut.blocks > 0 && <li>{count(leftOut.blocks, "block", "blocks")}</li>}
						{leftOut && leftOut.settings > 0 && (
							<li>{count(leftOut.settings, "setting", "settings")}</li>
						)}
						{leftOut && leftOut.socialNetworks > 0 && (
							<li>{count(leftOut.socialNetworks, "social link", "social links")}</li>
						)}
						{leftOut && leftOut.messages > 0 && (
							<li>{count(leftOut.messages, "message", "messages")}</li>
						)}
					</ul>
					<DialogFooter>
						<Button ref={doneButton} onClick={() => setIsResultOpen(false)}>
							Done
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

// ─── Version ───────────────────────────────────────────────────────────────

/** The running version and whether a newer one is out. */
export function VersionSection() {
	const qc = useQueryClient();
	const { data, isError } = useQuery({ ...trpc.version.checkUpdate.queryOptions(), retry: false });
	const [isChecking, setIsChecking] = useState(false);
	const [hasFailed, setHasFailed] = useState(false);

	const check = async () => {
		setHasFailed(false);
		setIsChecking(true);
		try {
			// `force` skips the server's cache, which keeps an answer for hours.
			const answer = await qc.fetchQuery({
				...trpc.version.checkUpdate.queryOptions({ force: true }),
				staleTime: 0,
				retry: false,
			});
			qc.setQueryData(trpc.version.checkUpdate.queryOptions().queryKey, answer);
		} catch {
			setHasFailed(true);
		} finally {
			setIsChecking(false);
		}
	};

	const newer = data?.status === "ok" && data.hasUpdate ? data : null;
	let result = "";
	if (isChecking) result = "Checking…";
	else if (hasFailed || (data ? data.status === "unavailable" : isError)) {
		result = "Couldn't check for updates. Try again later.";
	} else if (newer) result = `Version ${newer.latest} is available`;
	else if (data) result = "You have the latest version";

	return (
		<div className="space-y-4">
			<dl className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-ui">
				<dt className="grow basis-36">Your version</dt>
				<dd className="font-mono">{data?.current ?? process.env.NEXT_PUBLIC_APP_VERSION}</dd>
			</dl>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<Button
					variant="outline"
					className={WRAPS}
					loading={isChecking}
					onClick={() => void check()}
				>
					Check for updates
				</Button>
				<div role="status" className="text-helper">
					{result}
				</div>
				{newer?.releaseUrl && !isChecking && !hasFailed && (
					<a
						href={newer.releaseUrl}
						target="_blank"
						rel="noopener"
						className={`${LINK} text-helper`}
					>
						See what's new in {newer.latest}
						<ArrowUpRight className="size-3.5" aria-hidden="true" />
						<span className="sr-only"> (opens in new tab)</span>
					</a>
				)}
			</div>
			<a
				href="https://github.com/MrDemonWolf/linkden"
				target="_blank"
				rel="noopener"
				className={`${LINK} text-helper`}
			>
				Source code on GitHub
				<ArrowUpRight className="size-3.5" aria-hidden="true" />
				<span className="sr-only"> (opens in new tab)</span>
			</a>
		</div>
	);
}
