"use client";

import { themePresets } from "@linkden/ui/themes";
import { Paintbrush, Palette } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { flushSync } from "react-dom";
import { SectionCard } from "@/components/admin/section-header";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { getThemeColors, type ThemeColors } from "@/lib/theme-colors";
import { cn } from "@/lib/utils";

/** The value of the Custom tile. It is never saved. */
export const CUSTOM_TILE = "custom";

/**
 * Half of a tile: a card with an accent bar and a filled button, in the theme's own colours.
 * The padding is in px, so large text leaves the samples their width.
 */
function Half({ colors }: { colors: ThemeColors }) {
	return (
		<span className="flex min-w-0 flex-1 p-[8px]">
			<span
				className="flex min-w-0 flex-1 flex-col justify-between rounded-sm border p-[6px]"
				style={{ backgroundColor: colors.card, borderColor: colors.border }}
			>
				<span className="h-2 w-1/2 rounded-full" style={{ backgroundColor: colors.accent }} />
				<span className="h-5 w-full rounded-sm" style={{ backgroundColor: colors.primary }} />
			</span>
		</span>
	);
}

function Picture({ light, dark }: { light: ThemeColors; dark: ThemeColors }) {
	return (
		<span
			// The colors are the picture, so forced colors must not replace them.
			className="flex h-20 rounded-sm border border-border forced-color-adjust-none"
			style={{ background: `linear-gradient(90deg, ${light.bg} 50%, ${dark.bg} 50%)` }}
		>
			<Half colors={light} />
			<Half colors={dark} />
		</span>
	);
}

/**
 * A pick can clear the custom colours, or leave a theme that has no tile to go back to. While
 * `undo` is set, a line after the tiles says so and puts them back. It has no timer, and
 * sticks above the save bar so it can be seen from every tile.
 */
export function ThemePresetsSection({
	selected,
	onSelect,
	note,
	customPicture,
	undo,
	children,
}: {
	/** A theme's id or `CUSTOM_TILE`. An id without a tile leaves every tile unchecked. */
	selected: string;
	onSelect: (name: string) => void;
	/** Says why no tile is checked. */
	note?: string;
	/** The owner's own colors, once there are any. */
	customPicture?: { light: ThemeColors; dark: ThemeColors };
	undo?: { text: string; run: () => void };
	/** The color fields, while Custom is checked. */
	children?: ReactNode;
}) {
	const group = useRef<HTMLDivElement>(null);
	const focusTile = () => {
		// A theme that is no longer offered has no tile, so focus goes to the first.
		const tile =
			group.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ??
			group.current?.querySelector<HTMLElement>('[role="radio"]');
		tile?.focus();
		// Safari on a phone gives a tile the focus without bringing it into view.
		tile?.scrollIntoView?.({ block: "nearest" });
	};
	const runUndo = () => {
		if (!undo) return;
		// The button goes away with the line, so the restored tile has to be there first.
		flushSync(undo.run);
		focusTile();
	};
	/** A save can take the color fields away with the focus inside: a tile gets it then. */
	const keepFocus = (fields: HTMLDivElement) => () => {
		if (!fields.contains(document.activeElement)) return;
		// This also runs on a redraw that keeps the fields, and then the focus is still there.
		queueMicrotask(() => {
			if (document.activeElement === document.body) focusTile();
		});
	};
	return (
		// `overflow-clip`: with `hidden`, the card itself would hold the sticky line.
		<SectionCard
			icon={Palette}
			title="Themes"
			description="The look of your page. Each picture shows light and dark. Custom uses colors of your own."
			className="overflow-clip"
		>
			{note && (
				<p id="theme-note" className="mb-4 text-ui">
					{note}
				</p>
			)}
			{/* While the line sticks, a tile or color field that takes focus scrolls clear of it. */}
			<div ref={group} className={undo && "[--toast-room:7rem]"}>
				<ChoiceGroup
					id="theme"
					aria-label="Theme"
					aria-describedby={note && "theme-note"}
					value={selected}
					onValueChange={onSelect}
					columns={3}
				>
					{themePresets.map(({ name, label }) => (
						<ChoiceTile
							key={name}
							value={name}
							title={label}
							media={
								<Picture
									light={getThemeColors(name, "light")}
									dark={getThemeColors(name, "dark")}
								/>
							}
						/>
					))}
					<ChoiceTile
						value={CUSTOM_TILE}
						title="Custom"
						media={
							customPicture ? (
								<Picture {...customPicture} />
							) : (
								<span className="flex h-20 items-center justify-center rounded-sm border border-dashed border-input-border text-muted-foreground">
									<Paintbrush className="size-5" />
								</span>
							)
						}
					/>
				</ChoiceGroup>
			</div>
			{children && (
				<div ref={keepFocus} className={cn("mt-6", undo && "[--toast-room:7rem]")}>
					{children}
				</div>
			)}
			{/* Just above the save bar, which is the last sticky thing on the page. */}
			<div
				className={
					undo &&
					"sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom)+16px+var(--save-bar-height,0px))] z-1 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-input-border bg-card px-3 py-2 md:bottom-[calc(1.5rem+var(--save-bar-height,0px))] short:static [[data-keyboard]_&]:static"
				}
			>
				{/* On a phone the words take the room beside Undo, so it needs no row of its own. */}
				<p
					role="status"
					className="min-w-0 flex-1 basis-36 text-helper text-muted-foreground sm:flex-initial"
				>
					{undo?.text}
				</p>
				{undo && (
					<Button variant="outline" size="sm" onClick={runUndo}>
						Undo
					</Button>
				)}
			</div>
		</SectionCard>
	);
}
