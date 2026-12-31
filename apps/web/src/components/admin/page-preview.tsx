"use client";

import { env } from "@linkden/env/web";
import { missingPart } from "@linkden/validators/block-readiness";
import { EMBED_PROVIDER_MAP } from "@linkden/validators/embed";
import { withoutLogin } from "@linkden/validators/primitives";
import { isBlockFeatureEnabled } from "@linkden/validators/publication";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useContext, useEffect, useId } from "react";
import {
	isInSchedule,
	schedulePreviewText,
	useScheduleNow,
} from "@/components/admin/builder/block-schedule";
import { blockTypeLabel } from "@/components/admin/builder/builder-constants";
import { LoadError } from "@/components/admin/load-error";
import {
	PagePreviewViewport,
	PreviewFrameContext,
	PreviewModeControl,
	usePreviewMode,
} from "@/components/admin/page-preview-viewport";
import type { ColorMode } from "@/components/public/color-mode-script";
import type { PageData } from "@/components/public/page-data";
import { PublicPagePreview } from "@/components/public/public-page-preview";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { useAnyUnsaved } from "@/hooks/use-unsaved-changes";
import type { SaveEffect } from "@/lib/save-result";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";

/** A block of the page, with what decides whether it shows. */
export type PreviewBlock = PageData["blocks"][number] & {
	isEnabled?: boolean;
	status?: string;
	scheduledStart?: string | Date | null;
	scheduledEnd?: string | Date | null;
};

export interface PreviewOverrides {
	/** Unsaved profile edits layered over the live profile. */
	profile?: Partial<PageData["profile"]>;
	/** Unsaved setting edits, already in `public.getPage` shape (camelCase, typed). */
	settings?: Partial<PageData["settings"]>;
	/**
	 * Blocks with unsaved edits, laid over the saved list by id. Hidden ones may be in
	 * it: the preview decides what shows.
	 */
	blocks?: PreviewBlock[];
	/** Unsaved social-link edits (Page → Social links) replacing the live icon row. */
	socialNetworks?: PageData["socialNetworks"];
}

export interface PagePreviewProps {
	overrides?: PreviewOverrides;
	mode?: ColorMode;
	onModeChange?: (mode: ColorMode) => void;
	/** The row with the title and the light and dark control, outside the column and the sheets. */
	showHeader?: boolean;
	/** `null` drops the "Preview" title and keeps the control. */
	headerLabel?: ReactNode;
	/** CSS cap for the scrolling box, which has none otherwise. Not used in the column and the sheets. */
	maxHeight?: string;
	/** The block that is open in the editor. */
	focusBlockId?: string;
	className?: string;
}

const FALLBACK_PROFILE: PageData["profile"] = {
	name: "Your Name",
	image: null,
	bio: null,
	isVerified: false,
};

const sample = (position: number, type: string, title: string, config: object): PreviewBlock => ({
	id: `sample-${position}`,
	type,
	title,
	url: type === "link" ? "https://example.com" : null,
	icon: null,
	embedType: null,
	embedUrl: null,
	socialIcons: null,
	config: JSON.stringify(config),
	position,
});

// Only backs a page with zero blocks so theming is still previewable.
const SAMPLE_BLOCKS: PreviewBlock[] = [
	sample(0, "header", "My links", { headingLevel: "h2", textAlign: "center", showDivider: true }),
	sample(1, "link", "My website", { emoji: "🌐", emojiPosition: "left", isHighlighted: true }),
	sample(2, "link", "Get in touch", { emoji: "✉️", emojiPosition: "left", isOutlined: true }),
];

function readConfig(config: string | null): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(config || "{}");
		return parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

/**
 * An in-progress Advanced edit can be any JSON (`null`, `[]`, `1`), but every
 * block renderer reads properties off its config: hand the preview an object
 * or nothing. An embed address goes in as visitors get it, without a sign-in
 * name: with one, no service has a player for it.
 */
const previewSafe = (block: PreviewBlock): PreviewBlock => ({
	...block,
	config: readConfig(block.config) ? block.config : null,
	embedUrl: block.embedUrl && withoutLogin(block.embedUrl),
});

const plural = (count: number, one: string, many: string) =>
	count === 1 ? `1 ${one}` : `${count} ${many}`;

/** The types that draw nothing at all without what they need. */
const EMPTY: Record<string, string> = {
	image: "This block shows nothing until it has an image.",
	text: "This block shows nothing until it has some text.",
	embed: "This block shows nothing until it has a link its service accepts.",
	location: "This block shows nothing until it has an address or a title.",
};

/** The one line above the preview. */
export function previewCaption({
	isSample,
	open,
	isUnsaved,
	drafts,
	outsideSchedule,
	unfinished,
	empty,
	mode,
	now,
}: Pick<SaveEffect, "mode"> & {
	isSample: boolean;
	/** The block that is open in the editor. */
	open: (PreviewBlock & { featureOff: boolean }) | null;
	isUnsaved: boolean;
	/** Drafts in the picture. */
	drafts: number;
	/** Blocks left out because of their start or end. */
	outsideSchedule: number;
	/** Blocks in the picture that visitors don't get before they are finished. */
	unfinished: number;
	/** Why the picture has no block: every one is turned off, or something else. */
	empty: "all-hidden" | "other" | null;
	now?: Date;
}): string {
	const lines = isSample ? ["Example links. They go when you add your own."] : [];
	if (open?.featureOff) {
		lines.push(
			open.type === "vcard"
				? "Contact cards are off, so this block isn't in the preview."
				: "Messages are off, so this block isn't in the preview.",
		);
	} else if (open?.isEnabled === false) {
		lines.push("Preview only. This block is hidden.");
	} else if (open) {
		const line =
			schedulePreviewText(open, now) ?? (missingPart(open) === null ? undefined : EMPTY[open.type]);
		if (line) lines.push(line);
	}
	const draftText = `${plural(drafts, "draft", "drafts")} visitors can't see.`;
	if (isUnsaved && drafts > 0) lines.push(`Includes unsaved changes and ${draftText}`);
	else if (isUnsaved) lines.push("Includes changes you haven't saved.");
	else if (drafts > 0) lines.push(`Includes ${draftText}`);
	if (!open && outsideSchedule > 0) {
		lines.push(
			outsideSchedule === 1
				? "1 block is outside its schedule."
				: `${outsideSchedule} blocks are outside their schedule.`,
		);
	}
	if (unfinished > 0) {
		lines.push(
			unfinished === 1
				? "Visitors won't see 1 block until it's finished."
				: `Visitors won't see ${unfinished} blocks until they're finished.`,
		);
	}
	if (!isSample && empty === "all-hidden") lines.push("All your blocks are hidden.");
	else if (!isSample && empty === "other")
		lines.push("No blocks to show. The blocks list says why.");
	if (lines.length === 0) {
		if (mode === "direct") return "What visitors see";
		lines.push("Your saved page.");
	}
	if (mode === "static") lines.push("Visitors see changes after you publish.");
	return lines.join(" ");
}

const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function hostOf(url: string | null): string {
	try {
		return new URL(url ?? "").hostname;
	} catch {
		return "";
	}
}

/** What the picture shows of a block. Never the title of a Text or Divider: only the owner sees it. */
function blockWords(block: PreviewBlock): string {
	// Nothing is drawn, as the caption says when the block is open.
	if (Object.hasOwn(EMPTY, block.type) && missingPart(block) !== null) return "";
	const config = readConfig(block.config) ?? {};
	const title = words(block.title);
	const parts = (() => {
		switch (block.type) {
			case "link": {
				const host = hostOf(block.url);
				return [title || (host ? `Visit ${host}` : "Untitled link"), words(config.description)];
			}
			case "header":
				return [title];
			case "text":
				return [words(config.body)];
			case "image":
				if (!words(config.src)) return [];
				return [words(config.alt) || title || "Picture with no description", words(config.caption)];
			case "embed":
				if (title && config.showTitle !== false) return [title];
				return [EMBED_PROVIDER_MAP[block.embedType ?? ""]?.label ?? hostOf(block.embedUrl)];
			case "connect":
				if (config.displayMode === "inline") return [title || "Contact me"];
				return [words(config.buttonText) || "Contact me"];
			case "vcard":
				return [words(config.buttonText) || title || "Save contact"];
			case "location":
				return [words(config.address) || title];
			default:
				return [];
		}
	})();
	return parts.filter(Boolean).join(". ");
}

/** The picture in words, for screen readers. From the same data as the picture. */
function TextVersion({
	data,
	drafts,
	focusBlockId,
}: {
	data: PageData;
	drafts: ReadonlySet<string>;
	focusBlockId?: string;
}) {
	const { name, bio } = data.profile;
	const networks = data.socialNetworks ?? [];
	return (
		<div className="sr-only">
			<p>In this preview, from top to bottom:</p>
			<ol>
				<li>
					Profile: {name}
					{bio?.trim() ? `. ${bio.trim()}` : ""}
				</li>
				{networks.length > 0 && (
					<li>Social links: {networks.map((network) => network.name).join(", ")}</li>
				)}
				{data.blocks.map((block) => {
					const text = blockWords(block);
					return (
						<li key={block.id}>
							{blockTypeLabel(block.type)}
							{/* Before the words: those end as the owner wrote them. */}
							{drafts.has(block.id) && ", draft"}
							{block.id === focusBlockId && ", open in the editor"}
							{text && `: ${text}`}
						</li>
					);
				})}
			</ol>
		</div>
	);
}

/** Saved blocks with the unsaved edits laid over them; an edited block that isn't saved yet comes last. */
function withEdits(saved: PreviewBlock[], edits: PreviewBlock[] = []): PreviewBlock[] {
	const edited = new Map(edits.map((block) => [block.id, block]));
	const known = new Set(saved.map((block) => block.id));
	return [
		...saved.map((block) => {
			const edit = edited.get(block.id);
			return edit ? { ...block, ...edit } : block;
		}),
		...edits.filter((block) => !known.has(block.id)),
	];
}

/**
 * The public page as visitors would see it, with drafts and unsaved edits, as a
 * picture and in words. Everything but the blocks comes from `public.getPage`,
 * the answer the live page draws from.
 */
export function PagePreview({
	overrides,
	mode: controlledMode,
	onModeChange,
	showHeader = true,
	headerLabel = "Preview",
	maxHeight,
	focusBlockId,
	className,
}: PagePreviewProps) {
	const frame = useContext(PreviewFrameContext);
	const captionId = useId();
	const qc = useQueryClient();
	const pageQuery = useQuery(trpc.public.getPage.queryOptions());
	const blocksQuery = useQuery(trpc.blocks.list.queryOptions());
	const settingsQuery = useQuery(trpc.settings.getAll.queryOptions());
	const { mode: publishing } = useSaveEffect();
	const isUnsaved = useAnyUnsaved();

	// Admin pages invalidate `settings.*` / `social.*` after saving but never
	// `public.getPage` — mirror those invalidations here instead of touching
	// every save site.
	useEffect(() => {
		return qc.getQueryCache().subscribe((event) => {
			if (event.type !== "updated" || event.action.type !== "invalidate") return;
			const path = event.query.queryKey[0];
			if (!Array.isArray(path) || !["settings", "social", "vcard"].includes(path[0])) return;
			qc.invalidateQueries({ queryKey: trpc.public.getPage.queryKey() });
		});
	}, [qc]);

	const [ownMode, setOwnMode] = usePreviewMode({ mode: controlledMode, onModeChange, overrides });
	const previewMode = frame?.mode ?? ownMode;

	const page = pageQuery.data;
	const saved = settingsQuery.data;
	const settings = page && { ...page.settings, ...overrides?.settings };
	const isLoading = !page || !saved || !settings || !blocksQuery.data;

	const isFeatureOff = (block: { type: string }) =>
		!isBlockFeatureEnabled(block.type, {
			contact_form_enabled: String(!!settings?.contactFormEnabled),
			vcard_enabled: String(!!settings?.vcardEnabled),
		});
	const all = withEdits(blocksQuery.data ?? [], overrides?.blocks).map(previewSafe);
	// The picture follows the clock: drawn again when a block starts or ends.
	const now = useScheduleNow(all);
	const isSample = all.length === 0;
	const isOpen = (block: PreviewBlock) => block.id === focusBlockId;
	// On, and with its feature on: only the schedule can still keep it out.
	const candidates = all.filter(
		(block) => !isFeatureOff(block) && (block.isEnabled !== false || isOpen(block)),
	);
	const shown = candidates.filter((block) => isInSchedule(block, now) || isOpen(block));
	const drafts = new Set(shown.filter((b) => b.status === "draft").map((b) => b.id));
	const open = all.find(isOpen);
	// The page leaves these out. A draft or a hidden block has its own words.
	const unfinished = shown.filter(
		(block) =>
			block.status !== "draft" &&
			block.isEnabled !== false &&
			["address", "contact"].includes(missingPart(block) ?? ""),
	).length;

	const caption = previewCaption({
		isSample,
		open: open ? { ...open, featureOff: isFeatureOff(open) } : null,
		isUnsaved,
		drafts: drafts.size,
		outsideSchedule: candidates.length - shown.length,
		unfinished,
		empty:
			shown.length > 0
				? null
				: all.every((block) => block.isEnabled === false)
					? "all-hidden"
					: "other",
		mode: publishing,
		now,
	});

	const data: PageData | null = isLoading
		? null
		: {
				...page,
				profile: {
					...(page.profile ?? FALLBACK_PROFILE),
					// Only the photo saved on Profile counts, as on the page.
					image: saved.avatar_url || null,
					...overrides?.profile,
				},
				socialNetworks: overrides?.socialNetworks ?? page.socialNetworks,
				settings: {
					...settings,
					// From `now`: a clock read while the footer draws can be kept by the React Compiler.
					brandingText: settings.brandingText.replaceAll("{{year}}", String(now.getFullYear())),
				},
				blocks: isSample ? SAMPLE_BLOCKS : shown,
			};
	if (data) data.profile.image ||= null;

	const queries = [pageQuery, blocksQuery, settingsQuery];
	if (queries.some((query) => query.isLoadingError)) {
		return (
			<div className={className}>
				<LoadError
					title="Couldn't load the preview"
					isRetrying={queries.some((query) => query.isFetching)}
					onRetry={() => {
						for (const query of queries) if (query.isLoadingError) void query.refetch();
					}}
				/>
			</div>
		);
	}

	return (
		<div
			className={cn(
				frame && "flex h-full min-h-0 flex-col",
				// As wide as the frame, so the caption and the note line up with it.
				frame?.place === "sheet" && "mx-auto w-full max-w-[390px]",
				className,
			)}
		>
			{showHeader && !frame && (
				<div className="mb-1 flex min-h-11 items-center justify-between gap-2">
					<span className="min-w-0 font-display text-heading">{headerLabel}</span>
					<PreviewModeControl mode={previewMode} onModeChange={setOwnMode} />
				</div>
			)}
			{/* One line is kept free, so the frame doesn't move when the words arrive. */}
			<p id={captionId} className="mb-3 min-h-5 shrink-0 text-helper text-muted-foreground">
				{!isLoading && caption}
			</p>
			<PagePreviewViewport
				isLoading={isLoading}
				fill={!!frame}
				maxHeight={maxHeight}
				describedBy={captionId}
				focusBlockId={focusBlockId}
				textVersion={
					data && <TextVersion data={data} drafts={drafts} focusBlockId={focusBlockId} />
				}
			>
				{data && <PublicPagePreview data={data} mode={previewMode} />}
			</PagePreviewViewport>
			{frame && (
				<p className="mt-2 shrink-0 text-helper text-muted-foreground">
					Your page as it looks on a phone. Links, forms and embeds work there, not here.
					{/* The sheet covers the header, which has this link too. */}
					{frame.place === "sheet" && (
						<>
							{" "}
							<a
								href={env.NEXT_PUBLIC_SITE_URL}
								target="_blank"
								rel="noopener"
								className="rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75"
							>
								View page<span className="sr-only"> (opens in new tab)</span>
							</a>
						</>
					)}
				</p>
			)}
		</div>
	);
}
