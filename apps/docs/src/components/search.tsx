"use client";

import { create } from "@orama/orama";
import { usePathname } from "fumadocs-core/framework";
import type { SortedResult } from "fumadocs-core/search";
import { useDocsSearch } from "fumadocs-core/search/client";
import { oramaStaticClient } from "fumadocs-core/search/client/orama-static";
import {
	SearchDialog,
	SearchDialogClose,
	SearchDialogContent,
	SearchDialogHeader,
	SearchDialogIcon,
	SearchDialogInput,
	SearchDialogList,
	SearchDialogListItem,
	SearchDialogOverlay,
	type SearchItemType,
	type SharedProps,
	useSearchList,
} from "fumadocs-ui/components/dialog/search";
import Link from "next/link";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { rankResults, searchTerms } from "../lib/search-rank";
import { shorten } from "../lib/search-short";
import { basePath } from "../lib/site";
import { PAGE_CHOSEN } from "./search-button";
import type { Typed } from "./search-unavailable";

const LIST_ID = "ld-search-list";

/** Shown before anything is typed. */
const START: SortedResult[] = [
	["Deploy your page", "/docs/self-hosting/deploy"],
	["Add blocks", "/docs/guide/blocks"],
	["Use your own domain", "/docs/self-hosting/custom-domain"],
	["Troubleshooting", "/docs/self-hosting/troubleshooting"],
].map(([content = "", url = ""]) => ({ id: `start-${url}`, type: "page", content, url }));

const FAILED = "Couldn't load search. Check your connection, then try again.";

/** The database only gives the exported index a place to load into. */
const initOrama = () => create({ schema: { _: "string" }, language: "english" });

/** The snippet with its matched words underlined. Plain text, so cut markdown can't break it. */
function Snippet({ text, page }: { text: string; page?: string }) {
	return (
		<>
			<span className="ld-search-text">
				{text.split(/<\/?mark>/).map((part, index) =>
					index % 2 ? (
						<span key={index} className="text-fd-primary underline">
							{part}
						</span>
					) : (
						part
					),
				)}
			</span>
			{page ? <span className="sr-only">. In {page}</span> : null}
		</>
	);
}

/** One list row. The rows are options, so the field keeps the focus and names the active one. */
function Row({
	item,
	onClick,
	onActive,
}: {
	item: SearchItemType;
	onClick: () => void;
	onActive: (id: string) => void;
}) {
	const id = `${LIST_ID}-${item.id}`;
	const active = useSearchList().active === item.id;
	useEffect(() => {
		if (active) onActive(id);
	}, [active, id, onActive]);
	const page = "page" in item ? String(item.page) : undefined;
	return (
		<SearchDialogListItem
			id={id}
			role="option"
			tabIndex={-1}
			item={item}
			onClick={onClick}
			renderMarkdown={(text) => <Snippet text={text} page={page} />}
		/>
	);
}

/** The message, once nothing has changed for 500ms. Every key empties it first, and so does closing. */
function useSettled(message: string, search: string): string {
	const [settled, setSettled] = useState("");
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new key restarts the wait even when the message stays the same.
	useEffect(() => {
		setSettled("");
		const timer = setTimeout(() => setSettled(message), 500);
		return () => clearTimeout(timer);
	}, [message, search]);
	return settled;
}

/** `typed` holds what the reader typed in the loading dialog while this code downloaded. */
export default function DocsSearchDialog({
	typed,
	...props
}: SharedProps & { typed?: RefObject<Typed> }) {
	/** This opening began in the loading dialog, so it goes on without an entrance. */
	const [handedOver, setHandedOver] = useState(props.open);
	if (handedOver && !props.open) setHandedOver(false);
	const still = handedOver ? { animation: "none" } : undefined;
	const field = useRef<HTMLInputElement>(null);
	// What had the focus before the dialog. Radix only returns it to a trigger of its own.
	const opener = useRef<Element | null>(null);
	const pathname = usePathname();
	/**
	 * After choosing a page, the focus belongs to the new page. On the page that is already open, it
	 * goes to the chosen heading or the start of the text. The phone menu closes in both cases.
	 */
	const leave = (url: string) => {
		const [page, heading = ""] = url.split("#");
		opener.current =
			page === pathname
				? (document.getElementById(heading)?.querySelector("a") ??
					document.getElementById("main-content"))
				: null;
		window.dispatchEvent(new Event(PAGE_CHOSEN));
	};
	const [attempt, setAttempt] = useState(0);
	const [activeRow, setActiveRow] = useState<string>();
	const index = oramaStaticClient({
		// The client keeps a failed download under its address, so a retry needs a new one.
		from: `${basePath}/api/search${attempt ? `?retry=${attempt}` : ""}`,
		initOrama,
	});
	const { search, setSearch, query } = useDocsSearch(
		{
			// Only the search gets the shorter terms. The field and the messages keep what was typed.
			client: { search: (typed) => index.search(searchTerms(typed)) },
			// The index is in memory. Without a delay, results never lag behind the field.
			delayMs: 0,
		},
		[attempt],
	);
	// Read now and not in the render: the loading field takes letters until this is on the screen.
	useLayoutEffect(() => {
		if (typed) setSearch(typed.current.text);
	}, [typed, setSearch]);
	const term = search.trim();
	const found = useMemo(
		() =>
			query.data && query.data !== "empty"
				? shorten(rankResults(query.data, searchTerms(search)))
				: null,
		[query.data, search],
	);

	let rows: SortedResult[] | null = null;
	let message = "";
	const failed = Boolean(term) && Boolean(query.error) && !query.isLoading;
	if (!term) rows = START;
	else if (failed) message = FAILED;
	else if (found?.length && !query.error) {
		rows = found;
		message = found.length === 1 ? "1 result" : `${found.length} results`;
	} else if (!found || query.isLoading) message = "Searching…";
	else message = `No results for “${term}”. Try a shorter word, or browse the docs.`;
	const announcement = useSettled(props.open ? message : "", search);

	return (
		<SearchDialog
			search={search}
			onSearchChange={setSearch}
			isLoading={query.isLoading}
			{...props}
			onSelect={(item) => {
				if ("url" in item) leave(item.url);
			}}
		>
			<SearchDialogOverlay style={still} />
			<SearchDialogContent
				className="ld-search"
				style={still}
				onOpenAutoFocus={(event) => {
					opener.current = document.activeElement;
					if (!handedOver) return;
					// Radix selects the text, and the next letter would replace it.
					event.preventDefault();
					field.current?.focus();
					// The caret, or the selection, stays where the loading field had it.
					const { start, end, direction } = typed?.current ?? {
						text: search,
						start: search.length,
						end: search.length,
					};
					field.current?.setSelectionRange(start, end, direction ?? undefined);
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					if (!opener.current) return;
					// A window that changed size may have swapped the field for the icon. A hidden button takes no focus.
					const buttons = document.querySelectorAll(".ld-search-field, .ld-search-icon");
					for (const place of [opener.current, ...buttons]) {
						if (place instanceof HTMLElement) place.focus();
						if (document.activeElement === place) break;
					}
				}}
			>
				<SearchDialogHeader className="ld-search-row">
					<SearchDialogIcon />
					<SearchDialogInput
						ref={field}
						aria-label="Search the docs"
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={Boolean(rows)}
						aria-controls={LIST_ID}
						aria-activedescendant={rows ? activeRow : undefined}
						autoComplete="off"
						enterKeyHint="search"
					/>
					{/* Fumadocs opens the active row on Enter anywhere in the window. */}
					<SearchDialogClose
						onKeyDown={(event) => event.key === "Enter" && event.stopPropagation()}
					>
						Close
					</SearchDialogClose>
				</SearchDialogHeader>
				{term ? null : <p className="ld-search-label">Start here</p>}
				<SearchDialogList
					id={LIST_ID}
					role="listbox"
					aria-label={term ? "Results" : "Start here"}
					items={rows}
					Item={(row) => <Row {...row} onActive={setActiveRow} />}
				/>
				{rows ? null : (
					<div className="ld-search-message">
						{failed ? (
							<>
								<p>{FAILED}</p>
								<button
									type="button"
									onClick={() => {
										setAttempt((count) => count + 1);
										field.current?.focus();
									}}
								>
									Try again
								</button>
							</>
						) : message === "Searching…" ? (
							<p>{message}</p>
						) : (
							<p>
								No results for “{term}”. Try a shorter word, or{" "}
								<Link
									href="/docs"
									onClick={() => {
										leave("/docs");
										props.onOpenChange(false);
									}}
								>
									browse the docs
								</Link>
								.
							</p>
						)}
					</div>
				)}
				<p role="status" className="sr-only">
					{announcement}
				</p>
			</SearchDialogContent>
		</SearchDialog>
	);
}
