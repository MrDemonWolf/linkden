"use client";

import { themePresets } from "@linkden/ui/themes";
import { Palette } from "lucide-react";
import { useRef } from "react";
import { flushSync } from "react-dom";
import { SectionCard } from "@/components/admin/section-header";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";

type Vars = (typeof themePresets)[number]["cssVars"]["light"];

/**
 * Half of a tile: a card with an accent bar and a filled button, in the theme's own colours.
 * The padding is in px, so large text leaves the samples their width.
 */
function Half({ vars }: { vars: Vars }) {
	return (
		<span className="flex min-w-0 flex-1 p-[8px]">
			<span
				className="flex min-w-0 flex-1 flex-col justify-between rounded-sm border p-[6px]"
				style={{ backgroundColor: vars["--ld-card"], borderColor: vars["--ld-border"] }}
			>
				<span className="h-2 w-1/2 rounded-full" style={{ backgroundColor: vars["--ld-accent"] }} />
				<span className="h-5 w-full rounded-sm" style={{ backgroundColor: vars["--ld-primary"] }} />
			</span>
		</span>
	);
}

/**
 * Picking a theme clears the custom colours. While `onUndo` is set, a line after
 * the tiles says so and puts them back. It has no timer, and sticks above the save
 * bar so it can be seen from every tile.
 */
export function ThemePresetsSection({
	selectedTheme,
	onThemeSelect,
	onUndo,
}: {
	selectedTheme: string;
	onThemeSelect: (name: string) => void;
	/** Puts back the theme and the colours that the pick cleared. */
	onUndo?: () => void;
}) {
	const group = useRef<HTMLDivElement>(null);
	const label = themePresets.find((theme) => theme.name === selectedTheme)?.label ?? "the theme";
	const undo = () => {
		if (!onUndo) return;
		// The button goes away with the line, so the restored tile has to be there first.
		flushSync(onUndo);
		group.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
	};
	return (
		// `overflow-clip`: with `hidden`, the card itself would hold the sticky line.
		<SectionCard
			icon={Palette}
			title="Themes"
			description="The look of your page. Each picture shows light and dark. New pages start with Classic."
			className="overflow-clip"
		>
			{/* While the line sticks, a tile that takes focus scrolls clear of it. */}
			<div ref={group} className={onUndo && "[--toast-room:7rem]"}>
				<ChoiceGroup
					id="theme"
					aria-label="Theme"
					value={selectedTheme}
					onValueChange={onThemeSelect}
					columns={3}
				>
					{themePresets.map((theme) => {
						const { light, dark } = theme.cssVars;
						return (
							<ChoiceTile
								key={theme.name}
								value={theme.name}
								title={theme.label}
								media={
									<span
										// The colors are the picture, so forced colors must not replace them.
										className="flex h-20 rounded-sm border border-border forced-color-adjust-none"
										style={{
											background: `linear-gradient(90deg, ${light["--ld-background"]} 50%, ${dark["--ld-background"]} 50%)`,
										}}
									>
										<Half vars={light} />
										<Half vars={dark} />
									</span>
								}
							/>
						);
					})}
				</ChoiceGroup>
			</div>
			{/* Just above the save bar, which is the last sticky thing on the page. */}
			<div
				className={
					onUndo &&
					"sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom)+16px+var(--save-bar-height,0px))] z-1 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-input-border bg-card px-3 py-2 md:bottom-[calc(1.5rem+var(--save-bar-height,0px))] short:static [[data-keyboard]_&]:static"
				}
			>
				{/* On a phone the words take the room beside Undo, so it needs no row of its own. */}
				<p
					role="status"
					className="min-w-0 flex-1 basis-36 text-helper text-muted-foreground sm:flex-initial"
				>
					{onUndo && `Custom colors cleared so you can see ${label} as designed.`}
				</p>
				{onUndo && (
					<Button variant="outline" size="sm" onClick={undo}>
						Undo
					</Button>
				)}
			</div>
		</SectionCard>
	);
}
