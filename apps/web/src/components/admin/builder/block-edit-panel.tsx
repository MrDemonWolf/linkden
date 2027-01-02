"use client";

import { EMBED_PROVIDERS, validateEmbedUrl } from "@linkden/validators/embed";
import { isBlockFeatureEnabled } from "@linkden/validators/publication";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, CircleAlert, Plus, Trash2 } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
	type ComponentProps,
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { type SaveFailure, saveFailure } from "@/components/admin/settings/mutation-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, FOCUS_ON_RELEASE } from "@/components/ui/button";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { useBusyLock } from "@/components/ui/dialog";
import { fieldControl } from "@/components/ui/field-control";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, type SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { LG_QUERY } from "@/hooks/use-media-query";
import { useSaveEffect } from "@/hooks/use-save-effect";
import {
	requestDiscard,
	unsavedEditSnapshot,
	useDiscardRequest,
	useUnsavedChanges,
} from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { shouldAskWhereMet } from "@/lib/contact-form";
import { getMapUrl } from "@/lib/map-url";
import { saveOutcomeText, saveResultText, toSavedBlock } from "@/lib/save-result";
import { cn } from "@/lib/utils";
import { normalizeUrl } from "@/lib/validate";
import { trpc } from "@/utils/trpc";
import { DiscardCount, ReportBusyImage } from "../appearance/discard-count";
import { ColorField } from "../color-field";
import { ImageUploadField } from "../image-upload-field";
import { FieldGroup } from "../settings/field-group";
import { SwitchRow } from "../settings/switch-row";
import { SaveStatus, useToastClearance } from "../sticky-save-bar";
import { DateTimeInput } from "../wallet/date-time-input";
import { BlockConflictDialog } from "./block-conflict-dialog";
import { BlockEditFrameContext } from "./block-edit-sheet";
import {
	applyBlockEdits,
	type BlockSaveRequest,
	type BlockSaveResult,
	type BlockValues,
	blockColumns,
	blockErrors,
	blockValues,
	type CardLink,
	cardLinks,
	changedBlockFields,
	conflictFields,
	editorBlockName,
	FORM_TYPES,
	hasBlockEditChanges,
	isSavedLogin,
	MAX_CARD_LINKS,
	moveValues,
	parseConfig,
	patchConfig,
	replacesLinks,
	switchFormType,
	TITLE_LAST,
	tidyBlockValues,
	withTypedTimes,
} from "./block-edit-state";
import { scheduleNotes, scheduleSummary, scheduleZoneText, useScheduleNow } from "./block-schedule";
import { type Block, blockTypeLabel, EMBED_URL_PATTERNS } from "./builder-constants";
import { CollapsibleSection } from "./collapsible-section";

/** The field that waits for the icon picker. `loading` below gets no props of its own. */
const IconFieldContext = createContext({ id: "", value: "" });

/** Stands in for the picker's button, so the field's label always names a control. */
function IconPickerStandIn({ text, isBusy }: { text?: string; isBusy?: boolean }) {
	const { id, value } = useContext(IconFieldContext);
	return (
		<button
			type="button"
			id={id}
			disabled
			aria-busy={isBusy}
			aria-labelledby={`${id}-label ${id}-value`}
			className={cn(fieldControl, "min-h-(--control-height) text-start md:max-w-96")}
		>
			<span id={`${id}-value`}>{text ?? (value ? "Loading…" : "Choose an icon")}</span>
		</button>
	);
}

// In the browser only: the server bundle leaves every icon out. A failed download must not take
// the editor, and what was typed in it, down.
const IconPicker = dynamic<ComponentProps<typeof import("./icon-picker").IconPicker>>(
	() =>
		import("./icon-picker").then(
			(part) => part.IconPicker,
			() => () => <IconPickerStandIn text="Couldn't load the icons. Save, then reload the page." />,
		),
	{ ssr: false, loading: () => <IconPickerStandIn isBusy /> },
);

const TEXT_MAX = 2000;
const DELETED: SaveFailure = {
	text: "Couldn't save. This block was deleted in another tab or on another device. Copy any text you want to keep, then choose Discard.",
	canRetry: false,
	signIn: false,
};
const UPLOADING: SaveFailure = {
	text: "The image is still uploading. Wait for it to finish, then try again.",
	canRetry: true,
	signIn: false,
};
/** Inputs where Enter saves. */
const ONE_LINE = new Set(["text", "url", "email", "tel", "date", "datetime-local"]);
/** What can have the first focus. */
const FIELD =
	'input:not([type="hidden"], [type="file"], [type="color"], [aria-hidden="true"]), textarea, button, [role="radio"]';

const items = (labels: Record<string, string>): SelectItem[] =>
	Object.entries(labels).map(([value, label]) => ({ value, label }));

/** The groups that are open. Missing means closed. */
type OpenGroups = Partial<Record<"link" | "look" | "schedule" | "advanced", boolean>>;

/** The group around a field that can have an error. */
const GROUP_OF: Record<string, keyof OpenGroups> = {
	"edit-custom-bg": "look",
	"edit-custom-text": "look",
	"edit-start": "schedule",
	"edit-end": "schedule",
	"edit-config": "advanced",
};

/** A request on its way: the block it was made from, and that block with the edits it sent. */
interface Sent {
	from: Block;
	block: Block;
	/** Also puts the draft on the page. */
	add: boolean;
}

/** What the footer, the dialog and the fields are showing. */
interface Outcome {
	failure: SaveFailure | null;
	/** The block as someone else saved it, while the question about it is open. */
	newest: Block | null;
	/** Set after "Use the other version": the edits it dropped. */
	dropped: { base: Block; values: BlockValues; parked: Session["parked"] } | null;
	/** The last settings that could be read, for the fields while Advanced holds half an edit. */
	readable: string;
}

/**
 * One opening of the editor. Crossing 1024px takes its panel away and puts another in its place,
 * so a request talks to the session, never to the panel that sent it.
 */
interface Session {
	isClosed: boolean;
	isSending: boolean;
	/** The panel on screen. Null between two, and after the page took the editor away. */
	panel: { answer: (sent: Sent, result?: BlockSaveResult) => void; close: () => void } | null;
	/** An answer that came between two panels. */
	waiting: { sent: Sent; result?: BlockSaveResult } | null;
	/** Wrong values that went out with their field, see `patchConfig`. */
	parked: Record<string, unknown>;
}

/**
 * What an editor that was just taken away without closing hands to the next one. Crossing 1024px
 * moves the editor between the page and the sheet, and the next one picks this up.
 */
let lastPlace: {
	block: string;
	field: string | null;
	groups: OpenGroups;
	/** For the text of the times: the page has them as dates, which can't hold every text. */
	values: BlockValues;
	session: Session;
	outcome: Outcome;
} | null = null;

// biome-ignore lint/suspicious/noConfusingVoidType: a page that shows the result itself answers nothing
type SaveAnswer = void | Promise<BlockSaveResult | void>;

interface BlockEditPanelProps {
	/** The block with the edits made so far. Read when the editor opens. */
	block: Block;
	/** The editor has asked about unsaved changes already: just close. */
	onClose: () => void;
	/** Answers what happened. Without edits `request.changes` is empty: send nothing. */
	onSave: (data: Partial<Block>, request: BlockSaveRequest) => SaveAnswer;
	/** Adds "Delete block" after the fields. */
	onDelete?: () => void;
	isSaving: boolean;
	/** Every edit, for the preview. */
	onChange?: (data: Partial<Block>) => void;
	/**
	 * The block as it was when the editor opened. The editor guards unsaved changes
	 * itself: the page asks nothing and adds no Back step of its own. Pass the same
	 * values until `onRebase` gives others: other values move what the edits are
	 * compared with, and leave the text alone.
	 */
	savedBlock: Block;
	/** The stored block the edits now stand on: after a conflict, or a save while typing went on. */
	onRebase?: (saved: Block) => void;
}

/** What the fields need. */
interface Form {
	/** The stored block the edits stand on. */
	saved: Block;
	values: BlockValues;
	config: Record<string, unknown>;
	errors: Record<string, string>;
	/**
	 * The settings in Advanced can't be read. The fieldset around the fields stops only native
	 * controls: pass this as `disabled` to switches, tiles and segments, which are spans.
	 */
	isLocked: boolean;
	text: (key: string, fallback?: string) => string;
	set: (patch: Partial<BlockValues>) => void;
	setConfig: (patch: Record<string, unknown>) => void;
	/** Left a field: its error may show now. Web addresses get their `https://` first. */
	leave: (id: string, label: string) => void;
	/** From `useVisibleErrors`, for an error that moves to another field. */
	touch: (id: string, label?: string) => void;
	forget: (id: string) => void;
}

/**
 * Edits one block: in the work column from 1024px, in a `BlockEditSheet` below.
 * The footer says what a save does and shows its result. Another block is another
 * editor: nothing typed for one can be saved to the next.
 */
export function BlockEditPanel(props: BlockEditPanelProps) {
	return <BlockEditor key={props.block.id} {...props} />;
}

function BlockEditor({
	block,
	onClose,
	onSave,
	onDelete,
	isSaving: isSavingOutside,
	onChange,
	savedBlock,
	onRebase,
}: BlockEditPanelProps) {
	const frame = useContext(BlockEditFrameContext);
	const isInSheet = frame !== null;
	const boxRef = useRef<HTMLDivElement>(null);
	const fieldsRef = useRef<HTMLFormElement>(null);
	const footerRef = useRef<HTMLDivElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const startRef = useRef<HTMLInputElement>(null);
	const [isInFlow, setIsInFlow] = useState(false);
	useToastClearance(footerRef, true, setIsInFlow);

	const [values, setValues] = useState(() => blockValues(block));
	const [base, setBase] = useState(savedBlock);
	const [passedBase, setPassedBase] = useState(savedBlock);
	if (savedBlock !== passedBase) {
		setPassedBase(savedBlock);
		// A copy with the same values is not another version.
		if (hasBlockEditChanges(passedBase, savedBlock)) setBase(savedBlock);
	}
	const [isSending, setIsSending] = useState(false);
	const [isClosed, setIsClosed] = useState(false);
	/** An image is being cropped or uploaded. A save now would go without it, and closing would end it. */
	const [isImageBusy, setIsImageBusy] = useState(false);
	const [failure, setFailure] = useState<Outcome["failure"]>(null);
	const reportBusyImage = useCallback((isBusy: boolean) => {
		setIsImageBusy(isBusy);
		if (!isBusy) setFailure((now) => (now?.text === UPLOADING.text ? null : now));
	}, []);
	const [newest, setNewest] = useState<Outcome["newest"]>(null);
	const [dropped, setDropped] = useState<Outcome["dropped"]>(null);
	/** Ends an upload that still belongs to the edits dropped for the other version. */
	const [discards, setDiscards] = useState(0);
	// A footer in the flow is after the last field, so a failure there would go unseen.
	// Once for each failure, as in StickySaveBar: the footer also leaves and joins the flow with
	// the on-screen keyboard, and by then the person may be correcting a field.
	const seenFailure = useRef<Outcome["failure"]>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `isInFlow` is what moves the footer out of view
	useEffect(() => {
		const footer = footerRef.current;
		if (!failure) seenFailure.current = null;
		if (!failure || !footer || seenFailure.current === failure) return;
		if (getComputedStyle(footer).position !== "static") {
			// It floats above the keyboard. Without one it may still go into the flow, when the
			// failure itself takes the room.
			if (document.documentElement.hasAttribute("data-keyboard")) seenFailure.current = failure;
			return;
		}
		seenFailure.current = failure;
		footer.scrollIntoView({ block: "nearest" });
	}, [failure, isInFlow]);

	// The footer grows while someone types, such as when Discard appears. What has the focus comes
	// out from under it. A field the person scrolled away stays away.
	useEffect(() => {
		const footer = footerRef.current;
		if (!footer || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => {
			const active = document.activeElement;
			if (!active || !boxRef.current?.contains(active) || footer.contains(active)) return;
			if (getComputedStyle(footer).position === "static") return;
			const [field, bar] = [active.getBoundingClientRect(), footer.getBoundingClientRect()];
			if (field.bottom > bar.top && field.top < bar.bottom) {
				active.scrollIntoView({ block: "nearest" });
			}
		});
		observer.observe(footer);
		return () => observer.disconnect();
	}, []);

	const settings = useQuery(trpc.settings.getAll.queryOptions()).data;
	const effect = useSaveEffect();
	const scheduler = useQuery({
		...trpc.publication.status.queryOptions(),
		meta: { skipErrorToast: true },
		retry: false,
		staleTime: 30_000,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
	}).data?.scheduler;

	const columns = blockColumns(values, base);
	const now = useScheduleNow([columns]);
	const isBroken = parseConfig(values.config) === null;
	const [readable, setReadable] = useState(isBroken ? (base.config ?? "{}") : values.config);
	if (!isBroken && readable !== values.config) setReadable(values.config);
	const config = parseConfig(readable) ?? {};
	const isSaving = isSending || isSavingOutside;
	const isLocked = useBusyLock(isSaving);
	const isDirty = hasBlockEditChanges(base, columns);
	const isFeatureOn = (type: string) => !settings || isBlockFeatureEnabled(type, settings);
	// As Save sends them: an address may still lack its https:// while it is typed.
	const tidied = tidyBlockValues(values);
	const saved = toSavedBlock(
		{
			...blockColumns(tidied, base),
			type: block.type,
			status: block.status,
			isEnabled: block.isEnabled,
		},
		{ messages: isFeatureOn("connect"), contactCards: isFeatureOn("vcard") },
		now,
	);

	// A save and an upload come back after other fields may have changed.
	const [firstSession] = useState<Session>(() => ({
		isClosed: false,
		isSending: false,
		panel: null,
		waiting: null,
		parked: {},
	}));
	const latest = useRef({
		values,
		groups: {} as OpenGroups,
		outcome: { failure, newest, dropped, readable } as Outcome,
		session: firstSession,
	});
	useLayoutEffect(() => {
		latest.current.values = values;
	}, [values]);
	useLayoutEffect(() => {
		latest.current.outcome = { failure, newest, dropped, readable };
	}, [failure, newest, dropped, readable]);

	useEffect(() => {
		const { title, url, icon, embedType, embedUrl, ...rest } = blockColumns(
			// The preview draws what Save would send. Opening a block edits nothing.
			isDirty ? tidyBlockValues(values) : values,
			base,
		);
		onChange?.({
			id: block.id,
			title: title || null,
			url: url || null,
			icon: icon || null,
			embedType: embedType || null,
			embedUrl: embedUrl || null,
			socialIcons: null,
			...rest,
		});
	}, [values, isDirty, base, onChange, block.id]);

	// ── Groups and errors ───────────────────────────────────────────────────
	const [openGroups, setOpenGroups] = useState<OpenGroups>(() => ({
		look: !!(config.customBgColor || config.customTextColor),
	}));
	/** The props that let `reveal` open a group again after someone closed it. */
	const group = (name: keyof OpenGroups) => ({
		open: openGroups[name] ?? false,
		onOpenChange: (open: boolean) => setOpenGroups((groups) => ({ ...groups, [name]: open })),
	});
	const problems = blockErrors(block.type, tidied, base);
	const hasProblem = Object.keys(problems).length > 0;
	const { visibleErrors, errorCount, blurError, touch, check, clear, forget } = useVisibleErrors(
		problems,
		{
			root: fieldsRef,
			reveal: (name) => {
				frame?.showFields();
				const holder = GROUP_OF[name];
				if (holder) group(holder).onOpenChange(true);
			},
		},
	);

	// The JSON error comes with a notice above the fields, which pushes it behind the sheet's footer
	// unless the browser holds the scroll position. Safari never does. The error itself scrolls,
	// because its box can be taller than the sheet. An error that comes back while the person types
	// waits until they leave the box, or the line they type on would move.
	const hasConfigError = visibleErrors["edit-config"] !== undefined;
	const [isInConfig, setIsInConfig] = useState(false);
	const hasShownConfigError = useRef(false);
	useEffect(() => {
		if (!hasConfigError) hasShownConfigError.current = false;
		if (!isInSheet || !hasConfigError || isInConfig || hasShownConfigError.current) return;
		// By the next frame the focus is where the person went.
		const frame = requestAnimationFrame(() => {
			const error = document.getElementById("edit-config-error");
			if (!error || !boxRef.current || !footerRef.current) return;
			hasShownConfigError.current = true;
			// A footer in the flow covers nothing: there the sheet ends the view.
			const end = Math.min(
				footerRef.current.getBoundingClientRect().top,
				boxRef.current.getBoundingClientRect().bottom,
			);
			if (error.getBoundingClientRect().bottom <= end) return;
			error.scrollIntoView({ block: "nearest" });
			// A field with the focus stays in view when both don't fit.
			const active = document.activeElement;
			if (fieldsRef.current?.contains(active)) active?.scrollIntoView({ block: "nearest" });
		});
		return () => cancelAnimationFrame(frame);
	}, [isInSheet, hasConfigError, isInConfig]);

	const change = (next: (values: BlockValues) => BlockValues) => {
		setDropped(null);
		setValues(next);
	};
	const form: Form = {
		saved: base,
		values,
		config,
		errors: visibleErrors,
		isLocked: isBroken,
		text: (key, fallback = "") => {
			const value = config[key];
			return typeof value === "string" ? value : fallback;
		},
		set: (patch) => change((now) => ({ ...now, ...patch })),
		setConfig: (patch) =>
			change((now) => {
				const settings = parseConfig(now.config);
				// The fields are locked then. An upload that ends now changes nothing either.
				if (!settings) return now;
				const next = patchConfig(block.type, settings, patch, latest.current.session.parked, base);
				return { ...now, config: JSON.stringify(next, null, 2) };
			}),
		leave: (id, label) => {
			// Compared first: leaving a field that is fine changes nothing, the notice included.
			if (JSON.stringify(tidyBlockValues(values)) !== JSON.stringify(values)) {
				change(tidyBlockValues);
			}
			touch(id, label);
		},
		touch,
		forget,
	};

	// ── Closing ─────────────────────────────────────────────────────────────
	useUnsavedChanges(!isClosed && (isDirty || isSaving), isSaving);
	const close = () => {
		setIsClosed(true);
		latest.current.session.isClosed = true;
		if (frame) frame.close(onClose);
		else onClose();
	};
	const leave = async () => {
		if (isLocked || isClosed) return;
		const { session } = latest.current;
		// A request may still write, so "Discard changes" can't be promised then.
		if (await requestDiscard(session.isSending ? "saving" : "block")) session.panel?.close();
	};
	// A save that ends while a question about leaving is open closes the editor under it. Nothing is
	// left to lose then, and a new request with nothing unsaved answers the open one with "stay".
	// biome-ignore lint/correctness/useExhaustiveDependencies: isClosed is when to look
	useEffect(() => {
		const { current } = latest;
		return () => {
			if (!current.session.isClosed) return;
			// After every form that goes away with the editor.
			queueMicrotask(() => {
				if (!unsavedEditSnapshot().dirty) void requestDiscard("block");
			});
		};
	}, [isClosed]);
	useBackToClose(!isClosed, () => {
		if (!unsavedEditSnapshot().dirty) {
			close();
			return true;
		}
		void leave();
		return false;
	});

	// ── Saving ──────────────────────────────────────────────────────────────
	const rebase = (next: Block) => {
		setBase(next);
		onRebase?.(next);
	};
	const send = async (values: BlockValues, from: Block, add = false): Promise<void> => {
		const { session } = latest.current;
		const data = blockColumns(values, from);
		const sent: Sent = { from, block: applyBlockEdits(from, data, from), add };
		let result: BlockSaveResult | undefined;
		session.isSending = true;
		setIsSending(true);
		try {
			const answer = await onSave(
				{ id: block.id, socialIcons: null, ...data },
				{ ...changedBlockFields(from, data), ...(add && { add }) },
			);
			result = answer ?? undefined;
		} catch (error) {
			result = { status: "failed", failure: saveFailure(error) };
		}
		session.isSending = false;
		if (session.isClosed) return;
		if (session.panel) session.panel.answer(sent, result);
		else session.waiting = { sent, result };
	};
	/** Moves the editor onto the stored block with what was typed since the request. */
	const standOn = (stored: Block, sent: Sent) => {
		const { values } = latest.current;
		const next = stored === sent.block ? values : moveValues(values, sent.block, stored);
		return { next, hasNewer: hasBlockEditChanges(stored, blockColumns(next, stored)) };
	};
	const answer = (sent: Sent, result?: BlockSaveResult) => {
		/** In the ref at once: this panel may be taken away before it draws again. */
		const show = (change: Partial<Outcome>) => {
			const outcome = { ...latest.current.outcome, ...change };
			latest.current.outcome = outcome;
			setFailure(outcome.failure);
			setNewest(outcome.newest);
		};
		setIsSending(false);
		// Without an answer the page has dealt with the result.
		if (!result) return;
		if (result.status === "failed") return show({ failure: result.failure });
		if (result.status === "deleted") return show({ failure: DELETED });
		const isConflict = result.status === "conflict";
		const stored = isConflict ? result.newest : (result.block ?? sent.block);
		if (isConflict && hasBlockEditChanges(stored, applyBlockEdits(sent.from, sent.block, stored))) {
			return show({ newest: stored });
		}
		const { next, hasNewer } = standOn(stored, sent);
		if (!hasNewer && !isConflict && !isImageBusy) return close();
		latest.current.values = next;
		setValues(next);
		rebase(stored);
		// Both places saved the same thing: nothing to choose. The page still says what was saved.
		if (!hasNewer && isConflict) void send(next, stored, sent.add);
	};
	const save = (current: BlockValues = values, from: Block = base, add = false) => {
		// The session knows before the next render does.
		if (isSaving || latest.current.session.isSending || isClosed) return;
		if (failure?.canRetry === false) return;
		setFailure(null);
		setDropped(null);
		const tidied = tidyBlockValues(current);
		setValues(tidied);
		// A new object each time, so the status line answers a second press too.
		if (isImageBusy) return setFailure({ ...UPLOADING });
		if (check(blockErrors(block.type, tidied, from))) void send(tidied, from, add);
	};

	const saveMine = () => {
		if (!newest) return;
		setNewest(null);
		rebase(newest);
		save(moveValues(values, base, newest), newest);
	};
	const useOther = () => {
		if (!newest) return;
		setNewest(null);
		clear();
		const { session } = latest.current;
		// The controls show the other version from here, so an unfinished time is gone.
		setDropped({ base, values: withTypedTimes(values, values, base), parked: session.parked });
		session.parked = {};
		setDiscards((count) => count + 1);
		rebase(newest);
		setValues(blockValues(newest));
	};
	const undoOther = () => {
		if (!dropped) return;
		// This button goes away with the line it stands in.
		footerRef.current?.querySelector<HTMLElement>("[aria-keyshortcuts]")?.focus();
		setDropped(null);
		latest.current.session.parked = dropped.parked;
		setValues(moveValues(dropped.values, dropped.base, base));
	};

	// ── Focus ───────────────────────────────────────────────────────────────
	const returnTo = useRef<string | null>(null);
	const restoreTimes = useEffectEvent((typed: BlockValues) =>
		withTypedTimes(latest.current.values, typed, base),
	);
	useLayoutEffect(() => {
		latest.current.groups = openGroups;
	}, [openGroups]);
	useLayoutEffect(() => {
		if (lastPlace?.block === block.id) {
			const { field, groups, session } = lastPlace;
			// The upload ended with the field that went away.
			const outcome =
				lastPlace.outcome.failure?.text === UPLOADING.text
					? { ...lastPlace.outcome, failure: null }
					: lastPlace.outcome;
			const values = restoreTimes(lastPlace.values);
			returnTo.current = field;
			setOpenGroups(groups);
			setValues(values);
			// In the ref at once: React's development checks take this panel away and put it back
			// before it draws again, and an answer that waited is worked out below.
			latest.current.groups = groups;
			latest.current.values = values;
			latest.current.session = session;
			latest.current.outcome = outcome;
			setIsSending(session.isSending);
			setFailure(outcome.failure);
			setNewest(outcome.newest);
			setDropped(outcome.dropped);
			setReadable(outcome.readable);
		}
		lastPlace = null;
		const fields = fieldsRef.current;
		const { current } = latest;
		return () => {
			const { groups, values, session, outcome } = current;
			if (session.isClosed) return;
			const active = document.activeElement;
			const field = active?.id && fields?.contains(active) ? active.id : returnTo.current;
			const memory = { block: block.id, field, groups, values, session, outcome };
			lastPlace = memory;
			// Long enough for the other place to mount.
			setTimeout(() => {
				if (lastPlace === memory) lastPlace = null;
			}, 100);
		};
	}, [block.id]);
	// After the effect above, which finds the session of the panel before this one.
	useLayoutEffect(() => {
		const { session } = latest.current;
		const panel = { answer, close };
		session.panel = panel;
		const { waiting } = session;
		session.waiting = null;
		if (waiting) answer(waiting.sent, waiting.result);
		return () => {
			if (session.panel === panel) session.panel = null;
		};
	});
	const firstFocus = (): HTMLElement | null => {
		const field = returnTo.current && document.getElementById(returnTo.current);
		if (field) return field;
		// On touch a text field would open the keyboard.
		if (window.matchMedia("(pointer: coarse)").matches) return null;
		return fieldsRef.current?.querySelector<HTMLElement>(FIELD) ?? null;
	};
	const focusFirst = useEffectEvent(() => {
		// An open question keeps it.
		if (!newest) (firstFocus() ?? headingRef.current)?.focus();
	});
	useEffect(() => {
		// In a sheet the dialog places the focus.
		if (isInSheet || !window.matchMedia(LG_QUERY).matches) return;
		focusFirst();
		// A group that was open before opens again with the next render. Until then its fields
		// can't take the focus.
		const next = requestAnimationFrame(() => {
			if (returnTo.current && document.activeElement === document.body) focusFirst();
		});
		return () => cancelAnimationFrame(next);
	}, [isInSheet]);

	const register = frame?.register;
	useEffect(() => {
		register?.({ leave: () => void leave(), firstFocus });
	});
	useEffect(() => () => register?.(null), [register]);

	// The fields and the preview share one scrolling box in the sheet.
	const isPreview = frame?.isPreview ?? false;
	const fieldsScroll = useRef(0);
	useLayoutEffect(() => {
		const box = boxRef.current;
		if (isInSheet && box) box.scrollTop = isPreview ? 0 : fieldsScroll.current;
	}, [isInSheet, isPreview]);

	/** Menus and dialogs opened from here are not inside the element's own box. */
	const isOwnKey = (event: React.KeyboardEvent) =>
		event.target instanceof Element &&
		event.currentTarget.contains(event.target) &&
		// Base UI prevents every key but Tab on a button that is busy.
		(!event.defaultPrevented || !!event.target.closest('button[aria-busy="true"]')) &&
		!event.nativeEvent.isComposing;
	const leaveOnEscape = (event: React.KeyboardEvent) => {
		// The sheet has its own Escape.
		if (event.key !== "Escape" || isInSheet || !isOwnKey(event)) return;
		event.preventDefault();
		void leave();
	};
	const saveOnEnter = (event: React.KeyboardEvent) => {
		const { target } = event;
		if (
			event.key === "Enter" &&
			!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
			((target instanceof HTMLInputElement && ONE_LINE.has(target.type)) ||
				(target instanceof HTMLTextAreaElement && target.dataset.oneLine !== undefined)) &&
			isOwnKey(event)
		) {
			event.preventDefault();
			if (!event.repeat) save();
		}
	};

	const title = `Edit ${blockTypeLabel(block.type).toLowerCase()}`;
	const name = editorBlockName({ type: block.type, title: values.title, config: readable });
	const linkSummary = [
		config.newTab === false && "Opens in the same tab",
		!!config.noFollow && "Search engines asked not to follow",
	];
	const lookSummary = [
		!!(config.customBgColor || config.customTextColor) && "Custom colors",
		block.type !== "link" && !!config.isOutlined && "Outlined",
	];
	const summaryOf = (parts: (string | false)[]) => parts.filter(Boolean).join(", ") || undefined;
	const notes = scheduleNotes({
		block: { ...columns, status: block.status, isEnabled: block.isEnabled },
		...effect,
		schedulerConfigured: scheduler?.configured === true,
	});
	const hasLook =
		block.type === "link" ||
		block.type === "vcard" ||
		(block.type === "connect" && config.displayMode !== "inline");
	const missing = saved.isDraft && saved.missing ? <Missing saved={saved} /> : null;
	const fade = frame?.fades && "duration-fast motion-safe:animate-in motion-safe:fade-in-0";

	const titleHint = () => {
		if (block.type === "link") {
			return 'If you leave it blank, visitors see "Visit" and the name of the site, like "Visit example.com".';
		}
		if (block.type === "text" || block.type === "divider") return "Only you see this title.";
		if (block.type === "vcard") {
			return form.text("buttonText").trim()
				? "Only you see this title."
				: "Visitors see this on the button.";
		}
		if (block.type === "connect") {
			return 'Visitors see this above the form. If you leave it blank, they see "Contact me".';
		}
	};
	const titleField = (
		<TextField
			form={form}
			id="edit-title"
			label="Title"
			value={values.title}
			onChange={(title) => form.set({ title })}
			max={200}
			optional={["link", "image", "embed", "connect", "text", "divider", "vcard"].includes(
				block.type,
			)}
			hint={titleHint()}
		/>
	);

	const fields = (
		// Only the fields: the page drawn beside them in the sheet can hold a form of its own, and
		// a browser reloads the page when a form inside a form is sent.
		<form
			ref={fieldsRef}
			noValidate
			hidden={isPreview}
			onSubmit={(event) => event.preventDefault()}
			onKeyDown={saveOnEnter}
			className={cn(isInSheet && "shrink-0 pb-4", fade)}
		>
			{isBroken && visibleErrors["edit-config"] && (
				<div className={cn("px-4", isInSheet ? "pt-2" : "pt-4")}>
					<Alert variant="warning" role="status">
						<CircleAlert aria-hidden="true" />
						<AlertDescription className="space-y-2">
							<p>The fields below are locked until the block settings under Advanced work again.</p>
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									flushSync(() => group("advanced").onOpenChange(true));
									document.getElementById("edit-config")?.focus();
								}}
							>
								Go to Advanced
							</Button>
						</AlertDescription>
					</Alert>
				</div>
			)}
			<fieldset disabled={isBroken} className="contents">
				<div className={cn("space-y-4 px-4 pb-4", isInSheet ? "pt-2" : "pt-4")}>
					{saved.featureOff && <FeatureOff feature={saved.featureOff} />}
					{!TITLE_LAST.has(block.type) &&
						block.type !== "embed" &&
						block.type !== "connect" &&
						titleField}
					{block.type === "link" && <LinkFields form={form} />}
					{block.type === "header" && <HeadingFields form={form} />}
					{block.type === "text" && <TextFields form={form} />}
					{block.type === "image" && <ImageFields form={form} />}
					{block.type === "embed" && <EmbedFields form={form} title={titleField} />}
					{block.type === "divider" && <DividerFields form={form} />}
					{block.type === "connect" && <ConnectFields form={form} title={titleField} />}
					{block.type === "vcard" && <CardFields form={form} />}
					{block.type === "location" && <LocationFields form={form} />}
					{/* The Look of a contact card comes before its title. */}
					{block.type !== "vcard" && (
						<>
							{TITLE_LAST.has(block.type) && titleField}
							{missing}
						</>
					)}
				</div>

				{block.type === "link" && (
					<CollapsibleSection
						label="Link options"
						summary={summaryOf(linkSummary)}
						{...group("link")}
					>
						<SwitchRow
							label="Open in new tab"
							disabled={form.isLocked}
							checked={config.newTab !== false}
							onCheckedChange={(newTab) => form.setConfig({ newTab })}
						/>
						<SwitchRow
							label="Tell search engines not to follow this link"
							disabled={form.isLocked}
							checked={!!config.noFollow}
							onCheckedChange={(noFollow) => form.setConfig({ noFollow })}
						/>
					</CollapsibleSection>
				)}

				{hasLook && (
					<CollapsibleSection label="Look" summary={summaryOf(lookSummary)} {...group("look")}>
						<LookFields form={form} hasOutline={block.type !== "link"} />
					</CollapsibleSection>
				)}

				{block.type === "vcard" && (
					<div className="space-y-4 border-t border-border p-4">
						{titleField}
						{missing}
					</div>
				)}
			</fieldset>

			<CollapsibleSection
				label="Schedule"
				summary={scheduleSummary(columns, now)}
				{...group("schedule")}
			>
				<p className="text-helper text-muted-foreground">
					Show this block only between these times. Leave one blank for no limit.
				</p>
				<FieldGroup columns={2}>
					{(
						[
							["edit-start", "Starts", "scheduledStart"],
							["edit-end", "Ends", "scheduledEnd"],
						] as const
					).map(([id, label, name]) => (
						<FormField
							key={id}
							id={id}
							label={label}
							error={visibleErrors[id]}
							onBlur={() => form.leave(id, label)}
						>
							{(control) => (
								<DateTimeInput
									{...control}
									ref={name === "scheduledStart" ? startRef : undefined}
									value={values[name]}
									onValueChange={(value) => form.set({ [name]: value })}
									aria-describedby={[control["aria-describedby"], "edit-schedule-notes"]
										.filter(Boolean)
										.join(" ")}
								/>
							)}
						</FormField>
					))}
				</FieldGroup>
				<div id="edit-schedule-notes" className="space-y-2 text-helper text-muted-foreground">
					<p>{scheduleZoneText(settings?.timezone)}</p>
					{notes.map(({ text, tone }) =>
						tone === "warning" ? <Warning key={text}>{text}</Warning> : <p key={text}>{text}</p>,
					)}
				</div>
				{(values.scheduledStart || values.scheduledEnd) && (
					<Button
						variant="outline"
						size="sm"
						{...FOCUS_ON_RELEASE}
						onClick={() => {
							form.set({ scheduledStart: "", scheduledEnd: "" });
							// This button goes away with the times.
							startRef.current?.focus();
						}}
					>
						Clear schedule
					</Button>
				)}
			</CollapsibleSection>

			<CollapsibleSection label="Advanced" {...group("advanced")}>
				<FormField
					id="edit-config"
					label="Block settings as JSON"
					hint="Most people never need this. It holds the same settings as the fields above, as code."
					error={visibleErrors["edit-config"]}
					onBlur={() => {
						setIsInConfig(false);
						form.leave("edit-config", "Block settings as JSON");
					}}
				>
					{(control) => (
						<Textarea
							{...control}
							value={values.config}
							onFocus={() => setIsInConfig(true)}
							onChange={(event) => form.set({ config: event.target.value })}
							rows={6}
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							className="font-mono"
						/>
					)}
				</FormField>
				{isBroken && parseConfig(readable) && (
					<Button
						variant="outline"
						size="sm"
						className="h-auto min-h-(--control-height-compact) max-w-full py-1 whitespace-normal"
						{...FOCUS_ON_RELEASE}
						onClick={() => {
							form.set({ config: readable });
							// This button goes away.
							document.getElementById("edit-config")?.focus();
						}}
					>
						Undo my changes to these settings
					</Button>
				)}
			</CollapsibleSection>

			{onDelete && (
				<div className="border-t border-border p-2">
					<Button
						variant="ghost"
						className="px-2 text-destructive hover:text-destructive"
						{...FOCUS_ON_RELEASE}
						onClick={onDelete}
					>
						<Trash2 aria-hidden="true" />
						Delete block
					</Button>
				</div>
			)}
		</form>
	);

	const guardedFields = (
		<DiscardCount value={discards}>
			<ReportBusyImage value={reportBusyImage}>{fields}</ReportBusyImage>
		</DiscardCount>
	);

	return (
		<>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: Escape is a shortcut for "Back to blocks" */}
			<div
				ref={boxRef}
				data-block-editor=""
				onKeyDown={leaveOnEscape}
				onScroll={(event) => {
					if (!isPreview) fieldsScroll.current = event.currentTarget.scrollTop;
				}}
				onFocus={({ target, currentTarget }) => {
					// The focus went on: from here the field it is in counts.
					if (target.id !== returnTo.current) returnTo.current = null;
					// Browsers scroll a focused text area only as far as its cursor, which can leave
					// the rest behind the footer. `:focus-visible` skips presses on buttons.
					if (currentTarget.contains(target) && target.matches(":focus-visible")) {
						target.scrollIntoView?.({ block: "nearest" });
					}
				}}
				// A pressed date field has no margin of its own (`index.css` says why), so its frame scrolls after.
				onClick={({ target }) => {
					if (isInSheet && target instanceof HTMLInputElement && target.type.startsWith("date")) {
						target.closest('[data-slot="form-field"]')?.scrollIntoView?.({ block: "nearest" });
					}
				}}
				// The margin under a field is room for its error, which may show only once the field is left.
				className={
					isInSheet
						? "relative flex min-h-24 flex-1 flex-col overflow-y-auto overscroll-contain **:scroll-mt-[8px] **:scroll-mb-[calc(var(--save-bar-height,64px)+min(5rem,10dvh)+var(--toast-room,0rem))] [&_input[type^=date]:active]:scroll-mb-0"
						: "w-full min-w-0 space-y-4"
				}
			>
				{isInSheet ? (
					<>
						{guardedFields}
						{frame.preview && (
							<div
								hidden={!isPreview}
								className={cn(isPreview && "flex shrink-0 grow flex-col px-4 pt-2 pb-4", fade)}
							>
								{frame.preview}
							</div>
						)}
					</>
				) : (
					<>
						<div className="space-y-2">
							<Button variant="ghost" className="-ms-3.5" onClick={() => void leave()}>
								<ArrowLeft aria-hidden="true" />
								Back to blocks
							</Button>
							<h2
								ref={headingRef}
								tabIndex={-1}
								className="w-fit rounded-sm font-display text-heading focus-ring"
							>
								{title}
							</h2>
							{/* 4px under the title, clear of its focus ring. */}
							{name && <p className="-mt-1 truncate text-helper text-muted-foreground">{name}</p>}
						</div>
						<div className="overflow-hidden rounded-xl border border-border bg-card shadow-surface">
							{guardedFields}
						</div>
					</>
				)}
				<div
					ref={footerRef}
					data-save-surface=""
					data-in-flow={isInFlow || undefined}
					className={
						isInSheet
							? "sticky bottom-0 z-10 mt-auto shrink-0 border-t border-border bg-popover pb-[env(safe-area-inset-bottom)] data-in-flow:static"
							: "sticky bottom-4 z-10 rounded-lg border border-border bg-card shadow-overlay short:static data-in-flow:static dark:border-input-border"
					}
				>
					<SaveStatus
						isDirty={isDirty}
						isSaving={isSaving}
						onSave={() => save()}
						onDiscard={() => void leave()}
						errorCount={errorCount}
						saveError={failure}
						announce={blurError}
						// With a wrong value nothing is saved, so the line promises nothing.
						idleText={
							isDirty && hasProblem
								? undefined
								: (saveOutcomeText({ ...effect, block: saved }) ?? undefined)
						}
						action={
							saved.isDraft
								? {
										label: "Save and add to page",
										shortLabel: "Add to page",
										onClick: () => save(values, base, true),
										// With a wrong value the press goes to its field.
										disabled: !!missing && !hasProblem,
										describedBy: missing ? "edit-missing" : undefined,
									}
								: undefined
						}
						notice={
							dropped
								? {
										text: "Showing the other version.",
										action: { label: "Undo", onClick: undoOther },
									}
								: undefined
						}
					/>
				</div>
			</div>
			{newest && <EndLeaveQuestion />}
			<BlockConflictDialog
				open={newest !== null}
				fields={newest ? conflictFields(base, columns, newest) : undefined}
				replacesLinks={newest ? replacesLinks(base, columns, newest) : undefined}
				onKeepEditing={() => setNewest(null)}
				onUseOther={useOther}
				onSaveMine={saveMine}
			/>
		</>
	);
}

// ── Parts ───────────────────────────────────────────────────────────────────

/** Answers an open question about leaving with "stay", so the one about another version stands alone. */
function EndLeaveQuestion() {
	const request = useDiscardRequest();
	useEffect(() => request?.settle(false), [request]);
	return null;
}

function Warning({ children }: { children: ReactNode }) {
	return (
		<p className="flex gap-2 text-warning">
			<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
			<span className="min-w-0">{children}</span>
		</p>
	);
}

/** "This draft still needs an address.", with the part named as in the toast after a save. */
function Missing({ saved }: { saved: ReturnType<typeof toSavedBlock> }) {
	const text = saveResultText({
		mode: undefined,
		canPublish: false,
		audience: "visitors",
		block: saved,
	});
	return (
		<p id="edit-missing" className="text-helper text-muted-foreground">
			{text.replace("Draft saved. It", "This draft")}
		</p>
	);
}

function FeatureOff({ feature }: { feature: "messages" | "contact cards" }) {
	const isMessages = feature === "messages";
	return (
		<Alert variant="warning" role="note">
			<CircleAlert aria-hidden="true" />
			<AlertDescription>
				{isMessages
					? "Messages are off, so this block isn't on your page. "
					: "Contact cards are off, so this block isn't on your page. "}
				<Link
					href={(isMessages ? "/admin/inbox" : "/admin/design/branding#contact-card") as Route}
					className="rounded-sm focus-ring"
				>
					{isMessages ? "Turn them on in Inbox" : "Turn them on in Branding"}
				</Link>
			</AlertDescription>
		</Alert>
	);
}

const SAVED_LOGIN = (
	<Warning>
		Visitors get this link without the sign-in name and password. The saved address stays until you
		change it.
	</Warning>
);

interface TextFieldProps {
	form: Form;
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	type?: "text" | "url" | "email" | "tel" | "date";
	placeholder?: string;
	hint?: ReactNode;
	max?: number;
	optional?: boolean;
	/**
	 * A sentence that may be longer than the field: it wraps. Still one line of text: Enter saves,
	 * and a phone's key says Done.
	 */
	wraps?: boolean;
}

const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ");

function TextField({
	form,
	id,
	label,
	optional,
	value,
	onChange,
	type = "text",
	placeholder,
	hint,
	max,
	wraps = false,
}: TextFieldProps) {
	const error = form.errors[id];
	return (
		<FormField
			id={id}
			label={label}
			optional={optional}
			hint={type === "url" && !error && isSavedLogin(id, value, form.saved) ? SAVED_LOGIN : hint}
			error={error}
			counter={max === undefined ? undefined : { value, max }}
			onBlur={() => form.leave(id, label)}
		>
			{(control) =>
				wraps ? (
					<Textarea
						{...control}
						data-one-line=""
						value={value}
						onChange={(event) => {
							const box = event.target;
							const text = oneLine(box.value);
							if (text !== box.value) {
								// React would write the changed text back with the caret at the end.
								const caret = oneLine(box.value.slice(0, box.selectionEnd)).length;
								box.value = text;
								box.setSelectionRange(caret, caret);
							}
							onChange(text);
						}}
						placeholder={placeholder}
						autoComplete="off"
						enterKeyHint="done"
						rows={2}
					/>
				) : type === "date" ? (
					<DateTimeInput
						{...control}
						type="date"
						value={value}
						onValueChange={onChange}
						autoComplete="off"
					/>
				) : (
					<Input
						{...control}
						type={type}
						value={value}
						onChange={(event) => onChange(event.target.value)}
						placeholder={placeholder}
						autoComplete="off"
						enterKeyHint="done"
					/>
				)
			}
		</FormField>
	);
}

/** A text field for one setting in the config. */
function ConfigField({
	name,
	fallback,
	...props
}: Omit<TextFieldProps, "value" | "onChange"> & {
	name: string;
	/** What the page shows while nothing is stored. */
	fallback?: string;
}) {
	return (
		<TextField
			{...props}
			value={props.form.text(name, fallback)}
			onChange={(value) => props.form.setConfig({ [name]: value })}
		/>
	);
}

interface ConfigChoiceProps {
	form: Form;
	id: string;
	label: string;
	name: string;
	/** What the page uses while nothing is stored. */
	fallback: string;
	options: Record<string, string>;
	hint?: string;
}

function ConfigSelect({ form, id, label, name, fallback, options, hint }: ConfigChoiceProps) {
	return (
		<FormField id={id} label={label} hint={hint}>
			{(control) => (
				<Select
					{...control}
					value={form.text(name, fallback)}
					onValueChange={(value) => form.setConfig({ [name]: value })}
					items={items(options)}
				/>
			)}
		</FormField>
	);
}

function ConfigSegments({ form, id, label, name, fallback, options, hint }: ConfigChoiceProps) {
	return (
		<FormField id={id} label={label} hint={hint} group>
			{(control) => (
				<SegmentedControl
					{...control}
					disabled={form.isLocked}
					value={form.text(name, fallback)}
					onValueChange={(value) => form.setConfig({ [name]: value })}
					options={items(options)}
				/>
			)}
		</FormField>
	);
}

// ── Fields by type ──────────────────────────────────────────────────────────

const BAR = "block rounded-xs bg-input-border";
/** Small drawings of the three card styles. */
const CARD_STYLES = [
	{
		value: "classic",
		title: "Button",
		media: (
			<span className="flex h-12 items-center bg-surface-2 px-2 group-data-checked/tile:bg-card">
				<span className={cn(BAR, "mx-auto h-1.5 w-1/2")} />
			</span>
		),
	},
	{
		value: "thumbnail",
		title: "Thumbnail",
		media: (
			<span className="flex h-12 items-center gap-2 bg-surface-2 px-2 group-data-checked/tile:bg-card">
				<span className={cn(BAR, "size-7 shrink-0")} />
				<span className={cn(BAR, "h-1.5 w-1/2")} />
			</span>
		),
	},
	{
		value: "featured",
		title: "Featured image",
		media: (
			<span className="flex h-12 flex-col justify-between bg-surface-2 p-1.5 group-data-checked/tile:bg-card">
				<span className={cn(BAR, "h-6")} />
				<span className={cn(BAR, "h-1.5 w-1/2")} />
			</span>
		),
	},
];

function LinkFields({ form }: { form: Form }) {
	const variant = form.text("variant", "classic");
	const service = EMBED_PROVIDERS.find(({ id }) => id === serviceOf(form.values.url))?.label;
	return (
		<>
			<TextField
				form={form}
				id="edit-url"
				label="Address"
				type="url"
				value={form.values.url}
				onChange={(url) => form.set({ url })}
				placeholder="https://example.com"
				hint={
					service &&
					`This is a ${service} link. To play it on your page, add an Embed block instead.`
				}
			/>
			<ConfigField
				form={form}
				id="edit-description"
				label="Description"
				name="description"
				max={200}
				optional
				wraps
			/>
			<FormField id="edit-variant" label="Card style" group>
				{(control) => (
					<ChoiceGroup
						{...control}
						columns={3}
						className="@min-[21rem]/choices:grid-cols-3"
						disabled={form.isLocked}
						value={variant}
						onValueChange={(variant) => form.setConfig({ variant })}
					>
						{CARD_STYLES.map((style, index) => (
							<ChoiceTile
								key={style.value}
								{...style}
								// Alone on the last line it fills it. Not `last:`: the radio's own hidden input is last.
								className={
									index === CARD_STYLES.length - 1
										? "@max-[21rem]/choices:col-span-full"
										: undefined
								}
							/>
						))}
					</ChoiceGroup>
				)}
			</FormField>
			{(variant === "thumbnail" || variant === "featured") && (
				<ImageUploadField
					// Another purpose crops to another shape.
					key={variant}
					id="edit-thumbnail"
					label={variant === "thumbnail" ? "Thumbnail" : "Featured image"}
					value={form.text("thumbnail")}
					purpose={variant === "thumbnail" ? "block_thumbnail" : "block_image"}
					aspectRatio={variant === "thumbnail" ? "logo" : "banner"}
					error={form.errors["edit-thumbnail"]}
					onBlur={() =>
						form.leave("edit-thumbnail", variant === "thumbnail" ? "Thumbnail" : "Featured image")
					}
					onUploadComplete={(url) => form.setConfig({ thumbnail: url || undefined })}
				/>
			)}
			<FormField
				id="edit-icon"
				label="Icon"
				optional
				hint={
					variant === "thumbnail" && form.text("thumbnail").trim()
						? "The thumbnail replaces the icon. Remove the thumbnail to show the icon."
						: "Shows on the left of the button."
				}
			>
				{(control) => (
					<IconFieldContext value={{ id: control.id, value: form.values.icon }}>
						<IconPicker
							{...control}
							value={form.values.icon}
							onChange={(icon) => form.set({ icon })}
						/>
					</IconFieldContext>
				)}
			</FormField>
			<SwitchRow
				label="Highlight"
				description="Fills the button with your primary color."
				disabled={form.isLocked}
				checked={!!form.config.isHighlighted}
				onCheckedChange={(isHighlighted) => form.setConfig({ isHighlighted })}
			/>
		</>
	);
}

function HeadingFields({ form }: { form: Form }) {
	return (
		<ConfigSelect
			form={form}
			id="edit-heading-level"
			label="Heading level"
			name="headingLevel"
			fallback="h2"
			options={{ h2: "Main heading", h3: "Subheading", h4: "Small heading" }}
			hint="Your name is the top heading. Use Main heading for each new section."
		/>
	);
}

function TextFields({ form }: { form: Form }) {
	const body = form.text("body");
	return (
		<>
			<FormField
				id="edit-body"
				label="Text"
				error={form.errors["edit-body"]}
				counter={{ value: body, max: TEXT_MAX }}
				onBlur={() => form.leave("edit-body", "Text")}
			>
				{(control) => (
					<Textarea
						{...control}
						value={body}
						onChange={(event) => form.setConfig({ body: event.target.value })}
						rows={5}
						placeholder="Write something here."
					/>
				)}
			</FormField>
			<ConfigSegments
				form={form}
				id="edit-text-align"
				label="Alignment"
				name="textAlign"
				fallback="left"
				options={{ left: "Left", center: "Center", right: "Right" }}
			/>
		</>
	);
}

function ImageFields({ form }: { form: Form }) {
	const src = form.text("src");
	const isUndescribed = src !== "" && form.text("alt").trim() === "";
	const aspect = form.text("aspect", "auto");
	return (
		<>
			<ImageUploadField
				id="edit-src"
				label="Image"
				value={src}
				purpose="block_image"
				aspectRatio="banner"
				previewFit={aspect !== "auto" && form.text("fit") === "cover" ? "cover" : "contain"}
				error={form.errors["edit-src"]}
				onBlur={() => form.leave("edit-src", "Image")}
				onUploadComplete={(src, size) =>
					form.setConfig({ src, width: size?.width, height: size?.height })
				}
			/>
			<ConfigField
				form={form}
				id="edit-alt"
				label="Description for people who can't see it"
				name="alt"
				placeholder="A red bicycle outside a cafe"
				max={200}
				wraps
				hint={
					isUndescribed ? (
						<Warning>
							{form.values.title.trim()
								? "No description yet. People who can't see the picture will only hear the title."
								: "No description yet. People who can't see the picture will only hear that there is one."}
						</Warning>
					) : (
						"Describe the picture for people who can't see it. If you leave this blank, the title is read instead."
					)
				}
			/>
			<ConfigField
				form={form}
				id="edit-caption"
				label="Caption"
				name="caption"
				max={200}
				optional
				wraps
			/>
			<ConfigSelect
				form={form}
				id="edit-aspect"
				label="Shape"
				name="aspect"
				fallback="auto"
				options={{
					auto: "Original",
					"16:9": "Wide (16:9)",
					"1:1": "Square (1:1)",
					"4:5": "Tall (4:5)",
				}}
			/>
			{aspect !== "auto" && (
				<ConfigSelect
					form={form}
					id="edit-image-fit"
					label="Image fit"
					name="fit"
					fallback="contain"
					options={{ contain: "Fit whole image", cover: "Crop to fill" }}
					hint="Fit shows the whole image. Crop fills the shape and trims the edges."
				/>
			)}
			<TextField
				form={form}
				id="edit-url"
				label="Link"
				type="url"
				value={form.values.url}
				onChange={(url) => form.set({ url })}
				placeholder="https://example.com"
				optional
				hint="Opens when someone taps or clicks the image."
			/>
		</>
	);
}

const SERVICES: SelectItem[] = [
	...EMBED_PROVIDERS.map(({ id, label }) => ({ value: id, label })),
	{ value: "custom", label: "Custom" },
];
// en-GB: no comma before "or", as in every other list.
const SERVICE_NAMES = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(
	EMBED_PROVIDERS.map(({ label }) => label),
);
const EMBED_HINTS: Record<string, string> = {
	youtube: "If you can, pick a video with captions.",
	custom:
		"Use the https address the other site gives you for embedding. Some pages can't be shown inside another page.",
};

/** The service whose player this address opens. */
const serviceOf = (url: string) =>
	EMBED_PROVIDERS.find(({ id }) => validateEmbedUrl(id, normalizeUrl(url)))?.id;

function EmbedFields({ form, title }: { form: Form; title: ReactNode }) {
	const { embedType, embedUrl } = form.values;
	return (
		<>
			<TextField
				form={form}
				id="edit-embed-url"
				label="Link to the video, playlist or page"
				type="url"
				value={embedUrl}
				onChange={(embedUrl) =>
					form.set({
						embedUrl,
						// Another service's link never saves under the present one, so the service follows it.
						embedType: embedType === "custom" ? embedType : (serviceOf(embedUrl) ?? embedType),
					})
				}
				placeholder={EMBED_URL_PATTERNS[embedType]?.placeholder ?? "https://example.com"}
				// Own keys only: a stored type can be any word, such as "__proto__".
				hint={Object.hasOwn(EMBED_HINTS, embedType) ? EMBED_HINTS[embedType] : undefined}
			/>
			<FormField
				id="edit-embed-type"
				label="Service"
				hint={`LinkDen picks this from a ${SERVICE_NAMES} link. For any other site, choose Custom.`}
				error={form.errors["edit-embed-type"]}
			>
				{(control) => (
					<Select
						{...control}
						value={embedType}
						onValueChange={(embedType) => form.set({ embedType })}
						placeholder="Choose a service"
						items={SERVICES}
					/>
				)}
			</FormField>
			{title}
			<SwitchRow
				label="Show title"
				disabled={form.isLocked}
				checked={form.config.showTitle !== false}
				onCheckedChange={(showTitle) => form.setConfig({ showTitle })}
			/>
			<ConfigSelect
				form={form}
				id="edit-aspect-ratio"
				label="Shape"
				name="aspectRatio"
				fallback="16:9"
				options={{ "16:9": "Wide (16:9)", "4:3": "Classic (4:3)", "1:1": "Square (1:1)" }}
			/>
			<ConfigSelect
				form={form}
				id="edit-max-width"
				label="Width"
				name="maxWidth"
				fallback="full"
				options={{ sm: "Small", md: "Medium", lg: "Large", full: "Full width" }}
			/>
		</>
	);
}

function DividerFields({ form }: { form: Form }) {
	return (
		<>
			<ConfigSegments
				form={form}
				id="edit-divider-style"
				label="Style"
				name="style"
				fallback="line"
				options={{ line: "Line", space: "Blank space", dots: "Dots" }}
			/>
			<ConfigSegments
				form={form}
				id="edit-divider-size"
				label="Spacing"
				name="size"
				fallback="md"
				options={{ sm: "Small", md: "Medium", lg: "Large" }}
			/>
		</>
	);
}

function ButtonFields({
	form,
	fallback,
	blank = fallback,
	hint,
}: {
	form: Form;
	fallback?: string;
	/** What the button says while the field is blank. */
	blank?: string;
	hint?: string;
}) {
	return (
		<>
			<ConfigField
				form={form}
				id="edit-button-text"
				label="Button text"
				name="buttonText"
				fallback={fallback}
				placeholder={blank}
				hint={hint}
				max={80}
			/>
			<FieldGroup columns={2}>
				<ConfigField
					form={form}
					id="edit-button-emoji"
					label="Button emoji"
					name="buttonEmoji"
					optional
				/>
				<ConfigSegments
					form={form}
					id="edit-emoji-position"
					label="Emoji side"
					name="buttonEmojiPosition"
					fallback="left"
					options={{ left: "Left", right: "Right" }}
				/>
			</FieldGroup>
		</>
	);
}

function ConnectFields({ form, title }: { form: Form; title: ReactNode }) {
	const preset = form.text("preset", "contact");
	// The page's own words for a blank field, for every form type.
	const blank = FORM_TYPES.contact;
	const isInline = form.config.displayMode === "inline";
	return (
		<>
			<FormField
				id="edit-preset"
				label="Form type"
				hint="Visitors always give their name and email, and can add a message."
			>
				{(control) => (
					<Select
						{...control}
						value={preset}
						onValueChange={(next) => form.setConfig(switchFormType(form.config, next))}
						items={Object.entries(FORM_TYPES).map(([value, { label }]) => ({ value, label }))}
					/>
				)}
			</FormField>
			<FormField id="edit-display-mode" label="Show as" group>
				{(control) => (
					<ChoiceGroup
						{...control}
						disabled={form.isLocked}
						value={isInline ? "inline" : "modal"}
						onValueChange={(displayMode) => form.setConfig({ displayMode })}
					>
						<ChoiceTile value="modal" title="Button" />
						<ChoiceTile value="inline" title="Form on the page" />
					</ChoiceGroup>
				)}
			</FormField>
			{title}
			{!isInline && <ButtonFields form={form} fallback={blank?.buttonText} />}
			<ConfigField
				form={form}
				id="edit-success-msg"
				label="Thank-you text"
				name="successMessage"
				fallback={blank?.successMessage}
				placeholder={blank?.successMessage}
				max={200}
				wraps
			/>
			<SwitchRow
				label="Ask where you met"
				disabled={form.isLocked}
				description={'Adds the question "Where did we meet?". Visitors must answer it.'}
				checked={shouldAskWhereMet(form.config)}
				onCheckedChange={(showWhereMet) => form.setConfig({ showWhereMet })}
			/>
		</>
	);
}

function CardFields({ form }: { form: Form }) {
	const rows = useRef<HTMLUListElement>(null);
	const add = useRef<HTMLButtonElement>(null);
	const links = cardLinks(form.config);
	// The whole stored list: an entry that is no link has no row here, and stays.
	const stored: unknown[] = Array.isArray(form.config.urls) ? form.config.urls : [];
	const setLink = (place: number, link: CardLink) =>
		form.setConfig({ urls: stored.map((entry, i) => (i === place ? link : entry)) });
	const removeLink = (place: number, index: number) => {
		flushSync(() => {
			form.setConfig({ urls: stored.filter((_, i) => i !== place) });
			// Each later link moves up one row, and the error it shows goes with it.
			for (let i = place; i < stored.length; i++) {
				// The number on screen after the move: entries that are no link have no row.
				const number = links.filter((link) => link.index <= i).length;
				for (const [part, name] of [
					["label", "label"],
					["url", "address"],
				]) {
					form.forget(`vc-url-${i}-${part}`);
					if (form.errors[`vc-url-${i + 1}-${part}`])
						form.touch(`vc-url-${i}-${part}`, `Link ${number} ${name}`);
				}
			}
		});
		// The row that took its place, else the last one, else the way to add one.
		const left = rows.current?.querySelectorAll<HTMLElement>("[data-remove]");
		(left?.[Math.min(index, left.length - 1)] ?? add.current)?.focus();
	};
	return (
		<>
			<ButtonFields
				form={form}
				blank={form.values.title.trim() || "Save contact"}
				hint="If you leave this blank, the button shows the title."
			/>
			<p className="text-helper text-muted-foreground">
				Add at least one of these: a name, an organization, an email or a phone number. Everything
				else is optional.
			</p>
			<Group title="Personal">
				<FieldGroup columns={2}>
					<ConfigField
						form={form}
						id="vc-fullname"
						label="Full name"
						name="fullName"
						placeholder="Alex Kim"
					/>
					<ConfigField form={form} id="vc-nickname" label="Nickname" name="nickname" />
					<ConfigField form={form} id="vc-birthday" label="Birthday" name="birthday" type="date" />
					<ConfigField
						form={form}
						id="vc-photo"
						label="Photo link"
						name="photo"
						type="url"
						placeholder="https://example.com/photo.jpg"
						hint="Paste the address of a picture that is already online. You can't upload one here."
					/>
				</FieldGroup>
			</Group>
			<Group title="Work">
				<FieldGroup columns={2}>
					<ConfigField form={form} id="vc-org" label="Organization" name="org" />
					<ConfigField form={form} id="vc-jobtitle" label="Job title" name="title" />
				</FieldGroup>
				<ConfigField form={form} id="vc-department" label="Department" name="department" />
			</Group>
			<Group title="Contact">
				<FieldGroup columns={2}>
					<ConfigField
						form={form}
						id="vc-email"
						label="Personal email"
						name="email"
						type="email"
						placeholder="name@example.com"
					/>
					<ConfigField
						form={form}
						id="vc-work-email"
						label="Work email"
						name="workEmail"
						type="email"
					/>
					<ConfigField form={form} id="vc-phone" label="Personal phone" name="phone" type="tel" />
					<ConfigField
						form={form}
						id="vc-work-phone"
						label="Work phone"
						name="workPhone"
						type="tel"
					/>
				</FieldGroup>
				<ConfigField
					form={form}
					id="vc-address"
					label="Address"
					name="address"
					placeholder="123 Main St, City, Country"
				/>
			</Group>
			<Group title="Links">
				{links.length > 0 && (
					<div className="@container/admin-fields">
						<ul ref={rows} className="space-y-4">
							{links.map(({ link, index: place }, index) => (
								<li
									key={place}
									className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-4 @min-[480px]/admin-fields:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] @min-[480px]/admin-fields:gap-x-4"
								>
									<div className="col-span-full min-w-0 @min-[480px]/admin-fields:col-span-1">
										<TextField
											form={form}
											id={`vc-url-${place}-label`}
											label={`Link ${index + 1} label`}
											value={link.label ?? ""}
											onChange={(label) => setLink(place, { ...link, label })}
											placeholder="Website"
										/>
									</div>
									<TextField
										form={form}
										id={`vc-url-${place}-url`}
										label={`Link ${index + 1} address`}
										type="url"
										value={link.url ?? ""}
										onChange={(url) => setLink(place, { ...link, url })}
										placeholder="https://example.com"
									/>
									{/* Level with the box: the label's 20px line and the 8px under it. */}
									<Button
										variant="ghost"
										size="icon"
										className="mt-7"
										data-remove=""
										aria-label={`Remove link ${index + 1}`}
										{...FOCUS_ON_RELEASE}
										onClick={() => removeLink(place, index)}
									>
										<Trash2 aria-hidden="true" />
									</Button>
								</li>
							))}
						</ul>
					</div>
				)}
				{stored.length < MAX_CARD_LINKS ? (
					<Button
						ref={add}
						variant="outline"
						size="sm"
						{...FOCUS_ON_RELEASE}
						onClick={() => {
							flushSync(() => form.setConfig({ urls: [...stored, { label: "", url: "" }] }));
							document.getElementById(`vc-url-${stored.length}-label`)?.focus();
						}}
					>
						<Plus aria-hidden="true" />
						Add a link
					</Button>
				) : (
					<p className="text-helper text-muted-foreground">
						A contact card holds {MAX_CARD_LINKS} links at most.
					</p>
				)}
			</Group>
		</>
	);
}

/** Fields that belong together, read out with their name. */
function Group({ title, children }: { title: string; children: ReactNode }) {
	return (
		<fieldset className="min-w-0 border-t border-border pt-4">
			{/* Floated, or the browser draws it across the line above. */}
			<legend className="float-start mb-3 w-full text-ui font-medium">{title}</legend>
			<div className="clear-both space-y-4">{children}</div>
		</fieldset>
	);
}

function LocationFields({ form }: { form: Form }) {
	const linkType = form.text("linkType", "none");
	// As the page does it: the address, else the title, and a stored place on the map wins.
	const place = form.text("address").trim() || form.values.title.trim();
	const { lat, lng } = (form.config.coordinates ?? {}) as { lat?: unknown; lng?: unknown };
	const coordinates = typeof lat === "number" && typeof lng === "number" ? { lat, lng } : undefined;
	const mapLink =
		linkType === "google" || linkType === "apple" ? getMapUrl(linkType, place, coordinates) : null;
	return (
		<>
			<ConfigField
				form={form}
				id="edit-address"
				label="Address"
				name="address"
				placeholder="San Francisco, CA"
				max={300}
				hint="Add an address or a title. Visitors see the address, or the title if this is blank. To link it to a map, choose one below."
			/>
			<ConfigSelect
				form={form}
				id="edit-link-type"
				label="Map"
				name="linkType"
				fallback="none"
				options={{ google: "Google", apple: "Apple", custom: "Your own link", none: "None" }}
			/>
			{linkType === "custom" && (
				<ConfigField
					form={form}
					id="edit-custom-link"
					label="Your own link"
					name="customLinkUrl"
					type="url"
					placeholder="https://example.com/map"
				/>
			)}
			{mapLink && (
				<a
					href={mapLink}
					target="_blank"
					rel="noopener noreferrer"
					className="inline-flex min-h-6 items-center gap-2 rounded-sm text-helper text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:min-h-11"
				>
					Check the place in {linkType === "google" ? "Google Maps" : "Apple Maps"}
					<ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
					<span className="sr-only"> (opens in new tab)</span>
				</a>
			)}
		</>
	);
}

function LookFields({ form, hasOutline }: { form: Form; hasOutline: boolean }) {
	const background = form.text("customBgColor");
	const isCovered = !hasOutline && !!form.config.isHighlighted && !form.config.isOutlined;
	return (
		<>
			{hasOutline && (
				<SwitchRow
					label="Outlined style"
					disabled={form.isLocked}
					checked={!!form.config.isOutlined}
					onCheckedChange={(isOutlined) => form.setConfig({ isOutlined })}
				/>
			)}
			{isCovered && (
				<p id="edit-look-covered" className="text-helper text-muted-foreground">
					Highlight is on, so these colors aren't used. Turn Highlight off to use them.
				</p>
			)}
			<FieldGroup columns={2}>
				<ColorField
					id="edit-custom-bg"
					label="Button color"
					value={background}
					onChange={(color) => form.setConfig({ customBgColor: color || undefined })}
					error={form.errors["edit-custom-bg"]}
					onBlur={() => form.leave("edit-custom-bg", "Button color")}
					describedBy={isCovered ? "edit-look-covered" : undefined}
				/>
				<ColorField
					id="edit-custom-text"
					label="Text color"
					value={form.text("customTextColor")}
					onChange={(color) => form.setConfig({ customTextColor: color || undefined })}
					error={form.errors["edit-custom-text"]}
					onBlur={() => form.leave("edit-custom-text", "Text color")}
					describedBy={isCovered ? "edit-look-covered" : undefined}
					contrastChecks={
						background && !isCovered ? [{ hex: background, label: "your button color" }] : []
					}
				/>
			</FieldGroup>
		</>
	);
}
