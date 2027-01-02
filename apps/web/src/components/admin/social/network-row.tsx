"use client";

import { getAccessibleIconFill } from "@linkden/ui/color-contrast";
import type { SocialBrand } from "@linkden/ui/social-brands";
import {
	ArrowDown,
	ArrowDownToLine,
	ArrowUp,
	ArrowUpToLine,
	Ellipsis,
	type LucideIcon,
	Trash2,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormField } from "@/components/ui/form-field";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
	InputGroupText,
} from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { getPrefix, getSuffix, isFullUrlTemplate } from "@/lib/social-url-utils";
import { cn, getAdminThemeColors } from "@/lib/utils";
import { ADDRESS_HELP } from "./social-constants";
import { buildSocialUrl, extractSocialHandle, isWholeAddress } from "./social-url";

/** A network's logo in its own color, or in grey while it is off. */
export function NetworkIcon({
	brand,
	isOn = true,
	onPopover = false,
}: {
	brand: SocialBrand;
	isOn?: boolean;
	/** It stands in a dialog, not on a card. */
	onPopover?: boolean;
}) {
	const { resolvedTheme } = useTheme();
	const { bg, fg } = getAdminThemeColors(resolvedTheme);
	// The dark --popover token in index.css. In light, card and popover are both white.
	const ground = onPopover && resolvedTheme === "dark" ? "#252B38" : bg;
	return (
		<svg
			viewBox="0 0 24 24"
			className={cn("size-5 shrink-0", !isOn && "text-muted-foreground")}
			style={isOn ? { color: getAccessibleIconFill(brand.hex, ground, fg) } : undefined}
			fill="currentColor"
			aria-hidden="true"
		>
			<path d={brand.svgPath} />
		</svg>
	);
}

/** An example of what to type, never a value that could be taken as filled in. */
export const addressExample = (brand: SocialBrand) =>
	ADDRESS_HELP[brand.slug]?.example ??
	(isFullUrlTemplate(brand.urlTemplate) ? "https://example.com/you" : "ada");

export type Move = "up" | "down" | "top" | "bottom";

const MOVES: ReadonlyArray<{ move: Move; label: string; icon: LucideIcon }> = [
	{ move: "up", label: "Move up", icon: ArrowUp },
	{ move: "down", label: "Move down", icon: ArrowDown },
	{ move: "top", label: "Move to top", icon: ArrowUpToLine },
	{ move: "bottom", label: "Move to bottom", icon: ArrowDownToLine },
];

/**
 * One network in the list: name, field, switch, menu, in that order on screen and
 * in the page. One line from a 31.25rem (500px) container, two below it, and three
 * where the field would get narrower than 11.25rem (180px). The network's part of the
 * address stands in the field from 40rem (640px); below that the whole address stands
 * under it. The caller draws the list item around it. Every step is in rem, so larger
 * text gets the narrow layout; Tailwind can't sort mixed units.
 */
export function NetworkRow({
	brand,
	url,
	isActive,
	isFirst,
	isLast,
	error,
	notice,
	onUrlChange,
	onActiveChange,
	onMove,
	onRemove,
	onBlur,
}: {
	brand: SocialBrand;
	url: string;
	isActive: boolean;
	isFirst: boolean;
	isLast: boolean;
	error?: string;
	/** What is wrong with the saved address. It holds up no save. */
	notice?: string;
	onUrlChange: (url: string) => void;
	onActiveChange: (isActive: boolean) => void;
	onMove: (move: Move) => void;
	onRemove: () => void;
	onBlur: () => void;
}) {
	const { name, slug, urlTemplate } = brand;
	const isFullUrl = isFullUrlTemplate(urlTemplate);
	// What is being typed stays as typed until the field is left, and as long as it
	// still stands for `url`: Discard and Undo change that from outside.
	const [typed, setTyped] = useState<{ text: string; url: string } | null>(null);
	const isTyped = typed?.url === url;
	const text = isTyped ? typed.text : extractSocialHandle(url, urlTemplate);
	// A whole address doesn't belong between the network's prefix and suffix.
	const isWhole = text.includes("://") || (isTyped && isWholeAddress(text, urlTemplate));
	const hasAffixes = !isFullUrl && !isWhole;
	let prefix = hasAffixes ? getPrefix(urlTemplate).replace(/^https?:\/\//, "") : "";
	// "@ada" brings the "@" that "youtube.com/@" ends with.
	const sign = /[@$]$/.exec(prefix)?.[0];
	if (sign && text.trimStart().startsWith(sign)) prefix = prefix.slice(0, -1);
	const suffix = hasAffixes ? getSuffix(urlTemplate) : "";

	const id = `social-${slug}`;
	const noteId = `${id}-note`;
	const isBlank = url.trim() === "";
	const help = ADDRESS_HELP[slug];
	const blankNote = error ? help?.hint : `Add a link first${help ? `. ${help.hint}` : ""}`;
	const addressNote = notice
		? `${notice} The saved link stays until you change it.`
		: url.replace(/^https?:\/\/(?:www\.)?/i, "");
	// An error takes the place of the address, but the hint of a blank field stays beside it.
	const note = isBlank ? blankNote : error ? undefined : addressNote;
	const isAddress = !isBlank && !notice;

	return (
		<div className="@container/social-row">
			<div
				className={cn(
					"grid grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-3 @min-[18.5rem]/social-row:grid-cols-[1.25rem_minmax(0,1fr)_auto] @min-[31.25rem]/social-row:grid-cols-[1.25rem_7rem_minmax(11.25rem,1fr)_auto]",
					// The field's label, control and error are placed on this grid.
					"*:data-[slot=form-field]:contents [&_[data-slot=label]]:col-span-full [&_[data-slot=label]]:col-start-2 [&_[data-slot=label]]:wrap-anywhere @min-[31.25rem]/social-row:[&_[data-slot=label]]:col-span-1 @min-[31.25rem]/social-row:[&_[data-slot=label]]:col-start-2",
					"[&_[data-slot=field-error]]:col-span-full [&_[data-slot=field-error]]:row-start-3 [&_[data-slot=field-error]]:mt-2 @min-[31.25rem]/social-row:[&_[data-slot=field-error]]:col-start-3 @min-[31.25rem]/social-row:[&_[data-slot=field-error]]:row-start-2",
					!isActive && "[&_[data-slot=label]]:text-muted-foreground",
				)}
			>
				<NetworkIcon brand={brand} isOn={isActive} />
				<FormField id={id} label={name} error={error} onBlur={onBlur}>
					{(control) => (
						<div className="col-span-full row-start-2 mt-2 min-w-0 @min-[18.5rem]/social-row:col-span-2 @min-[31.25rem]/social-row:col-span-1 @min-[31.25rem]/social-row:col-start-3 @min-[31.25rem]/social-row:row-start-1 @min-[31.25rem]/social-row:mt-0">
							<InputGroup>
								{prefix && (
									<InputGroupAddon className="hidden @min-[40rem]/social-row:flex">
										<InputGroupText>{prefix}</InputGroupText>
									</InputGroupAddon>
								)}
								<InputGroupInput
									{...control}
									// The note holds the whole address. It still describes the field where it is hidden.
									aria-describedby={
										[control["aria-describedby"], note ? noteId : undefined]
											.filter(Boolean)
											.join(" ") || undefined
									}
									// The field itself is as tall as the frame around it: 44px on touch. The
									// group cuts the padding beside an addon, also when that addon is hidden.
									className="-my-px h-(--control-height) @max-[40rem]/social-row:px-3!"
									name={slug}
									value={text}
									// The address keyboard of a phone hides the "@" of a handle.
									inputMode={isFullUrl && !help ? "url" : undefined}
									autoComplete="off"
									autoCapitalize="none"
									spellCheck={false}
									placeholder={addressExample(brand)}
									aria-label={`${name} link`}
									onChange={(e) => {
										const next = isFullUrl
											? e.target.value
											: buildSocialUrl(e.target.value, urlTemplate);
										setTyped({ text: e.target.value, url: next });
										onUrlChange(next);
									}}
									onBlur={(e) => {
										setTyped(null);
										control.onBlur(e);
									}}
								/>
								{suffix && (
									<InputGroupAddon
										align="inline-end"
										className="hidden @min-[40rem]/social-row:flex"
									>
										<InputGroupText>{suffix}</InputGroupText>
									</InputGroupAddon>
								)}
							</InputGroup>
						</div>
					)}
				</FormField>

				<div className="col-span-full row-start-5 mt-2 flex items-center gap-4 justify-self-end @min-[18.5rem]/social-row:col-span-1 @min-[18.5rem]/social-row:col-start-3 @min-[18.5rem]/social-row:row-start-2 @min-[31.25rem]/social-row:col-start-4 @min-[31.25rem]/social-row:row-start-1 @min-[31.25rem]/social-row:mt-0">
					<Switch
						checked={isActive}
						onCheckedChange={onActiveChange}
						disabled={isBlank}
						aria-label={`Show ${name} on your page`}
						aria-describedby={isBlank ? (error ? `${id}-error` : noteId) : undefined}
					/>
					<DropdownMenu>
						<DropdownMenuTrigger
							render={
								<Button
									type="button"
									variant="ghost"
									size="icon"
									className="text-muted-foreground"
									aria-label={`More actions for ${name}`}
								/>
							}
						>
							<Ellipsis aria-hidden="true" />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-48">
							{MOVES.map(({ move, label, icon: Icon }) => (
								<DropdownMenuItem
									key={move}
									disabled={move === "up" || move === "top" ? isFirst : isLast}
									onClick={() => onMove(move)}
								>
									<Icon aria-hidden="true" />
									{label}
								</DropdownMenuItem>
							))}
							<DropdownMenuSeparator />
							<DropdownMenuItem variant="destructive" onClick={onRemove}>
								<Trash2 aria-hidden="true" />
								Remove
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>

				{note && (
					<p
						id={noteId}
						dir={isAddress ? "ltr" : undefined}
						className={cn(
							"col-span-full row-start-4 mt-2 text-helper wrap-anywhere @min-[31.25rem]/social-row:col-start-3 @min-[31.25rem]/social-row:row-start-3",
							notice && !isBlank ? "text-foreground" : "text-muted-foreground",
							isAddress && "@min-[40rem]/social-row:hidden",
						)}
					>
						{note}
					</p>
				)}
			</div>
		</div>
	);
}
