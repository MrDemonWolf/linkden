"use client";

import {
	closestCenter,
	DndContext,
	type DragEndEvent,
	DragOverlay,
	KeyboardSensor,
	MeasuringStrategy,
	type Modifier,
	PointerSensor,
	type UniqueIdentifier,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
	arrayMove,
	SortableContext,
	sortableKeyboardCoordinates,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { env } from "@linkden/env/web";
import { type CreateBlockInput, MAX_BLOCKS } from "@linkden/validators/blocks";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import {
	type ComponentProps,
	memo,
	type ReactNode,
	type RefObject,
	Suspense,
	useCallback,
	useDeferredValue,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { BlockEditPanel } from "@/components/admin/builder/block-edit-panel";
import { BlockEditSheet } from "@/components/admin/builder/block-edit-sheet";
import {
	type BlockSaveRequest,
	type BlockSaveResult,
	hasBlockEditChanges,
} from "@/components/admin/builder/block-edit-state";
import {
	addDraftsError,
	addDraftsLabel,
	addedText,
	addResultText,
	alreadyDeletedText,
	deleteBody,
	deletedText,
	deleteTitle,
	draftsText,
	dragAnnouncements,
	FULL_PAGE,
	goneText,
	isFullPageError,
	movedText,
	notRestoredText,
	orderNote,
	placeText,
	restoredText,
	restoreError,
	SLOW,
	visibilityText,
} from "@/components/admin/builder/block-messages";
import {
	type AddSource,
	BlockPicker,
	type NewBlock,
} from "@/components/admin/builder/block-picker";
import {
	type BlockMove,
	BlockRow,
	type BlockRowAction,
	BlockRowCopy,
	useFocusedLeave,
} from "@/components/admin/builder/block-row";
import { useScheduleNow } from "@/components/admin/builder/block-schedule";
import {
	BLOCK_FILTERS,
	type BlockFilter,
	blockFacts,
	blockName,
	matchesFilter,
	matchesText,
	needsText,
	type Settings,
} from "@/components/admin/builder/block-status";
import {
	type Block,
	DEFAULT_BLOCK_CONFIG,
	generateId,
} from "@/components/admin/builder/builder-constants";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { EmptyState } from "@/components/admin/empty-state";
import { LoadError } from "@/components/admin/load-error";
import type { PreviewBlock } from "@/components/admin/page-preview";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { mutationErrorMessage, saveFailure } from "@/components/admin/settings/mutation-error";
import { LoadingRegion, SkeletonRows } from "@/components/admin/skeleton-rows";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useBusyLock } from "@/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { LG_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { prefersReducedMotion } from "@/hooks/use-reduced-motion";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { requestDiscard } from "@/hooks/use-unsaved-changes";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { before, SAVE_TIMEOUT_MS, saveResultText } from "@/lib/save-result";
import { trpc } from "@/utils/trpc";

/** The find field shows from the next block on. */
const LONG_LIST = 20;

/** What a new block is called at first. The others show their type until they get a title. */
const FIRST_TITLE: Partial<Record<string, string>> = {
	connect: "Contact me",
	vcard: "Save contact",
};

const SCREEN_READER_INSTRUCTIONS = {
	draggable:
		"To reorder a block, press Space or Enter to pick it up. Use the up and down arrow keys to move it, then press Space or Enter to drop it, or Escape to cancel. The More actions menu can move it too.",
};

/** The toast that says a new block is a draft. */
const addedToastId = (id: string) => `added:${id}`;
/** One failure of each action at a time, which ends when that action works. */
const failedToastId = (
	action: "add" | "publish" | "order" | `copy:${string}` | `switch:${string}` | `delete:${string}`,
) => `failed:${action}`;

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;
const errorCode = (error: unknown) =>
	(error as { data?: { code?: string } | null } | null)?.data?.code;

/** Every stored field, for Duplicate and Undo. */
const storedFields = (block: Block) =>
	({
		type: block.type as CreateBlockInput["type"],
		title: block.title ?? undefined,
		url: block.url ?? undefined,
		icon: block.icon ?? undefined,
		embedType: (block.embedType as CreateBlockInput["embedType"]) ?? undefined,
		embedUrl: block.embedUrl ?? undefined,
		isEnabled: block.isEnabled,
		scheduledStart: block.scheduledStart ?? undefined,
		scheduledEnd: block.scheduledEnd ?? undefined,
		config: block.config ?? undefined,
	}) satisfies Partial<CreateBlockInput>;

/** A press on "Move", or a drop. */
interface Move {
	block: Block;
	isSpoken: boolean;
}
/** The order the person made, and the moves that made it since the last stored one. */
interface PendingOrder {
	ids: readonly string[];
	moves: readonly Move[];
}

/**
 * The rows with the moves that wait laid over them. Only the moved rows change place. All others
 * stay in the order they came in, so a change from another tab is kept. A moved row stands behind
 * the one before it in `ids`, or stays last. The rows share out the position numbers they had, with
 * the gaps that a delete leaves, so a row that no move passed keeps its number and is the same
 * object. Only two rows with one number give the later one the next number.
 */
function withOrder(rows: Block[], { ids, moves }: PendingOrder): Block[] {
	const byId = new Map(rows.map((row) => [row.id, row]));
	const isMoved = new Set(moves.map((move) => move.block.id));
	const next = rows.filter((row) => !isMoved.has(row.id));
	const lastStill = ids.findLastIndex((id) => byId.has(id) && !isMoved.has(id));
	let before: Block | undefined;
	ids.forEach((id, index) => {
		const row = byId.get(id);
		if (!row) return;
		if (isMoved.has(id)) {
			const place = before ? next.indexOf(before) + 1 : 0;
			next.splice(index > lastStill ? next.length : place, 0, row);
		}
		before = row;
	});
	let position = -1;
	return next.map((row, index) => {
		position = Math.max(position + 1, rows[index]?.position ?? 0);
		return row.position === position ? row : { ...row, position };
	});
}

/** What was pressed and has no answer yet. */
interface Pressed {
	order: PendingOrder | null;
	/** By block id. Each press is an object of its own, so an answer knows if a later one came. */
	shown: ReadonlyMap<string, { isEnabled: boolean }>;
}
const NOTHING_PRESSED: Pressed = { order: null, shown: new Map() };

const NOTHING_UNDERWAY: ReadonlySet<string> = new Set();

/** The list on screen: what the server gave, with the presses laid over it. */
function withPressed(rows: Block[], { order, shown }: Pressed): Block[] {
	const ordered = order ? withOrder(rows, order) : rows;
	if (shown.size === 0) return ordered;
	return ordered.map((row) => {
		const isEnabled = shown.get(row.id)?.isEnabled ?? row.isEnabled;
		return isEnabled === row.isEnabled ? row : { ...row, isEnabled };
	});
}

/** The list with one block put in at its position, as the server does it. */
function withBlock(rows: Block[], block: Block): Block[] {
	// A read was faster than the answer: it has the block, maybe newer, and the others made room.
	if (rows.some((row) => row.id === block.id)) return rows;
	return [
		...rows.map((row) =>
			row.position >= block.position ? { ...row, position: row.position + 1 } : row,
		),
		block,
	].sort((a, b) => a.position - b.position);
}

/**
 * Whether the person still waits for an answer: the focus is where the press left it, or nowhere.
 * Any other place means they went on, and then an answer moves nothing. `main` is nowhere too:
 * a pressed button gets no focus in Safari, and the page around it does.
 */
function isWaiting(isOurs: (active: Element) => boolean): boolean {
	const active = document.activeElement;
	return !active || active.matches("body, main") || isOurs(active);
}

/** The columns that only a write to the list changes. */
const listFields = ({ isEnabled, position, status }: Block) => ({ isEnabled, position, status });
/** The block with the switch, the place and the draft state that it has in the list. */
const asListed = (block: Block, rows: Block[]): Block => ({
	...block,
	...listFields(rows.find((row) => row.id === block.id) ?? block),
});

/** After a cache change: long enough for the list to be drawn again. */
const nextDraw = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type FindTarget = () => HTMLElement | null | undefined;

const isInWindow = (element: Element) => {
	const { top, bottom } = element.getBoundingClientRect();
	return bottom >= 0 && top <= window.innerHeight;
};

/**
 * Moves focus after the thing that held it has gone. It waits for a dialog, sheet,
 * menu or toast to close, because closing gives focus back too. Without `force`
 * it leaves focus alone when the person has moved on. `landed` is where it put the
 * focus last, and `gone`: the block whose row had left the list, if that was why.
 * Without `scroll` the window stays where it is.
 */
function usePlaceFocus() {
	const frame = useRef(0);
	const isGone = useRef(false);
	const landed = useRef<{ at: HTMLElement; gone?: string } | null>(null);
	useLayoutEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
			cancelAnimationFrame(frame.current);
		};
	}, []);
	const placeFocus = useCallback(
		(
			find: FindTarget,
			{
				force = false,
				scroll = true,
				gone,
			}: { force?: boolean; scroll?: boolean; gone?: string } = {},
		) => {
			if (isGone.current) return;
			cancelAnimationFrame(frame.current);
			let left = 60;
			const step = () => {
				const active = document.activeElement;
				const isLost = !active || active === document.body;
				const isInLayer = active?.closest(
					"[role=dialog], [role=alertdialog], [role=menu], [data-sonner-toaster]",
				);
				if (!isLost && !isInLayer && !force) return;
				if (!isInLayer) {
					const target = find();
					target?.focus({ preventScroll: true });
					if (target && document.activeElement === target) {
						landed.current = { at: target, gone };
						if (scroll) target.scrollIntoView?.({ block: "nearest" });
						return;
					}
				}
				left -= 1;
				if (left > 0) frame.current = requestAnimationFrame(step);
			};
			frame.current = requestAnimationFrame(step);
		},
		[],
	);
	return { placeFocus, landed };
}

/** A part of the page that says when it leaves with the focus inside. */
function Leaving({
	onFocusedLeave,
	...props
}: ComponentProps<"div"> & { onFocusedLeave: () => void }) {
	const box = useRef<HTMLDivElement>(null);
	useFocusedLeave(box, onFocusedLeave);
	return <div {...props} ref={box} />;
}

/**
 * Follows `?filter=drafts` from the publishing control and `?add=connect` from the
 * Inbox. A link to the same page only changes the address, so this watches it. In
 * its own Suspense boundary, so only this part opts out of prerendering.
 */
function AddressSync({ onDrafts, onAdd }: { onDrafts: () => void; onAdd: () => void }) {
	const params = useSearchParams();
	const wantsDrafts = params.get("filter") === "drafts";
	const wantsForm = params.get("add") === "connect";
	useEffect(() => {
		if (wantsDrafts) onDrafts();
	}, [wantsDrafts, onDrafts]);
	useEffect(() => {
		if (wantsForm) onAdd();
	}, [wantsForm, onAdd]);
	return null;
}

/** Takes the request out of the address, so the next press of the same link is a change again. */
function clearAddress() {
	if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
}

/** The last write to the list. Kept as long as the cache, so leaving the page keeps the order too. */
const lastWrites = new WeakMap<QueryClient, Promise<unknown>>();
/**
 * How often each message that several blocks share has come up. A press ends only one that was
 * there before it. Outside the page, as `lastWrites`: a press can wait while the page is left.
 */
const failures = { add: 0, publish: 0, order: 0 };

/** Page → Blocks: the list, the picker and the editor of one block. */
export default function LinksBlocksPage() {
	const qc = useQueryClient();
	const listKey = trpc.blocks.list.queryKey();
	const blocksQuery = useQuery(trpc.blocks.list.queryOptions());
	// The cache holds only what the server answered, so every read may replace it. What was
	// pressed since lies beside it, and is dropped when its answer is in the cache.
	const [pressed, setPressed] = useState(NOTHING_PRESSED);
	const blocks = useMemo(
		() => withPressed((blocksQuery.data as Block[] | undefined) ?? [], pressed),
		[blocksQuery.data, pressed],
	);
	const isLoaded = blocksQuery.data !== undefined;
	const settings = useQuery(trpc.settings.getAll.queryOptions()).data;
	const effect = useSaveEffect();
	// The block editor and the picker stand in the page from 1024px and in a sheet below.
	const isLg = useMediaQuery(LG_QUERY, true);

	/** The count makes a new element, so the same words twice in a row are read out twice. */
	const [status, setStatusLine] = useState({ text: "", count: 0 });
	const setStatus = (text: string) => setStatusLine((last) => ({ text, count: last.count + 1 }));
	const [filter, setFilter] = useState<BlockFilter>("all");
	const [findText, setFindText] = useState("");
	/** What the list goes by. It may follow a little later, so typing never waits for the rows. */
	const listText = useDeferredValue(findText).trim();
	const [picker, setPicker] = useState<"paste" | "connect" | null>(null);
	const [address, setAddress] = useState("");
	const [adding, setAdding] = useState<AddSource | null>(null);
	/** The stored block the open editor stands on, and the edits made to it. */
	const [editing, setEditing] = useState<Block | null>(null);
	const [edits, setEdits] = useState<Partial<Block> | null>(null);
	const [asked, setAsked] = useState<Block | null>(null);
	const [isAsking, setIsAsking] = useState(false);
	const [isAddingDrafts, setIsAddingDrafts] = useState(false);

	const isFinding = listText !== "";
	const lockNote = orderNote(filter !== "all", isFinding);
	const isEmpty = isLoaded && blocks.length === 0;
	const isFull = blocks.length >= MAX_BLOCKS;
	const visible = useMemo(
		() => blocks.filter((block) => matchesFilter(block, filter) && matchesText(block, listText)),
		[blocks, filter, listText],
	);
	const hasPageEditor = editing !== null && isLg;
	// Once there, the find field stays: it must not go while someone types in it.
	const [hasFind, setHasFind] = useState(false);
	if (blocks.length > LONG_LIST && !hasFind) setHasFind(true);

	/** The time the rows read their schedules at. It moves on when a block starts or ends. */
	const now = useScheduleNow(blocks);

	// Requests and toasts answer long after the render that started them.
	const latest = useRef({ effect, settings, visible, editing });
	useLayoutEffect(() => {
		latest.current = { effect, settings, visible, editing };
	});

	// ── The list ────────────────────────────────────────────────────────────
	/** The same presses as in the state, from the moment of the press. */
	const pressedNow = useRef(pressed);
	const press = (change: Partial<Pressed>) => {
		pressedNow.current = { ...pressedNow.current, ...change };
		setPressed(pressedNow.current);
	};
	/** What the server has, as far as this tab knows. */
	const storedRows = () => qc.getQueryData<Block[]>(listKey) ?? [];
	/** What the person sees. */
	const shownRows = () => withPressed(storedRows(), pressedNow.current);
	/** Puts an answer into the cache. Stops a read on its way, which would put the old list back. */
	const changeRows = async (change: (rows: Block[]) => Block[]) => {
		await qc.cancelQueries({ queryKey: listKey });
		qc.setQueryData<Block[]>(listKey, (rows) => rows && change(rows));
	};
	const patchRow = (id: string, patch: Partial<Block>) =>
		changeRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	/** The list from the server, from a read that starts now. Given up at the deadline: the writes behind it wait. */
	const readRows = async (deadline = Date.now() + SAVE_TIMEOUT_MS) => {
		await qc.cancelQueries({ queryKey: listKey });
		const rows = await before(
			deadline,
			qc.fetchQuery({ ...trpc.blocks.list.queryOptions(), staleTime: 0 }),
		).catch((error) => {
			// Drops an answer that comes too late. Left alone, it would also hold up every later read.
			void qc.cancelQueries({ queryKey: listKey });
			throw error;
		});
		return rows as unknown as Block[];
	};
	const refresh = ({ hasRows = false } = {}) => {
		// Just read: a second read would only be one more that can fail.
		if (!hasRows) void qc.invalidateQueries({ queryKey: listKey });
		void qc.invalidateQueries({ queryKey: trpc.blocks.hasDraft.queryKey() });
	};
	/**
	 * One write to the list after the other, each with its answer in the cache before the next
	 * one starts. So places and orders are always worked out from what the server has.
	 */
	const write = <T,>(run: () => Promise<T>): Promise<T> => {
		const answer = (lastWrites.get(qc) ?? Promise.resolve()).then(() => run());
		lastWrites.set(
			qc,
			answer.catch(() => {}),
		);
		return answer;
	};
	/**
	 * For a press that shows at once. An add, a duplicate or a delete before it can wait without
	 * end, so after 30 seconds without its turn the press is given up and never sent.
	 */
	const writeInTime = (run: () => Promise<void>, giveUp: (error: unknown) => void) => {
		let isLate = false;
		const timer = setTimeout(() => {
			isLate = true;
			giveUp(new DOMException("The save timed out", "TimeoutError"));
			refresh();
		}, SAVE_TIMEOUT_MS);
		void write(async () => {
			clearTimeout(timer);
			if (!isLate) await run();
		});
	};

	const createBlock = useMutation(trpc.blocks.create.mutationOptions());
	const updateBlock = useMutation(trpc.blocks.update.mutationOptions());
	const deleteBlock = useMutation(trpc.blocks.delete.mutationOptions());
	const toggleEnabled = useMutation(trpc.blocks.toggleEnabled.mutationOptions());
	const reorderBlocks = useMutation(trpc.blocks.reorder.mutationOptions());
	const publishAll = useMutation(trpc.blocks.publishAll.mutationOptions());

	/** In static mode the first change since the last publish says what is left to do. */
	const noteUnpublished = (block: Block) => {
		if (!latest.current.effect.canPublish || block.status === "draft") return;
		const statusKey = trpc.publication.status.queryKey();
		if (qc.getQueryData(statusKey)?.hasUnpublishedChanges === true) return;
		// The answer of the server follows. The next change may come before it.
		qc.setQueryData(statusKey, (now) => now && { ...now, hasUnpublishedChanges: true });
		notify.saved("Changes saved", { canPublish: true });
	};

	// ── Focus ───────────────────────────────────────────────────────────────
	const { placeFocus, landed } = usePlaceFocus();
	const root = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLUListElement>(null);
	const addButton = useRef<HTMLButtonElement>(null);
	const emptyHeading = useRef<HTMLHeadingElement>(null);
	// Not a selector: an imported block's id can hold any character.
	const rowOf = (id: string) =>
		Array.from(list.current?.children ?? []).find(
			(row) => row.getAttribute("data-block-id") === id,
		);
	const editButtonOf = (id: string) =>
		rowOf(id)?.querySelector<HTMLElement>("[data-edit-block]") ?? null;
	const menuButtonOf = (id: string) =>
		rowOf(id)?.querySelector<HTMLElement>("[data-block-menu]") ?? null;
	const switchOf = (id: string) => rowOf(id)?.querySelector<HTMLElement>("[role=switch]") ?? null;
	const handleOf = (id: string) =>
		rowOf(id)?.querySelector<HTMLElement>("[data-block-handle]") ?? null;
	const inPage = (selector: string) => root.current?.querySelector<HTMLElement>(selector) ?? null;
	/** The empty page has no Add block. */
	const addOrHeading = () => addButton.current ?? emptyHeading.current;
	const allChipOrAdd = () => inPage('[data-filter="all"]') ?? addOrHeading();
	/**
	 * Takes a press on a block back after it failed. Focus that is still on the pressed control,
	 * or where it went when this press took the row away, goes to that control, so it can be tried
	 * again. The window follows only when the focus was in view. A person who went on is left
	 * alone, and so is the focus that another press sent somewhere.
	 */
	const takeBack = (id: string | undefined, undo: () => void, pressedControl: FindTarget) => {
		const active = document.activeElement;
		const sent = landed.current;
		const isOurs =
			active !== null &&
			(active === pressedControl() ||
				(id !== undefined && sent?.gone === id && active === sent.at));
		const scroll = isOurs && isInWindow(active);
		// Drawn now: the control must be in its old place before the focus and the window follow.
		flushSync(undo);
		if (isOurs) placeFocus(pressedControl, { force: true, scroll });
	};
	/** For a row that left the list: the one in its place, else the last, else what stands there instead. */
	const landing = (id: string, index: number) => {
		const rows = Array.from(list.current?.children ?? []).filter(
			(row) => row.getAttribute("data-block-id") !== id,
		);
		const row = rows[Math.min(Math.max(index, 0), rows.length - 1)];
		return (
			row?.querySelector<HTMLElement>("[data-edit-block]") ??
			inPage("[data-show-all] button") ??
			emptyHeading.current ??
			addButton.current
		);
	};

	// ── Filters ─────────────────────────────────────────────────────────────
	const counts = Object.fromEntries(
		BLOCK_FILTERS.map(({ id }) => [id, blocks.filter((block) => matchesFilter(block, id)).length]),
	) as Record<BlockFilter, number>;
	const chooseFilter = (next: BlockFilter) => {
		visit.current += 1;
		setFilter(next);
		clearAddress();
	};
	const showAll = () => {
		chooseFilter("all");
		setFindText("");
	};

	// ── The editor ──────────────────────────────────────────────────────────
	/** Where the list was when the editor opened. */
	const opened = useRef({ scrollY: 0, index: 0 });
	/** A pasted link's title is a guess: selected, so typing replaces it. */
	const selectsTitle = useRef(false);
	/** What the unfinished save of each block is writing. The list still has the old values. */
	const saves = useRef(
		new Map<string, { data: Partial<Block>; wasReopened: boolean; wasSwitched: boolean }>(),
	);
	/** The open block, from the moment of the press. A late callback asks it if it is still meant. */
	const openId = useRef<string | null>(null);
	/** Goes up whenever the person opens, leaves or changes something, so a slow add knows it is late. */
	const visit = useRef(0);
	useEffect(
		() => () => {
			visit.current += 1;
		},
		[],
	);

	/** Only with no block open, or after `requestDiscard("block")` said yes. */
	const showEditor = (block: Block) => {
		visit.current += 1;
		openId.current = block.id;
		opened.current = {
			scrollY: window.scrollY,
			index: visible.findIndex((row) => row.id === block.id),
		};
		const sent = saves.current.get(block.id);
		if (sent) sent.wasReopened = true;
		setEdits(null);
		setEditing(sent ? { ...block, ...sent.data } : block);
	};
	const openEditor = async (block: Block) => {
		if (openId.current === block.id) return;
		// On its way out: the answer would take what is typed with it.
		if (underwayNow.current.has(`undo:${block.id}`)) return;
		if (openId.current !== null && !(await requestDiscard("block"))) return;
		selectsTitle.current = false;
		showEditor(block);
	};
	const closeEditor = () => {
		// A sheet calls this after it has slid away. Another block may be open by then.
		if (!editing || openId.current !== editing.id) return;
		openId.current = null;
		const { id } = editing;
		// A sheet has given focus to its opener, which may be another control or gone.
		const isOurs =
			!isLg || isWaiting((active) => !!active.closest("[data-block-editor], [role=alertdialog]"));
		setEditing(null);
		setEdits(null);
		placeFocus(() => editButtonOf(id) ?? landing(id, opened.current.index), { force: isOurs });
	};
	// The page is as tall as what it shows: the editor starts at the top, and the list
	// comes back where it was.
	const hadPageEditor = useRef(false);
	useLayoutEffect(() => {
		if (hasPageEditor === hadPageEditor.current) return;
		hadPageEditor.current = hasPageEditor;
		// The editor adds a history entry after this (`useBackToClose`). Stepping back over it
		// makes the browser restore the scroll position of now, on top of ours.
		window.history.scrollRestoration = "manual";
		window.scrollTo({ top: hasPageEditor ? 0 : opened.current.scrollY, behavior: "instant" });
		const reset = () => {
			window.history.scrollRestoration = "auto";
		};
		const timer = hasPageEditor ? undefined : setTimeout(reset, 500);
		return () => {
			clearTimeout(timer);
			reset();
		};
	}, [hasPageEditor]);

	const announceSave = (block: Block) => {
		notify.dismiss(addedToastId(block.id));
		const now = latest.current;
		const facts = blockFacts(block, now.settings);
		const text = saveResultText({ ...now.effect, audience: "visitors", block: facts });
		notify.success(text, {
			id: SAVED_TOAST_ID,
			action:
				facts.isDraft && !facts.missing
					? { label: "Add to page", onClick: () => void addOneToPage(block.id) }
					: undefined,
		});
	};

	/** Says what was saved, or puts the draft on the page, which says it too. */
	const finishSave = (block: Block, add?: true) => {
		if (add && block.status === "draft" && needsText(block) === null) void addOneToPage(block.id);
		else announceSave(block);
	};

	const saveBlock = async (
		data: Partial<Block>,
		{ changes, base, add }: BlockSaveRequest,
	): Promise<BlockSaveResult> => {
		const from = latest.current.editing;
		if (!from) return { status: "deleted" };
		if (Object.keys(changes).length === 0) {
			const block = asListed(from, shownRows());
			// A pasted link that needs no edit still gets its next step.
			if (block.status === "draft") finishSave(block, add);
			return { status: "saved", block };
		}
		const attempt = { data, wasReopened: false, wasSwitched: false };
		const atSend = storedRows().find((row) => row.id === from.id);
		saves.current.set(from.id, attempt);
		mark([`save:${from.id}`], true);
		/** Closed and opened again meanwhile: that editor stands on what was sent, not on this. */
		const standOn = (block: Block) => {
			if (attempt.wasReopened && openId.current === from.id) setEditing(block);
		};
		const stored = async (row: Partial<Block>) => {
			// Saving doesn't wait for the list's writes. What the list learned since the save was
			// sent stays. For the rest this answer is the newest: another tab may have changed it.
			const { isEnabled, status } = { ...from, ...row };
			await changeRows((rows) =>
				rows.map((old) => {
					if (old.id !== from.id) return old;
					const isSwitchNewer = attempt.wasSwitched || old.isEnabled !== atSend?.isEnabled;
					return {
						...old,
						...row,
						isEnabled: isSwitchNewer ? old.isEnabled : isEnabled,
						status: old.status !== atSend?.status ? old.status : status,
						position: old.position,
					};
				}),
			);
			// From the list as it is now, with a press on the switch that still waits.
			const block = asListed({ ...from, ...row }, shownRows());
			finishSave(block, add);
			refresh();
			standOn(block);
			return { status: "saved", block } as const;
		};
		try {
			const row = await updateBlock.mutateAsync({ id: from.id, ...changes, base } as Parameters<
				typeof updateBlock.mutateAsync
			>[0]);
			return await stored({ ...data, ...(row as unknown as Block) });
		} catch (error) {
			if (errorCode(error) === "NOT_FOUND") {
				refresh();
				return { status: "deleted" };
			}
			if (errorCode(error) !== "CONFLICT") {
				standOn(from);
				return { status: "failed", failure: saveFailure(error) };
			}
			try {
				// In the queue: the answer to another write would stop this read. An add before it can
				// wait without end, so the wait for the turn counts too.
				const deadline = Date.now() + SAVE_TIMEOUT_MS;
				const rows = await before(
					deadline,
					write(async () => {
						// The timer of `before` runs late in a hidden tab, so this can be the first to know.
						if (Date.now() >= deadline) {
							throw new DOMException("The save timed out", "TimeoutError");
						}
						return readRows(deadline);
					}),
				);
				const newest = rows.find((row) => row.id === from.id);
				if (!newest) return { status: "deleted" };
				// An earlier try did arrive, or both places saved the same.
				if (!hasBlockEditChanges(newest, { ...newest, ...changes })) return await stored(newest);
				standOn(newest);
				return { status: "conflict", newest };
			} catch (loadError) {
				standOn(from);
				return { status: "failed", failure: saveFailure(loadError) };
			}
		} finally {
			saves.current.delete(from.id);
			mark([`save:${from.id}`], false);
		}
	};

	// ── Adding ──────────────────────────────────────────────────────────────
	/** The picker makes way for the editor, so focus does not go back to "Add block". */
	const leavesPicker = useRef(false);
	const openPicker = (first: "paste" | "connect") => {
		visit.current += 1;
		leavesPicker.current = false;
		setPicker(first);
	};
	const closePicker = () => {
		visit.current += 1;
		setPicker(null);
	};
	const closePagePicker = () => {
		closePicker();
		addButton.current?.focus();
	};
	useBackToClose(picker !== null && !isLg && isLoaded && !isEmpty, closePicker);

	/** Two presses can come before the first one is drawn. */
	const isAdding = useRef(false);
	const addBlock = async (source: AddSource, { type, title, url }: NewBlock) => {
		if (isAdding.current) return;
		isAdding.current = true;
		setAdding(source);
		const from = visit.current;
		const typed = address;
		const failuresAtPress = failures.add;
		try {
			const block = await write(async () => {
				const created = await createBlock.mutateAsync({
					id: generateId(),
					type,
					title: title ?? FIRST_TITLE[type] ?? "",
					url,
					position: storedRows().length,
					isEnabled: true,
					config: JSON.stringify(DEFAULT_BLOCK_CONFIG[type]),
				});
				const row = created as unknown as Block;
				await changeRows((rows) => withBlock(rows, row));
				// A move made meanwhile doesn't know the block. It belongs at the end, not behind
				// the row that was last before the move.
				const { order } = pressedNow.current;
				if (order && !order.ids.includes(row.id)) {
					press({ order: { ...order, ids: [...order.ids, row.id] } });
				}
				return row;
			});
			if (failures.add === failuresAtPress) notify.dismiss(failedToastId("add"));
			refresh();
			setAddress((text) => (text === typed ? "" : text));
			notify.success(addedText(type), {
				id: addedToastId(block.id),
				action: { label: "Undo", onClick: () => void undoAdd(block) },
			});
			// The answer opens its block only for a person who waited for it.
			if (
				from === visit.current &&
				openId.current === null &&
				isWaiting((active) => !!pickerFrame()?.contains(active))
			) {
				showAll();
				leavesPicker.current = true;
				closePicker();
				selectsTitle.current = url !== undefined;
				showEditor(block);
				opened.current.index = shownRows().length - 1;
			}
		} catch (error) {
			failures.add += 1;
			notify.error(
				isFullPageError(error)
					? FULL_PAGE
					: mutationErrorMessage(error, "Couldn't add the block. Try again."),
				{ id: failedToastId("add") },
			);
			if (isFullPageError(error)) refresh();
			// The empty page went meanwhile, with the focus: another tab added a block.
			if (!pickerFrame()) placeFocus(addOrHeading);
		}
		isAdding.current = false;
		setAdding(null);
	};

	/** `add:{id}`, `copy:{id}`, `save:{id}` and `undo:{id}` of the requests on their way, from the moment of the press. */
	const [underway, setUnderway] = useState<ReadonlySet<string>>(NOTHING_UNDERWAY);
	const underwayNow = useRef(underway);
	const mark = (keys: string[], isOn: boolean) => {
		const next = new Set(underwayNow.current);
		for (const key of keys) isOn ? next.add(key) : next.delete(key);
		underwayNow.current = next;
		setUnderway(next);
	};

	const duplicate = async (block: Block) => {
		const key = `copy:${block.id}`;
		if (underwayNow.current.has(key)) return;
		mark([key], true);
		// The copy may not match the filter. Now, not at the answer: by then it may be another one.
		showAll();
		try {
			const copy = await write(async () => {
				// A move before this one may have changed its place.
				const original = storedRows().find((row) => row.id === block.id) ?? block;
				const created = await createBlock.mutateAsync({
					...storedFields(block),
					id: generateId(),
					title: block.title ? `${block.title} copy`.slice(0, 200) : undefined,
					status: "draft",
					position: original.position + 1,
				});
				const row = created as unknown as Block;
				await changeRows((rows) => withBlock(rows, row));
				return row;
			});
			notify.dismiss(failedToastId(`copy:${block.id}`));
			refresh();
			const isOurs = (active: Element) =>
				active === menuButtonOf(block.id) || active.closest("[role=menu]") !== null;
			if (isWaiting(isOurs) && openId.current === null) {
				placeFocus(() => editButtonOf(copy.id), { force: true });
			}
			notify.success("Copy added as a draft", {
				id: addedToastId(copy.id),
				action: { label: "Undo", onClick: () => void undoAdd(copy) },
			});
		} catch (error) {
			notify.error(
				isFullPageError(error)
					? FULL_PAGE
					: mutationErrorMessage(error, "Couldn't duplicate the block. Try again."),
				{ id: failedToastId(`copy:${block.id}`) },
			);
		}
		mark([key], false);
	};

	const addToPage = async (all: string[]) => {
		const ids = all.filter((id) => !underwayNow.current.has(`add:${id}`));
		if (ids.length === 0) return;
		const failuresAtPress = failures.publish;
		const keys = ids.map((id) => `add:${id}`);
		mark(keys, true);
		const isSent = (row: Block) => ids.includes(row.id);
		const candidates = storedRows().filter(isSent);
		try {
			const { published, skipped, rows } = await write(async () => {
				const answer = await publishAll.mutateAsync({ ids });
				// The words and the strip go by the list after it. Null when that can't be read.
				return { ...answer, rows: await readRows().catch(() => null) };
			});
			// Also when nothing was added: the answer below says why, and takes its place. Not a
			// message that came after the press: that is about other blocks, and may not be read yet.
			if (failures.publish === failuresAtPress) notify.dismiss(failedToastId("publish"));
			refresh({ hasRows: rows !== null });
			// More of them than this press added: another tab was first with some, and which ones
			// is not known.
			const onPage = rows?.filter((row) => isSent(row) && row.status === "published") ?? [];
			const isKnown = onPage.length === published;
			const { effect: mode, settings: values } = latest.current;
			const facts = (row: Block) => blockFacts(row, values);
			const { kind, text, isOnPage } = addResultText({
				...mode,
				published,
				skipped,
				sent: ids.length,
				added: isKnown ? onPage.map(facts) : null,
				candidates: (onPage.length > published ? onPage : candidates).map(facts),
			});
			// They say that visitors can't see it.
			if (published > 0) {
				for (const id of ids) notify.dismiss(addedToastId(id));
				notify.dismiss(SAVED_TOAST_ID);
			}
			if (kind === "success") {
				notify.success(text, {
					action: isOnPage
						? {
								label: "View page",
								onClick: () => void window.open(env.NEXT_PUBLIC_SITE_URL, "_blank", "noopener"),
							}
						: undefined,
				});
			} else notify.info(text);
		} catch (error) {
			failures.publish += 1;
			notify.error(mutationErrorMessage(error, addDraftsError(ids.length)), {
				id: failedToastId("publish"),
			});
		}
		mark(keys, false);
	};
	const addOneToPage = async (id: string) => {
		const index = latest.current.visible.findIndex((row) => row.id === id);
		await addToPage([id]);
		// Pressed in a toast: the row that would get focus back may have left the list.
		placeFocus(() => editButtonOf(id) ?? landing(id, index));
	};

	// ── Hiding and moving ───────────────────────────────────────────────────
	const setVisibility = (block: Block, isEnabled: boolean) => {
		const mine = { isEnabled };
		const isNewest = () => pressedNow.current.shown.get(block.id) === mine;
		const drop = () => {
			const shown = new Map(pressedNow.current.shown);
			shown.delete(block.id);
			press({ shown });
		};
		const giveUp = (error: unknown) => {
			if (!isNewest()) return;
			takeBack(block.id, drop, () => switchOf(block.id));
			const verb = isEnabled ? "show" : "hide";
			notify.error(mutationErrorMessage(error, `Couldn't ${verb} the block. Try again.`), {
				id: failedToastId(`switch:${block.id}`),
			});
		};
		press({ shown: new Map(pressedNow.current.shown).set(block.id, mine) });
		writeInTime(async () => {
			// Pressed again before this one could go out.
			if (!isNewest()) return;
			try {
				await toggleEnabled.mutateAsync({ id: block.id, isEnabled });
				await patchRow(block.id, { isEnabled });
				// Also when a second press put it back to where it was at the save.
				const saving = saves.current.get(block.id);
				if (saving) saving.wasSwitched = true;
				// It may have gone to the page, or got another title, since the press.
				const now = storedRows().find((row) => row.id === block.id) ?? { ...block, isEnabled };
				// A later press has its own answer. Until then nothing contradicts the switch.
				if (isNewest()) {
					drop();
					notify.dismiss(failedToastId(`switch:${block.id}`));
					const { effect: mode, settings: values } = latest.current;
					setStatus(visibilityText(now, isEnabled, mode.mode, blockFacts(now, values)));
				}
				noteUnpublished(now);
			} catch (error) {
				giveUp(error);
			}
			refresh();
		}, giveUp);
	};

	/** The block last moved from a menu, once that is stored, until its place is said. */
	const unsaid = useRef<Block | null>(null);
	/** Only when no move waits: until then the place can still change. */
	const sayPlace = (words: typeof movedText) => {
		const block = unsaid.current;
		unsaid.current = null;
		if (!block) return;
		const rows = shownRows();
		const index = rows.findIndex((row) => row.id === block.id);
		const now = rows[index];
		setStatus(now ? words(now, index + 1, rows.length) : goneText(block));
	};
	const isOrderQueued = useRef(false);
	const giveUpOrder = (error: unknown) => {
		isOrderQueued.current = false;
		const last = pressedNow.current.order?.moves.at(-1);
		takeBack(
			last?.block.id,
			() => press({ order: null }),
			() => last && (last.isSpoken ? menuButtonOf : handleOf)(last.block.id),
		);
		setStatus("");
		// After a change somewhere else this tab doesn't know the places until the next read.
		if (errorCode(error) === "CONFLICT") unsaid.current = null;
		sayPlace(placeText);
		failures.order += 1;
		notify.error(mutationErrorMessage(error, "Couldn't save the new order. Try again."), {
			id: failedToastId("order"),
		});
	};
	const saveOrder = async (failuresAtPress: number) => {
		isOrderQueued.current = false;
		const { order } = pressedNow.current;
		if (!order) return;
		let hasRows = false;
		const isNewest = () => pressedNow.current.order === order;
		const places = new Map(storedRows().map((row) => [row.id, row.position]));
		const kept = order.moves.filter((move) => places.has(move.block.id));
		// Nothing to send when every moved block was deleted meanwhile.
		const moved =
			kept.length > 0
				? withOrder(storedRows(), order).filter((row) => places.get(row.id) !== row.position)
				: [];
		try {
			if (moved.length > 0) {
				// `from` is where this tab saw the block. The server refuses the whole list when one
				// of them stands somewhere else by now.
				await reorderBlocks.mutateAsync(
					moved.map(({ id, position }) => ({ id, position, from: places.get(id) })),
				);
				// Exactly what the server wrote, also when a read came in between.
				const sent = new Map(moved.map((row) => [row.id, row.position]));
				await changeRows((rows) =>
					rows
						.map((row) => ({ row, place: sent.get(row.id) ?? row.position }))
						.sort((a, b) => a.place - b.place)
						.map(({ row, place }) => (row.position === place ? row : { ...row, position: place })),
				);
				if (failures.order === failuresAtPress) notify.dismiss(failedToastId("order"));
				const live = kept.find((move) => move.block.status !== "draft");
				if (live) noteUnpublished(live.block);
			}
			// The moves that came later stand behind these, and are all that is left to store.
			const next = pressedNow.current.order;
			const left = next?.moves.slice(order.moves.length) ?? [];
			press({ order: next && left.length > 0 ? { ...next, moves: left } : null });
			unsaid.current = order.moves.findLast((move) => move.isSpoken)?.block ?? unsaid.current;
			if (left.length === 0) sayPlace(movedText);
		} catch (error) {
			if (isNewest()) giveUpOrder(error);
			else {
				// The next order holds these moves too. It starts from what the server has now.
				hasRows = (await readRows().catch(() => null)) !== null;
			}
		}
		refresh({ hasRows });
	};
	/** Dragging has its own words, from dnd-kit. */
	const moveTo = (block: Block, to: number, isSpoken = false) => {
		const shown = shownRows();
		const from = shown.findIndex((row) => row.id === block.id);
		if (from === -1 || to < 0 || to >= shown.length || from === to) return;
		press({
			order: {
				ids: arrayMove(shown, from, to).map((row) => row.id),
				moves: [...(pressedNow.current.order?.moves ?? []), { block, isSpoken }],
			},
		});
		if (isOrderQueued.current) return;
		isOrderQueued.current = true;
		const failuresAtPress = failures.order;
		writeInTime(() => saveOrder(failuresAtPress), giveUpOrder);
	};
	const moveFromMenu = (block: Block, move: BlockMove) => {
		const shown = shownRows();
		const from = shown.findIndex((row) => row.id === block.id);
		const to = { up: from - 1, down: from + 1, top: 0, bottom: shown.length - 1 }[move];
		moveTo(block, to, true);
		// Moving the row in the page can drop its focus.
		placeFocus(() => menuButtonOf(block.id), { force: true });
	};

	// ── Deleting ────────────────────────────────────────────────────────────
	/** Where the row in the question stood. Another tab can take it away meanwhile. */
	const askedAt = useRef(0);
	const askToDelete = (block: Block) => {
		askedAt.current = visible.findIndex((row) => row.id === block.id);
		setAsked(block);
		setIsAsking(true);
	};
	/** Where the rows that were deleted stood, by id. */
	const deletedAt = useRef(new Map<string, number>());
	/** Ends each Undo and Try again that is still on screen. Null when the page has gone. */
	const offers = useRef<Set<() => void> | null>(null);
	useEffect(() => {
		const open = new Set<() => void>();
		offers.current = open;
		return () => {
			offers.current = null;
			for (const end of open) end();
		};
	}, []);

	const restore = async (block: Block) => {
		try {
			await write(async () => {
				const created = await createBlock.mutateAsync({
					...storedFields(block),
					id: block.id,
					status: block.status,
					position: block.position,
				});
				await changeRows((rows) => withBlock(rows, created as unknown as Block));
			});
			deletedAt.current.delete(block.id);
			refresh();
			setStatus(restoredText(block));
			noteUnpublished(block);
		} catch (error) {
			if (!offers.current) {
				notify.error(notRestoredText(block));
				return;
			}
			// A new id each time: Sonner is still taking the pressed toast away.
			const id = generateId();
			const end = () => notify.dismiss(id);
			offers.current.add(end);
			notify.error(
				isFullPageError(error)
					? restoreError(block, true)
					: mutationErrorMessage(error, restoreError(block, false)),
				{
					id,
					retry: () => {
						// Pressed once, and only while the page is there.
						if (offers.current?.delete(end)) void restore(block);
					},
				},
			);
		}
	};
	const performDelete = async (block: Block) => {
		let index = -1;
		const removed = await write(async () => {
			const answer = await deleteBlock.mutateAsync({ id: block.id });
			const at = latest.current.visible.findIndex((row) => row.id === block.id);
			index = at === -1 ? askedAt.current : at;
			deletedAt.current.set(block.id, index);
			await changeRows((rows) => rows.filter((row) => row.id !== block.id));
			return answer.block as unknown as Block | null;
		});
		// It says the block is there, and its Undo would delete it again.
		notify.dismiss(addedToastId(block.id));
		// Nothing is left to try again.
		for (const action of ["copy", "switch", "delete"] as const) {
			notify.dismiss(failedToastId(`${action}:${block.id}`));
		}
		if (openId.current === block.id) {
			// Its dialog can stand inside the editor's sheet, and goes with it.
			setIsAsking(false);
			dropEditor();
			placeFocus(() => landing(block.id, index), { force: true });
		}
		// Undo brings back what the server took out, not what this tab last saw.
		if (removed) {
			const text = deletedText(removed, latest.current.effect.canPublish);
			// The question said "until you leave Blocks". Whoever has left gets the words only.
			if (offers.current) offers.current.add(notify.undo(text, () => void restore(removed)));
			else notify.success(text);
		} else notify.info(alreadyDeletedText);
		refresh();
		// The dialog closes after this, and gives focus to a row that is there.
		await nextDraw();
	};
	/** No question: nothing was written in it yet, and the toast after a delete offers it back. */
	const undoAdd = async (block: Block) => {
		// Sonner is still taking the pressed toast away, so a second press can come.
		const key = `undo:${block.id}`;
		if (underwayNow.current.has(key)) return;
		mark([key], true);
		const isOpen = openId.current === block.id;
		if (isOpen) {
			// Now, not at the answer, which would take what was typed meanwhile with it.
			setIsAsking(false);
			dropEditor();
			placeFocus(() => editButtonOf(block.id) ?? landing(block.id, opened.current.index), {
				force: true,
			});
		}
		try {
			await performDelete(block);
			// The answer can come while the sheet still slides away, with the focus in it.
			const force =
				isOpen && isWaiting((active) => !!active.closest("[role=dialog], [data-sonner-toaster]"));
			placeFocus(() => landing(block.id, deletedAt.current.get(block.id) ?? 0), { force });
		} catch (error) {
			notify.error(mutationErrorMessage(error, "Couldn't delete the block. Try again."), {
				id: failedToastId(`delete:${block.id}`),
			});
		}
		mark([key], false);
	};

	// ── The address ─────────────────────────────────────────────────────────
	// The link has asked about unsaved edits already (`useUnsavedChanges`).
	const dropEditor = useCallback(() => {
		visit.current += 1;
		openId.current = null;
		setEditing(null);
		setEdits(null);
	}, []);
	const showDrafts = useCallback(() => {
		dropEditor();
		setFindText("");
		setFilter("drafts");
	}, [dropEditor]);
	const addContactForm = useCallback(() => {
		dropEditor();
		leavesPicker.current = false;
		setPicker("connect");
		clearAddress();
	}, [dropEditor]);

	// ── Drawing ─────────────────────────────────────────────────────────────
	const drafts = blocks.filter((block) => block.status === "draft");
	const ready = drafts.filter((block) => needsText(block) === null);
	const seeDrafts = () => {
		const first = drafts.find((block) => needsText(block) !== null) ?? drafts[0];
		setFilter("drafts");
		if (first) placeFocus(() => editButtonOf(first.id), { force: true });
	};
	/** The ones a press adds: not those on their way already. */
	const toAdd = ready.filter((block) => !underway.has(`add:${block.id}`));
	/** The focus stays in the strip while there is one. */
	const focusDrafts = () =>
		placeFocus(() => {
			const unfinished = shownRows().find(
				(row) => row.status === "draft" && needsText(row) !== null,
			);
			return (
				inPage("[data-see-drafts]") ??
				(unfinished ? editButtonOf(unfinished.id) : null) ??
				addOrHeading()
			);
		});
	const addReadyDrafts = async () => {
		setIsAddingDrafts(true);
		await addToPage(toAdd.map((block) => block.id));
		setIsAddingDrafts(false);
		// The button goes when nothing is left for it.
		focusDrafts();
	};

	// The rows get one function that never changes, so typing elsewhere doesn't draw them again.
	const actOnRow = (id: string, action: ListAction) => {
		if (action.kind === "left") {
			placeFocus(() => landing(id, action.index), { gone: id });
			return;
		}
		const block = shownRows().find((row) => row.id === id);
		if (!block) return;
		visit.current += 1;
		landed.current = null;
		if (action.kind === "edit") void openEditor(block);
		else if (action.kind === "toggle") setVisibility(block, action.isEnabled);
		else if (action.kind === "add") void addOneToPage(id);
		else if (action.kind === "duplicate") void duplicate(block);
		else if (action.kind === "move") moveFromMenu(block, action.to);
		else if (action.kind === "drop") moveTo(block, action.to);
		else askToDelete(block);
	};
	const latestAct = useRef(actOnRow);
	useLayoutEffect(() => {
		latestAct.current = actOnRow;
	});
	const onAction = useCallback(
		(id: string, action: ListAction) => latestAct.current(id, action),
		[],
	);

	const previewBlocks = useMemo<PreviewBlock[] | undefined>(
		() =>
			editing && edits
				? blocks.map((block) =>
						block.id === editing.id
							? { ...block, ...edits, id: block.id, position: block.position, type: block.type }
							: block,
					)
				: undefined,
		[blocks, editing, edits],
	);
	const overrides = useMemo(() => ({ blocks: previewBlocks }), [previewBlocks]);
	usePreviewSlot({ overrides, focusBlockId: editing?.id });
	// Undo would take what was typed with it.
	useEffect(() => {
		if (editing && hasBlockEditChanges(editing, edits)) notify.dismiss(addedToastId(editing.id));
	}, [editing, edits]);

	const editor = editing && (
		<BlockEditPanel
			key={editing.id}
			block={{ ...asListed(editing, blocks), ...edits }}
			savedBlock={editing}
			onRebase={(saved) => {
				// The answer can come after this editor closed or another one opened.
				if (openId.current === saved.id) setEditing(saved);
			}}
			onClose={closeEditor}
			onChange={setEdits}
			onSave={saveBlock}
			onDelete={() => askToDelete(editing)}
			isSaving={underway.has(`save:${editing.id}`)}
		/>
	);
	const deleteDialog = (
		<ConfirmDialog
			open={isAsking}
			onOpenChange={setIsAsking}
			subject={asked?.id}
			title={asked ? deleteTitle(asked) : ""}
			description={
				asked ? deleteBody(blockFacts(asListed(asked, blocks), settings, now), effect.mode) : ""
			}
			confirmLabel="Delete block"
			pendingLabel="Deleting…"
			variant="destructive"
			onConfirm={() => (asked ? performDelete(asked) : undefined)}
			errorMessage={(error) => mutationErrorMessage(error, "Couldn't delete the block. Try again.")}
			finalFocus={() => {
				if (!asked) return null;
				const index = deletedAt.current.get(asked.id);
				if (index !== undefined) return landing(asked.id, index);
				// Asked in the editor: back to its own button.
				return editing ? null : (menuButtonOf(asked.id) ?? landing(asked.id, askedAt.current));
			}}
		/>
	);
	const blockPicker = (
		<BlockPicker
			address={address}
			onAddressChange={setAddress}
			onAdd={(source, block) => void addBlock(source, block)}
			adding={adding}
			isFull={isFull}
		/>
	);

	return (
		<div ref={root}>
			<Suspense fallback={null}>
				<AddressSync onDrafts={showDrafts} onAdd={addContactForm} />
			</Suspense>
			<p role="status" className="sr-only">
				<span key={status.count}>{status.text}</span>
			</p>

			{!isLoaded && <NoList query={blocksQuery} />}

			{isEmpty && !hasPageEditor && (
				<Leaving
					onFocusedLeave={() => {
						// An add on its way waits for its answer, which opens the editor.
						if (!isAdding.current) placeFocus(addOrHeading);
					}}
				>
					<PagePicker
						heading="Add your first link"
						headingRef={emptyHeading}
						description="Paste an address, or choose another kind of block."
						focusOn={picker === "connect" ? "connect" : null}
					>
						{blockPicker}
					</PagePicker>
				</Leaving>
			)}

			{isLoaded && !isEmpty && (
				// Kept while the editor is open, so the list comes back as it was.
				<Leaving
					hidden={hasPageEditor}
					className="space-y-4"
					// Another tab deleted the last block.
					onFocusedLeave={() => placeFocus(addOrHeading)}
				>
					<div className="space-y-2">
						<div className="@container/toolbar">
							<div className="flex flex-col gap-3 @min-[40rem]/toolbar:flex-row @min-[40rem]/toolbar:flex-wrap @min-[40rem]/toolbar:items-center">
								<Button
									ref={addButton}
									variant={picker ? "outline" : "default"}
									disabled={isFull}
									focusableWhenDisabled
									aria-describedby={isFull ? "page-is-full" : undefined}
									aria-expanded={picker !== null}
									onClick={() => (picker ? closePicker() : openPicker("paste"))}
									// Enter held elsewhere repeats here once focus arrives.
									onKeyDown={(event) => {
										if (event.repeat && event.key === "Enter") event.preventDefault();
									}}
								>
									<Plus aria-hidden="true" />
									Add block
								</Button>
								{hasFind && <FindField value={findText} onChange={setFindText} />}
								{(filter !== "all" || counts.drafts + counts.hidden + counts.scheduled > 0) && (
									<FilterChips
										filter={filter}
										counts={counts}
										onChange={chooseFilter}
										onFocusedLeave={() => placeFocus(allChipOrAdd)}
									/>
								)}
							</div>
						</div>
						{isFull && (
							<p id="page-is-full" className="text-helper text-muted-foreground">
								{FULL_PAGE}
							</p>
						)}
						<p
							role="status"
							// With no match the list says it.
							className={
								isFinding && visible.length > 0 ? "text-helper text-muted-foreground" : "sr-only"
							}
						>
							{isFinding && foundText(visible.length, listText)}
						</p>
						{lockNote && visible.length > 0 && (
							// Where the handles were. The menu of a row says the same.
							<p className="text-helper text-muted-foreground">{lockNote}</p>
						)}
					</div>

					{picker && isLg && (
						<PagePicker heading="Add a block" focusOn={picker} onClose={closePagePicker}>
							{blockPicker}
						</PagePicker>
					)}

					{drafts.length > 0 && !isFinding && (
						<DraftsStrip
							text={draftsText(drafts.length, ready.length, effect.mode)}
							// Only while the list shows every draft that a press would add.
							ready={filter === "all" || filter === "drafts" ? toAdd.length : 0}
							isAdding={isAddingDrafts}
							onSee={filter === "drafts" ? undefined : seeDrafts}
							onAdd={() => void addReadyDrafts()}
							onFocusedLeave={focusDrafts}
						/>
					)}

					{visible.length === 0 ? (
						<Leaving data-show-all="" onFocusedLeave={() => placeFocus(allChipOrAdd)}>
							<EmptyState
								kind="filtered"
								title={
									isFinding
										? `No blocks match "${listText}".`
										: (BLOCK_FILTERS.find(({ id }) => id === filter)?.empty ?? "")
								}
								action={{
									label: isFinding ? "Show all blocks" : "Show all",
									onClick: () => {
										showAll();
										placeFocus(allChipOrAdd, { force: true });
									},
								}}
							/>
						</Leaving>
					) : (
						<BlockRows
							blocks={visible}
							settings={settings}
							now={now}
							orderNote={lockNote}
							isFull={isFull}
							underway={underway}
							listRef={list}
							onAction={onAction}
						/>
					)}
				</Leaving>
			)}

			{isLoaded && !isEmpty && (
				<BottomSheet
					open={picker !== null && !isLg}
					onOpenChange={(open) => {
						if (!open) closePicker();
					}}
					title="Add a block"
					// On touch the title: a text field would open the keyboard.
					initialFocus={() =>
						picker === "connect" ? contactFormTile() : isTouch() ? sheetTitle() : pasteField()
					}
					finalFocus={() => (leavesPicker.current ? false : addButton.current)}
				>
					<Leaving
						className="px-4 pt-4 pb-6"
						// Only the empty page takes it. After a normal close the sheet gives focus back.
						onFocusedLeave={() => placeFocus(() => emptyHeading.current)}
					>
						{blockPicker}
					</Leaving>
				</BottomSheet>
			)}

			{/* biome-ignore lint/a11y/noStaticElementInteractions: it only selects the text of the title field, which has the focus */}
			<div
				onFocus={({ target }) => {
					if (!selectsTitle.current || !(target instanceof HTMLInputElement)) return;
					if (target.id === "edit-title") target.select();
					selectsTitle.current = false;
				}}
			>
				{editing && !isLg ? (
					<BlockEditSheet
						key={editing.id}
						type={editing.type}
						overrides={overrides}
						focusBlockId={editing.id}
					>
						{editor}
						{deleteDialog}
					</BlockEditSheet>
				) : (
					<>
						{editor}
						{deleteDialog}
					</>
				)}
			</div>
		</div>
	);
}

const pasteField = () => document.getElementById("paste-link");
/** The picker with its title and Close: the card in the page, or the sheet. */
const pickerFrame = () =>
	document.querySelector("[data-block-picker]")?.closest("[role=group], [role=dialog]");
function sheetTitle() {
	const title = document.querySelector<HTMLElement>('[data-slot="bottom-sheet"] h2');
	title?.setAttribute("tabindex", "-1");
	return title;
}
const contactFormTile = () => document.querySelector<HTMLElement>('[data-block-type="connect"]');

const foundText = (count: number, text: string) => {
	if (count === 0) return `No blocks match "${text}".`;
	return count === 1 ? "1 block found" : `${count} blocks found`;
};

/** Before the first list: the wait, or why it did not come. */
function NoList({
	query,
}: {
	query: { isError: boolean; isFetching: boolean; refetch: () => unknown };
}) {
	// The query forgets its error while it tries again. The message and its button stay.
	const [hasFailed, setHasFailed] = useState(query.isError);
	if (query.isError && !hasFailed) setHasFailed(true);
	if (hasFailed) {
		return (
			<LoadError
				size="page"
				title="Couldn't load your blocks"
				onRetry={() => void query.refetch()}
				isRetrying={query.isFetching}
			/>
		);
	}
	return (
		<LoadingRegion page label="Loading blocks…">
			<div className="space-y-4">
				<Skeleton className="h-(--control-height) w-32" />
				<SkeletonRows rows={5} variant="panel" />
			</div>
		</LoadingRegion>
	);
}

/** The picker as a part of the page: under "Add block", or alone on an empty page. */
function PagePicker({
	heading,
	headingRef,
	description,
	focusOn,
	onClose,
	children,
}: {
	heading: string;
	headingRef?: RefObject<HTMLHeadingElement | null>;
	description?: string;
	/** What gets the focus now. Null leaves it alone. */
	focusOn: "paste" | "connect" | null;
	/** Without it there is no Close, and Escape does nothing. */
	onClose?: () => void;
	children: ReactNode;
}) {
	const id = useId();
	const ownRef = useRef<HTMLHeadingElement>(null);
	const title = headingRef ?? ownRef;
	useEffect(() => {
		if (focusOn === "connect") contactFormTile()?.focus();
		// On touch a text field would open the keyboard.
		if (focusOn === "paste") (isTouch() ? title.current : pasteField())?.focus();
	}, [focusOn, title]);
	return (
		<Card
			role="group"
			aria-labelledby={id}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented || !onClose) return;
				event.preventDefault();
				onClose();
			}}
		>
			<CardContent className="space-y-4">
				<div className="flex items-start justify-between gap-2">
					<div className="min-w-0 space-y-1">
						<h2
							ref={title}
							id={id}
							tabIndex={-1}
							className="w-fit rounded-sm font-display text-heading focus-ring"
						>
							{heading}
						</h2>
						{description && <p className="text-ui text-muted-foreground">{description}</p>}
					</div>
					{onClose && (
						<Button
							variant="ghost"
							size="icon"
							aria-label="Close"
							onClick={onClose}
							className="-my-1.5 -me-2"
						>
							<X aria-hidden="true" />
						</Button>
					)}
				</div>
				{children}
			</CardContent>
		</Card>
	);
}

function FindField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
	return (
		<InputGroup className="@min-[40rem]/toolbar:w-56">
			<InputGroupAddon>
				<Search aria-hidden="true" />
			</InputGroupAddon>
			<InputGroupInput
				type="search"
				aria-label="Find a block"
				placeholder="Find a block"
				autoComplete="off"
				dir="auto"
				value={value}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key !== "Escape" || !value) return;
					event.preventDefault();
					onChange("");
				}}
			/>
		</InputGroup>
	);
}

function FilterChips({
	filter,
	counts,
	onChange,
	onFocusedLeave,
}: {
	filter: BlockFilter;
	counts: Record<BlockFilter, number>;
	onChange: (filter: BlockFilter) => void;
	/** The chip with the focus went away, alone or with all of them. */
	onFocusedLeave: () => void;
}) {
	return (
		<ToggleGroup
			aria-label="Filter blocks"
			required
			value={[filter]}
			onValueChange={([next]) => next && onChange(next as BlockFilter)}
			className="w-full flex-wrap @min-[40rem]/toolbar:ms-auto @min-[40rem]/toolbar:w-auto"
		>
			{BLOCK_FILTERS.filter(({ id }) => id === "all" || id === filter || counts[id] > 0).map(
				({ id, label }) => (
					<FilterChip
						key={id}
						id={id}
						label={label}
						count={counts[id]}
						onFocusedLeave={onFocusedLeave}
					/>
				),
			)}
		</ToggleGroup>
	);
}

function FilterChip({
	id,
	label,
	count,
	onFocusedLeave,
}: {
	id: BlockFilter;
	label: string;
	count: number;
	onFocusedLeave: () => void;
}) {
	const chip = useRef<HTMLButtonElement>(null);
	useFocusedLeave(chip, onFocusedLeave);
	return (
		<ToggleGroupItem ref={chip} value={id} data-filter={id}>
			<span>
				{label}
				<span className="sr-only">, </span>
			</span>
			<span className="text-caption tabular-nums">{count}</span>
		</ToggleGroupItem>
	);
}

/** Drafts are easy to forget: how many there are, and one step to add the finished ones. */
function DraftsStrip({
	text,
	ready,
	isAdding,
	onSee,
	onAdd,
	onFocusedLeave,
}: {
	text: string;
	ready: number;
	isAdding: boolean;
	onSee?: () => void;
	onAdd: () => void;
	onFocusedLeave: () => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	useFocusedLeave(box, onFocusedLeave);
	const isSlow = !useBusyLock(isAdding) && isAdding;
	// With large text on a phone a button is as wide as the strip, and its words wrap.
	const wraps =
		"@max-[18rem]/strip:h-auto @max-[18rem]/strip:min-h-(--control-height) @max-[18rem]/strip:shrink @max-[18rem]/strip:py-2 @max-[18rem]/strip:whitespace-normal";
	return (
		<div
			ref={box}
			className="@container/strip rounded-lg border border-border bg-surface-2 px-4 py-2"
		>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<div className="min-w-0 flex-auto text-ui">
					<p>{text}</p>
					<p role="status" className={isSlow ? "text-helper text-muted-foreground" : "sr-only"}>
						{isSlow && SLOW}
					</p>
				</div>
				<div className="ms-auto flex flex-wrap justify-end gap-2 @max-[18rem]/strip:ms-0 @max-[18rem]/strip:w-full @max-[18rem]/strip:flex-col @max-[18rem]/strip:items-stretch">
					{onSee && (
						<Button variant="ghost" onClick={onSee} data-see-drafts="" className={wraps}>
							See drafts
						</Button>
					)}
					{(ready > 0 || isAdding) && (
						<Leaving className="contents" onFocusedLeave={onFocusedLeave}>
							<Button
								variant="outline"
								loading={isAdding}
								loadingText="Adding…"
								onClick={onAdd}
								className={wraps}
							>
								{addDraftsLabel(ready)}
							</Button>
						</Leaving>
					)}
				</div>
			</div>
		</div>
	);
}

/** What a row, or the list around it, tells the page. */
type ListAction =
	| BlockRowAction
	| { kind: "drop"; to: number }
	/** The row left the list with the focus in it. */
	| { kind: "left"; index: number };

function RowSlot({
	id,
	onFocusedLeave,
	children,
}: {
	id: string;
	onFocusedLeave: () => void;
	children: ReactNode;
}) {
	const slot = useRef<HTMLLIElement>(null);
	useFocusedLeave(slot, onFocusedLeave);
	return (
		<li ref={slot} data-block-id={id}>
			{children}
		</li>
	);
}

/**
 * The list in its frame, with dragging by mouse, touch and keyboard. Drawn again only when
 * something in it changes: with hundreds of rows a key typed elsewhere would wait for it.
 */
const BlockRows = memo(function BlockRows({
	blocks,
	settings,
	now,
	orderNote,
	isFull,
	underway,
	listRef,
	onAction,
}: {
	blocks: Block[];
	settings: Settings | undefined;
	now: Date;
	orderNote: string | null;
	isFull: boolean;
	underway: ReadonlySet<string>;
	listRef: RefObject<HTMLUListElement | null>;
	onAction: (id: string, action: ListAction) => void;
}) {
	const [dragged, setDragged] = useState<string | null>(null);
	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
	);
	// Keeps a dragged row inside the list. dnd-kit's restrictToParentElement would
	// measure the row's own <li>, which pins the row to its slot.
	const restrictToList = useCallback<Modifier>(
		({ transform, draggingNodeRect }) => {
			const box = listRef.current?.getBoundingClientRect();
			if (!box || !draggingNodeRect) return transform;
			const min = box.top - draggingNodeRect.top;
			const max = box.bottom - draggingNodeRect.bottom;
			return { ...transform, y: Math.min(Math.max(transform.y, min), max) };
		},
		[listRef],
	);
	const announcements = useMemo(() => {
		const indexOf = (id: UniqueIdentifier) => blocks.findIndex((block) => block.id === id);
		return dragAnnouncements(
			(id) => {
				const block = blocks[indexOf(id)];
				return block ? blockName(block) : "Block";
			},
			(id) => `position ${indexOf(id) + 1} of ${blocks.length}`,
		);
	}, [blocks]);
	const draggedBlock = blocks.find((block) => block.id === dragged);
	return (
		// One box: dnd-kit's hidden helpers come after the list and would give it the gap of a middle item.
		<div>
			<DndContext
				sensors={sensors}
				collisionDetection={closestCenter}
				modifiers={[restrictToVerticalAxis, restrictToList]}
				measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
				accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
				onDragStart={({ active }) => setDragged(String(active.id))}
				onDragCancel={() => setDragged(null)}
				onDragEnd={({ active, over }: DragEndEvent) => {
					setDragged(null);
					if (!over || over.id === active.id) return;
					const to = blocks.findIndex((block) => block.id === over.id);
					onAction(String(active.id), { kind: "drop", to });
				}}
			>
				<SortableContext
					items={blocks.map((block) => block.id)}
					strategy={verticalListSortingStrategy}
				>
					<div className="overflow-hidden rounded-xl border border-border bg-card shadow-surface">
						<ul ref={listRef} aria-label="Page blocks">
							{blocks.map((block, index) => (
								<RowSlot
									key={block.id}
									id={block.id}
									onFocusedLeave={() => onAction(block.id, { kind: "left", index })}
								>
									<BlockRow
										block={block}
										settings={settings}
										now={now}
										isFirst={index === 0}
										isLast={index === blocks.length - 1}
										orderNote={orderNote}
										isFull={isFull}
										isAdding={underway.has(`add:${block.id}`)}
										isCopying={underway.has(`copy:${block.id}`)}
										onAction={onAction}
									/>
								</RowSlot>
							))}
						</ul>
					</div>
				</SortableContext>
				<DragOverlay
					dropAnimation={
						prefersReducedMotion() ? null : { duration: 180, easing: "cubic-bezier(0, 0, 0.2, 1)" }
					}
				>
					{draggedBlock && (
						<div className="overflow-hidden rounded-lg border border-border bg-card shadow-overlay dark:border-input-border">
							<BlockRowCopy block={draggedBlock} settings={settings} now={now} />
						</div>
					)}
				</DragOverlay>
			</DndContext>
		</div>
	);
});
