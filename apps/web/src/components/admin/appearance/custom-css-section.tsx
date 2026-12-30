"use client";

import type { EditorView } from "@codemirror/view";
import { CircleAlert, Code2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CSS_MAX } from "@/app/admin/design/theme-form";
import { CollapsibleSection } from "@/components/admin/builder/collapsible-section";
import { SectionCard } from "@/components/admin/section-header";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { previewCustomCss } from "@/lib/custom-css";
import { cn } from "@/lib/utils";

/* ---------- lightweight CodeMirror wrapper (lazy-loaded) ---------- */

// If the lazy CodeMirror chunk hasn't arrived by then, fall back to a plain textarea
const EDITOR_LOAD_TIMEOUT_MS = 8000;

// Each change re-renders the page and its preview; a burst of keystrokes that
// outruns those renders makes React stop with "Maximum update depth exceeded".
const CHANGE_THROTTLE_MS = 100;

export const CUSTOM_CSS_ERROR_ID = "custom-css-error";
const HELP_ID = "custom-css-help";
/** Only whether the CSS can be confined counts here, and the origins don't change that. */
const NO_ORIGINS: ReadonlySet<string> = new Set();

const describedBy = (hasError: boolean) =>
	[HELP_ID, hasError && CUSTOM_CSS_ERROR_ID].filter(Boolean).join(" ");

/**
 * One Dark's comment gray, red and purple are under 4.5:1 on --code-surface or
 * its active line. Same hues, lightened; every other One Dark color passes.
 */
export const READABLE_SYNTAX: Record<string, string> = {
	"#7d8799": "#929cae",
	"#e06c75": "#e87b83",
	"#c678dd": "#cf88e4",
};

/** Text and accents over --code-surface, which is dark in both admin modes. */
const codeTint = (percent: number) =>
	`color-mix(in srgb, var(--code-foreground) ${percent}%, transparent)`;

function CssEditor({
	value,
	onChange,
	onBlur,
	hasError,
}: {
	value: string;
	onChange: (value: string) => void;
	onBlur?: () => void;
	hasError: boolean;
}) {
	const errorRef = useRef(hasError);
	errorRef.current = hasError;
	const editorRef = useRef<HTMLDivElement>(null);
	const viewRef = useRef<EditorView | null>(null);
	const valueRef = useRef(value);
	valueRef.current = value;
	const [loaded, setLoaded] = useState(false);
	const [fallback, setFallback] = useState(false);
	// Ref mirror of `fallback` so the async loader can bail without a stale closure
	const fallbackRef = useRef(false);

	// Keep a ref to the latest onChange so the editor extension stays stable
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;
	const onBlurRef = useRef(onBlur);
	onBlurRef.current = onBlur;

	const changeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	// Text last handed to the parent. `sent` is set in the same batch as the
	// parent's own state, so every render sees the pair that belongs together: a
	// slow render of an older edit still matches, and only an outside change
	// (discard, refetch) differs. The ref is the up-to-the-moment copy.
	const [sent, setSent] = useState(value);
	const sentRef = useRef(value);
	const flushChange = useCallback(() => {
		if (changeTimer.current === undefined) return;
		clearTimeout(changeTimer.current);
		changeTimer.current = undefined;
		const doc = viewRef.current?.state.doc.toString();
		if (doc === undefined || doc === sentRef.current) return;
		sentRef.current = doc;
		setSent(doc);
		onChangeRef.current(doc);
	}, []);

	useEffect(() => {
		if (!editorRef.current) return;
		let destroyed = false;

		const fallbackTimer = setTimeout(() => {
			fallbackRef.current = true;
			setFallback(true);
		}, EDITOR_LOAD_TIMEOUT_MS);

		(async () => {
			const {
				EditorView,
				keymap,
				lineNumbers,
				highlightActiveLine,
				highlightActiveLineGutter,
				drawSelection,
			} = await import("@codemirror/view");
			const { EditorState } = await import("@codemirror/state");
			const { css } = await import("@codemirror/lang-css");
			const { oneDarkTheme, oneDarkHighlightStyle } = await import("@codemirror/theme-one-dark");
			const { defaultKeymap, history, historyKeymap } = await import("@codemirror/commands");
			const { syntaxHighlighting, HighlightStyle, bracketMatching } = await import(
				"@codemirror/language"
			);
			const { closeBrackets, closeBracketsKeymap } = await import("@codemirror/autocomplete");

			if (destroyed || fallbackRef.current || !editorRef.current) return;

			const updateListener = EditorView.updateListener.of((update) => {
				if (update.docChanged && changeTimer.current === undefined) {
					changeTimer.current = setTimeout(flushChange, CHANGE_THROTTLE_MS);
				}
			});

			const editorTheme = EditorView.theme(
				// One Dark colors the syntax; these keep the surface readable without it.
				{
					"&": {
						fontSize: "14px",
						maxHeight: "280px",
						color: "var(--code-foreground)",
						backgroundColor: "var(--code-surface)",
					},
					// The box around it draws the focus outline; its overflow would clip this one.
					"&.cm-focused": { outline: "none" },
					".cm-content": {
						fontFamily: "var(--font-mono)",
						padding: "8px 0",
						minHeight: "200px", // same as the loading box, so nothing jumps
					},
					".cm-gutters": {
						borderRight: `1px solid ${codeTint(20)}`,
						backgroundColor: "transparent",
						color: codeTint(80),
						minHeight: "200px !important", // over the inline height CodeMirror sets
					},
					".cm-lineNumbers .cm-gutterElement": {
						fontSize: "12px", // micro floor: nothing renders below 12px
						padding: "0 8px 0 4px",
					},
					".cm-activeLine": {
						backgroundColor: codeTint(5),
					},
					".cm-activeLineGutter": {
						backgroundColor: "transparent",
						color: "var(--code-foreground)",
					},
					".cm-selectionBackground": {
						backgroundColor: `${codeTint(15)} !important`,
					},
					".cm-cursor": {
						borderLeftColor: "var(--code-foreground)",
					},
					// One Dark's lighter box drops the bracket itself under 4.5:1.
					"&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket": {
						backgroundColor: codeTint(10),
						outline: `1px solid ${codeTint(60)}`,
					},
					".cm-scroller": {
						overflow: "auto",
					},
				},
				{ dark: true },
			);

			const state = EditorState.create({
				doc: valueRef.current,
				extensions: [
					EditorView.contentAttributes.of(() => ({
						"aria-label": "Custom CSS",
						"aria-invalid": String(errorRef.current),
						"aria-describedby": describedBy(errorRef.current),
					})),
					lineNumbers(),
					highlightActiveLine(),
					highlightActiveLineGutter(),
					drawSelection(),
					bracketMatching(),
					closeBrackets(),
					history(),
					css(),
					// Before One Dark: the earlier theme wins where both set a color.
					editorTheme,
					oneDarkTheme,
					syntaxHighlighting(
						HighlightStyle.define(
							oneDarkHighlightStyle.specs.map((spec) => ({
								...spec,
								...(READABLE_SYNTAX[spec.color] && { color: READABLE_SYNTAX[spec.color] }),
							})),
						),
					),
					// No indentWithTab: Tab has to leave the box (WCAG 2.1.2).
					keymap.of([...defaultKeymap, ...historyKeymap, ...closeBracketsKeymap] as Parameters<
						typeof keymap.of
					>[0]),
					updateListener,
					// Leaving the editor (to Save, say) hands over the last keystrokes first.
					EditorView.domEventHandlers({
						// Before the save bar hears the shortcut on the document, and drawn at once:
						// a first edit has to bring up the bar that listens.
						keydown: (event) => {
							if (event.key.toLowerCase() === "s" && (event.metaKey || event.ctrlKey)) {
								flushSync(flushChange);
							}
						},
						blur: () => {
							flushChange();
							onBlurRef.current?.();
						},
					}),
					EditorView.lineWrapping,
				],
			});

			const view = new EditorView({
				state,
				parent: editorRef.current!,
			});
			viewRef.current = view;
			clearTimeout(fallbackTimer);
			setLoaded(true);
		})().catch(() => {
			// Chunk failed to load — the textarea fallback takes over
			if (!destroyed) {
				fallbackRef.current = true;
				setFallback(true);
			}
		});

		return () => {
			destroyed = true;
			clearTimeout(fallbackTimer);
			clearTimeout(changeTimer.current);
			changeTimer.current = undefined;
			viewRef.current?.destroy();
			viewRef.current = null;
		};
		// Initialize once; refs preserve updates received while chunks load.
	}, [flushChange]);

	useEffect(() => {
		if (loaded && viewRef.current) {
			errorRef.current = hasError;
			viewRef.current.dispatch({});
		}
	}, [hasError, loaded]);

	// Sync external value changes into the editor (e.g. discard/reset)
	useEffect(() => {
		if (value === sent) return; // our own edit coming back, however late
		sentRef.current = value;
		setSent(value);
		const view = viewRef.current;
		if (!view) return;
		const current = view.state.doc.toString();
		if (current !== value) {
			view.dispatch({
				changes: { from: 0, to: current.length, insert: value },
			});
		}
	}, [value, sent]);

	if (fallback && !loaded) {
		return (
			<div className="space-y-2">
				<Textarea
					value={value}
					onChange={(e) => onChange(e.target.value)}
					onBlur={onBlur}
					rows={12}
					spellCheck={false}
					aria-label="Custom CSS"
					aria-invalid={hasError || undefined}
					aria-describedby={describedBy(hasError)}
					className="font-mono"
				/>
				<p className="text-helper text-muted-foreground">
					The code editor didn't load, so this is a plain text box. Your CSS still saves.
				</p>
			</div>
		);
	}

	return (
		// The collapsible clips its content 4px outside the box: room for the focus outline.
		<div>
			<div
				ref={editorRef}
				data-slot="css-editor"
				className={cn(
					"overflow-hidden rounded-md border bg-code-surface",
					"outline-offset-2 outline-ring focus-within:outline-2",
					hasError ? "border-destructive" : "border-input-border",
					!loaded && "hidden",
				)}
			/>
			{!loaded && (
				<div className="flex h-[202px] items-center justify-center gap-2 rounded-md border border-input-border bg-code-surface text-helper text-code-foreground">
					<Spinner />
					Loading editor…
				</div>
			)}
		</div>
	);
}

/* ---------- CSS reference panel ---------- */

const CLASSES = [
	[".ld-page", "The whole page"],
	[".ld-profile", "Your photo, name and bio"],
	[".ld-avatar", "Your photo"],
	[".ld-bio", "Your bio"],
	[".ld-blocks", "The list of blocks"],
	[".ld-link-block", "Link blocks"],
	[".ld-header-block", "Heading blocks"],
	[".ld-social-block", "Social icons"],
	[".ld-embed-block", "Embeds"],
	[".ld-contact-block", "Contact form"],
	[".ld-footer", "Footer"],
] as const;

const VARIABLES = [
	["--ld-primary", "Primary color"],
	["--ld-accent", "Accent color"],
	["--ld-background", "Page background"],
	["--ld-foreground", "Text color"],
	["--ld-card", "Card background"],
	["--ld-border", "Border color"],
	["--ld-muted", "Muted background"],
	["--ld-muted-foreground", "Muted text"],
] as const;

function Names({ title, rows }: { title: string; rows: ReadonlyArray<readonly [string, string]> }) {
	return (
		<div className="@container/names space-y-2">
			<h3 className="text-ui font-medium">{title}</h3>
			<dl className="grid gap-x-4 gap-y-2 text-helper @min-[28rem]/names:grid-cols-[auto_minmax(0,1fr)] @min-[28rem]/names:gap-y-1">
				{rows.map(([name, meaning]) => (
					<div key={name} className="min-w-0 @min-[28rem]/names:contents">
						<dt className="font-mono wrap-anywhere text-foreground">{name}</dt>
						<dd className="text-muted-foreground">{meaning}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

/* ---------- main export ---------- */

/**
 * Styles for the public page. Pass `open` and `onOpenChange` so the form's
 * `reveal` can open it on a failed save; without them it opens when it has text.
 */
export function CustomCssSection({
	customCss,
	onCustomCssChange,
	onBlur,
	error,
	open,
	onOpenChange,
}: {
	customCss: string;
	onCustomCssChange: (value: string) => void;
	onBlur?: () => void;
	error?: string;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	// Over the limit the preview cuts the text, so what it says about braces is not true of the whole.
	const isLeftOut =
		customCss.trim() !== "" &&
		customCss.length <= CSS_MAX &&
		previewCustomCss(customCss, NO_ORIGINS) === "";
	return (
		<SectionCard icon={Code2} title="Custom CSS">
			<p id={HELP_ID} className="mb-3 text-helper text-muted-foreground">
				For people who write CSS. It's applied after your theme, and a mistake can hide parts of
				your page. To undo a mistake, take out what you added and save. To remove all of it, clear
				the box and save.
			</p>
			<CollapsibleSection
				label="Edit custom CSS"
				lazyMount
				flush
				defaultOpen={customCss.length > 0}
				open={open}
				onOpenChange={onOpenChange}
			>
				<div data-field="customCss" className="space-y-2">
					<CssEditor
						value={customCss}
						onChange={onCustomCssChange}
						onBlur={onBlur}
						hasError={!!error}
					/>
					{error && (
						<p id={CUSTOM_CSS_ERROR_ID} className="flex gap-2 text-helper text-destructive">
							<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
							<span className="min-w-0">{error}</span>
						</p>
					)}
					{/* Always there, so its words are read out when they come. */}
					<div role="status" className={isLeftOut ? undefined : "sr-only"}>
						{isLeftOut && (
							<p className="flex gap-2 text-helper text-muted-foreground">
								<TriangleAlert
									className="mt-0.5 size-3.5 shrink-0 text-warning"
									aria-hidden="true"
								/>
								<span className="min-w-0">
									A brace, a quote or a comment isn't closed, or there is a {"}"} too many. The
									preview leaves out all your CSS, but your page will use it once you save.
								</span>
							</p>
						)}
					</div>
					<p className="text-helper text-muted-foreground">
						Saving takes out @import and data: addresses. Fonts from other sites don't load. Images
						from other sites load on your page, but not in the preview.
					</p>
				</div>
				<CollapsibleSection label="Class names and variables" flush>
					<Names title="Classes" rows={CLASSES} />
					<Names title="Theme colors" rows={VARIABLES} />
					<p className="text-helper text-muted-foreground">
						Use one like this: var(--ld-primary). Setting one yourself changes nothing. To change a
						color the theme sets, end your rule with !important.
					</p>
				</CollapsibleSection>
			</CollapsibleSection>
		</SectionCard>
	);
}
