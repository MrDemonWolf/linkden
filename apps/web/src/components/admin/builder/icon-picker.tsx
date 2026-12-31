"use client";

import { type SocialBrand, socialBrands } from "@linkden/ui/social-brands";
import { Check, ChevronDown, Search } from "lucide-react";
import { DynamicIcon, dynamicIconImports, type IconName } from "lucide-react/dynamic";
import { type KeyboardEvent, type ReactNode, type Ref, useId, useRef, useState } from "react";
import { EditorBlockIcon } from "@/components/public/editor-block-icon";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/field-control";
import type { FieldControlProps } from "@/components/ui/form-field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { LG_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

/** Every lucide icon name, in kebab case. Each drawing loads when it is shown. */
const LUCIDE_NAMES = Object.keys(dynamicIconImports) as IconName[];

/** What the picker offers before a search. */
const COMMON: IconName[] = [
	"link",
	"globe",
	"house",
	"mail",
	"phone",
	"message-circle",
	"calendar",
	"map-pin",
	"user",
	"users",
	"briefcase",
	"file-text",
	"download",
	"book-open",
	"newspaper",
	"pen-line",
	"image",
	"camera",
	"video",
	"play",
	"music",
	"headphones",
	"mic",
	"podcast",
	"radio",
	"gamepad-2",
	"shopping-cart",
	"shopping-bag",
	"gift",
	"ticket",
	"heart",
	"star",
	"sparkles",
	"coffee",
	"utensils",
	"plane",
	"graduation-cap",
	"code",
	"rss",
	"hand-heart",
];

/** The most icons drawn at once. */
const MAX_RESULTS = 60;

const TITLE = "Choose an icon";

type Tab = "icons" | "brands";

interface Choice {
	/** What is stored: `lucide:<name>` or `brand:<slug>`. */
	value: string;
	name: string;
	draw: () => ReactNode;
}

const humanize = (name: string) => name.replace(/-/g, " ");

const iconChoice = (name: IconName): Choice => ({
	value: `lucide:${name}`,
	name: humanize(name),
	draw: () => <DynamicIcon name={name} className="size-5" aria-hidden="true" />,
});
const brandChoice = (brand: SocialBrand): Choice => ({
	value: `brand:${brand.slug}`,
	name: brand.name,
	draw: () => (
		<svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
			<path d={brand.svgPath} />
		</svg>
	),
});

const ALL: Record<Tab, Choice[]> = {
	icons: LUCIDE_NAMES.map(iconChoice),
	brands: socialBrands.map(brandChoice),
};

const noun = (tab: Tab, count: number) => {
	const one = tab === "icons" ? "icon" : "brand";
	return count === 1 ? one : `${one}s`;
};

/** Older blocks hold a bare lucide name. */
const canonical = (value: string) => (!value || value.includes(":") ? value : `lucide:${value}`);

/** The words on the button for the stored value. */
function describeIcon(value: string): string | null {
	const stored = canonical(value);
	if (!stored) return null;
	if (stored.startsWith("brand:")) {
		const slug = stored.slice("brand:".length);
		return socialBrands.find((brand) => brand.slug === slug)?.name ?? slug;
	}
	return humanize(stored.slice("lucide:".length));
}

function search(tab: Tab, query: string): Choice[] {
	// "arrow right" finds "arrow-right", and "arrow-right" too.
	const text = humanize(query.trim().toLowerCase());
	return ALL[tab].filter(
		(choice) =>
			choice.name.toLowerCase().includes(text) ||
			humanize(choice.value.toLowerCase()).includes(text),
	);
}

/** At most 60. Before a search of the icons: the common ones, after the chosen one if it is another. */
function visiblePart(tab: Tab, choices: Choice[], chosen: string, isSearching: boolean): Choice[] {
	if (isSearching || tab === "brands") return choices.slice(0, MAX_RESULTS);
	const common = COMMON.map(iconChoice);
	const own = choices.find((choice) => choice.value === chosen);
	return own && !common.some((choice) => choice.value === chosen) ? [own, ...common] : common;
}

/**
 * The icons are drawn in a grid but are one list with one Tab stop. Arrow keys, Home
 * and End only move focus. Up and Down use the number of columns on screen.
 */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
	const cells = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'));
	const current = cells.indexOf(document.activeElement as HTMLElement);
	if (current < 0) return;
	const columns = Math.max(
		1,
		cells.filter((cell) => cell.offsetTop === cells[0]?.offsetTop).length,
	);
	const target: Record<string, number> = {
		ArrowRight: current + 1,
		ArrowLeft: current - 1,
		ArrowDown: current + columns,
		ArrowUp: current - columns,
		Home: 0,
		End: cells.length - 1,
	};
	const next = target[event.key];
	if (next === undefined) return;
	event.preventDefault();
	cells[Math.min(cells.length - 1, Math.max(0, next))]?.focus();
}

interface IconPickerProps
	extends Pick<FieldControlProps, "id">,
		Partial<Omit<FieldControlProps, "id">> {
	value: string;
	onChange: (value: string) => void;
}

/**
 * Picks a block's icon. Goes inside a `FormField`: the button is named by the
 * field's label and the chosen icon together. A popover from 1024px, a bottom
 * sheet below.
 */
export function IconPicker({ id, value, onChange, ...control }: IconPickerProps) {
	const [open, setOpen] = useState(false);
	const isLg = useMediaQuery(LG_QUERY, true);
	const isTouch = useMediaQuery("(pointer: coarse)");
	const trigger = useRef<HTMLButtonElement>(null);
	const searchField = useRef<HTMLInputElement>(null);
	const body = useRef<HTMLDivElement>(null);
	useBackToClose(open && !isLg, () => setOpen(false));

	const label = describeIcon(value);
	const choices = (
		<IconChoices
			ref={body}
			searchField={searchField}
			value={canonical(value)}
			onPick={(next) => {
				onChange(next);
				setOpen(false);
			}}
			onDone={() => setOpen(false)}
		/>
	);
	// On touch the panel itself, so the on-screen keyboard stays away.
	const initialFocus = () =>
		isTouch ? body.current?.closest<HTMLElement>('[role="dialog"]') : searchField.current;

	return (
		<>
			<Popover open={open && isLg} onOpenChange={setOpen}>
				<PopoverTrigger
					ref={trigger}
					id={id}
					type="button"
					{...control}
					aria-labelledby={`${id}-label ${id}-value`}
					aria-haspopup="dialog"
					aria-expanded={open}
					className={cn(
						fieldControl,
						"flex h-auto min-h-(--control-height) cursor-pointer items-center gap-[8px] py-1 text-start md:max-w-96",
					)}
				>
					<span className="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
						{value ? (
							<EditorBlockIcon icon={value} />
						) : (
							<span className="size-4 rounded-sm border border-dashed border-muted-foreground" />
						)}
					</span>
					<span
						id={`${id}-value`}
						className={cn(
							"min-w-0 flex-1 wrap-anywhere",
							label ? "first-letter:uppercase" : "text-muted-foreground",
						)}
					>
						{label ?? TITLE}
					</span>
					<ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				</PopoverTrigger>
				{isLg && (
					<PopoverContent
						align="start"
						collisionPadding={8}
						initialFocus={initialFocus}
						finalFocus={trigger}
						className="w-88 overflow-hidden *:shrink"
					>
						<PopoverTitle className="shrink-0">{TITLE}</PopoverTitle>
						{choices}
					</PopoverContent>
				)}
			</Popover>
			{!isLg && (
				<BottomSheet
					open={open}
					onOpenChange={setOpen}
					title={TITLE}
					scrollBody={false}
					initialFocus={initialFocus}
					finalFocus={trigger}
					// One height while the list changes, and no taller than the common icons need on a phone.
					className="h-[min(85dvh,40rem)]"
				>
					{/* The icons scroll. This scrolls too only when large text leaves them less than two rows. */}
					<div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
						{choices}
					</div>
				</BottomSheet>
			)}
		</>
	);
}

function IconChoices({
	ref,
	searchField,
	value,
	onPick,
	onDone,
}: {
	ref: Ref<HTMLDivElement>;
	searchField: { current: HTMLInputElement | null };
	value: string;
	onPick: (value: string) => void;
	onDone: () => void;
}) {
	const [query, setQuery] = useState("");
	const [tab, setTab] = useState<Tab>(value.startsWith("brand:") ? "brands" : "icons");
	const isSearching = query.trim() !== "";
	const found = search(tab, query);
	const shown = visiblePart(tab, found, value, isSearching);
	/** The icon that has the focus. The one Tab stop goes with it, or Tab would stop here twice. */
	const [focused, setFocused] = useState<string | null>(null);
	const indexOf = (wanted: string | null) => shown.findIndex((choice) => choice.value === wanted);
	const tabStop = Math.max(0, indexOf(focused) < 0 ? indexOf(value) : indexOf(focused));
	const searchId = useId();

	let status = `${found.length} ${noun(tab, found.length)}`;
	if (found.length === 0) status = `No ${noun(tab, 0)} match "${query.trim()}".`;
	else if (!isSearching && tab === "icons") {
		status = `Common icons. Search to see all ${found.length.toLocaleString("en-US")}.`;
	} else if (found.length > MAX_RESULTS) {
		status = `Showing the first ${MAX_RESULTS} ${noun(tab, MAX_RESULTS)}. Keep typing to see fewer.`;
	}

	const otherTab: Tab = tab === "icons" ? "brands" : "icons";
	const elsewhere = found.length === 0 ? search(otherTab, query).length : 0;
	// The pressed button goes away with the message it stands in.
	const backToSearch = () => searchField.current?.focus();

	return (
		<div ref={ref} className="flex min-h-0 flex-1 flex-col gap-3 max-lg:min-h-min">
			<div className="flex shrink-0 flex-col gap-2">
				<Label htmlFor={searchId}>Search icons</Label>
				<InputGroup>
					<InputGroupAddon>
						<Search aria-hidden="true" />
					</InputGroupAddon>
					<InputGroupInput
						ref={searchField}
						id={searchId}
						type="search"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="mail"
						autoComplete="off"
					/>
				</InputGroup>
			</div>

			<Tabs
				value={tab}
				onValueChange={(next) => setTab(next as Tab)}
				className="flex min-h-0 flex-1 flex-col gap-2 max-lg:min-h-min"
			>
				<TabsList aria-label="Kind of icon" className="shrink-0">
					<TabsTrigger value="icons">Icons</TabsTrigger>
					<TabsTrigger value="brands">Brands</TabsTrigger>
				</TabsList>

				<p role="status" className="shrink-0 text-helper text-muted-foreground">
					{status}
				</p>

				{/* The list inside is the one Tab stop. */}
				<TabsContent
					value={tab}
					tabIndex={-1}
					className="relative mt-0 min-h-24 flex-1 overflow-y-auto max-lg:basis-0 overscroll-contain lg:max-h-64"
				>
					{found.length === 0 ? (
						<div className="flex flex-wrap gap-2 py-1">
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									setQuery("");
									backToSearch();
								}}
							>
								Clear search
							</Button>
							{elsewhere > 0 && (
								<Button
									variant="outline"
									size="sm"
									onClick={() => {
										setTab(otherTab);
										backToSearch();
									}}
								>
									See {elsewhere} {noun(otherTab, elsewhere)}
								</Button>
							)}
						</div>
					) : (
						<div
							role="listbox"
							aria-label={tab === "icons" ? "Icons" : "Brands"}
							tabIndex={-1}
							onKeyDown={moveFocus}
							onBlur={({ currentTarget, relatedTarget }) => {
								if (!currentTarget.contains(relatedTarget)) setFocused(null);
							}}
							className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1"
						>
							{shown.map((choice, index) => {
								const isSelected = choice.value === value;
								return (
									<button
										key={choice.value}
										type="button"
										role="option"
										aria-selected={isSelected}
										tabIndex={index === tabStop ? 0 : -1}
										onFocus={() => setFocused(choice.value)}
										onClick={() => onPick(choice.value)}
										aria-label={choice.name}
										title={choice.name}
										className={cn(
											"relative flex size-11 cursor-pointer items-center justify-center rounded-md border transition-colors duration-fast state-layer focus-ring-inset",
											isSelected
												? "border-accent-foreground bg-accent text-accent-foreground"
												: "border-transparent text-foreground",
										)}
									>
										{choice.draw()}
										{isSelected && (
											<Check
												className="absolute end-0.5 top-0.5 size-3.5"
												strokeWidth={3}
												aria-hidden="true"
											/>
										)}
									</button>
								);
							})}
						</div>
					)}
				</TabsContent>
			</Tabs>

			<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
				<Button variant="ghost" disabled={!value} onClick={() => onPick("")}>
					No icon
				</Button>
				{/* For people who see the focus. A screen reader has the name from the icon itself. */}
				<span
					aria-hidden="true"
					className="min-w-0 flex-1 truncate text-center text-helper text-muted-foreground first-letter:uppercase"
				>
					{describeIcon(focused ?? value)}
				</span>
				<Button variant="outline" className="ms-auto" onClick={onDone}>
					Done
				</Button>
			</div>
		</div>
	);
}
