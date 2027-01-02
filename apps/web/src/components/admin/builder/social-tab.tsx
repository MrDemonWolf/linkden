"use client";

import { type SocialBrand, socialBrands } from "@linkden/ui/social-brands";
import type { SocialSlug } from "@linkden/validators/social";
import { AtSign, Globe, Plus, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { SectionCard } from "@/components/admin/section-header";
import { addressExample, NetworkIcon, NetworkRow } from "@/components/admin/social/network-row";
import { ADDRESS_HELP, CATEGORY_LABELS } from "@/components/admin/social/social-constants";
import { addressError, extractSocialHandle, toAddress } from "@/components/admin/social/social-url";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { useLiveChange } from "@/hooks/use-live-change";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { isFullUrlTemplate } from "@/lib/social-url-utils";
import { useSocialForm } from "./social-drafts";

const BRANDS = new Map(socialBrands.map((brand) => [brand.slug, brand]));
const BY_NAME = [...socialBrands].sort((a, b) => a.name.localeCompare(b.name));
const SEARCH_ID = "social-search";

export interface SocialLive {
	slug: string;
	name: string;
	url: string;
	hex: string;
	svgPath: string;
}

const isTouch = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

/** After the row has been drawn, and after a menu that closes has let go of focus. */
const focusSoon = (find: () => HTMLElement | null | undefined) =>
	requestAnimationFrame(() => find()?.focus());

const menuOf = (row: Element | null | undefined) =>
	row?.querySelector<HTMLElement>('[aria-haspopup="menu"]');

/** Where focus goes in a row. On touch not to its field: that would open the keyboard. */
function firstControl(row: Element | null | undefined) {
	if (!isTouch()) return row?.querySelector<HTMLElement>("input");
	return row?.querySelector<HTMLElement>('[role="switch"]:not([data-disabled])') ?? menuOf(row);
}

export function SocialTab({
	onLiveChange,
}: {
	/** The networks that are on, in page order, for the live preview (`overrides.socialNetworks`). */
	onLiveChange?: (networks: SocialLive[] | null) => void;
}) {
	const root = useRef<HTMLFormElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const addCard = useRef<HTMLElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const form = useSocialForm({ root });
	const { rows, saved } = form;
	const [query, setQuery] = useState("");
	const [dialog, setDialog] = useState<{ brand: SocialBrand; isOpen: boolean } | null>(null);
	/** The network the dialog just added: it takes focus when the dialog closes. */
	const added = useRef<SocialSlug | null>(null);

	const live = useMemo(
		() =>
			rows?.flatMap((row) => {
				const brand = BRANDS.get(row.slug);
				if (!brand || !row.isActive || !row.url.trim()) return [];
				const { slug, name, hex, svgPath } = brand;
				return [{ slug, name, url: row.url, hex, svgPath }];
			}) ?? null,
		[rows],
	);
	useLiveChange(live, onLiveChange);

	if (!rows) {
		return (
			<DesignLoading
				name="social links"
				cards={2}
				isError={form.isError}
				refetch={() => form.refetch()}
			/>
		);
	}

	const available = BY_NAME.filter((brand) => !rows.some((row) => row.slug === brand.slug));
	const words = query.trim().toLowerCase();
	const matches = (brand: SocialBrand) =>
		[brand.name, brand.slug, CATEGORY_LABELS[brand.category]].some((text) =>
			text.toLowerCase().includes(words),
		);
	const found = available.filter(matches);
	/** What the search finds in the list above. */
	const inList = words
		? BY_NAME.filter((brand) => matches(brand) && !available.includes(brand))
		: [];
	// "x" is also a part of Xbox and Roblox, so a whole name counts beside other results.
	const listedMatch =
		inList.find((brand) => [brand.name.toLowerCase(), brand.slug].includes(words)) ??
		(found.length === 0 && inList.length === 1 ? inList[0] : undefined);
	const searchStatus = () => {
		const count = found.length;
		if (listedMatch) {
			const others = `${count} other ${count === 1 ? "network" : "networks"} found.`;
			return `${listedMatch.name} is already in your list.${count > 0 ? ` ${others}` : ""}`;
		}
		if (count > 0) return words && (count === 1 ? "1 network found" : `${count} networks found`);
		if (inList.length > 1) return "Those networks are already in your list.";
		if (available.length === 0) return "You've added every network.";
		return `No networks match "${query.trim()}".`;
	};

	const rowOf = (slug: SocialSlug | undefined) =>
		slug && list.current?.querySelector(`[data-network="${slug}"]`);

	const remove = (slug: SocialSlug) => {
		const index = rows.findIndex((row) => row.slug === slug);
		const next = (rows[index + 1] ?? rows[index - 1])?.slug;
		form.remove(slug);
		focusSoon(() => {
			if (next) return firstControl(rowOf(next) || null);
			return isTouch() ? addCard.current : document.getElementById(SEARCH_ID);
		});
	};

	return (
		<>
			<DesignForm root={root} bar={form.bar}>
				<SectionCard
					icon={AtSign}
					title="Your social links"
					description={
						rows.length > 1
							? "Your page shows the icons in this order, starting at the top."
							: undefined
					}
				>
					{rows.length === 0 ? (
						<Empty className="p-4">
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<Globe aria-hidden="true" />
								</EmptyMedia>
								<EmptyTitle as="h3">No social links yet</EmptyTitle>
								<EmptyDescription>
									They show as icons under your bio and link to your accounts. Search for a network
									below to add one.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<SettingList ref={list} role="list" aria-label="Your social links">
							{rows.map((row, index) => {
								const brand = BRANDS.get(row.slug);
								const savedUrl = saved?.find((other) => other.slug === row.slug)?.url;
								return (
									brand && (
										// biome-ignore lint/a11y/useSemanticElements: SettingList is a div, and an li needs a ul
										<div key={row.slug} role="listitem" data-network={row.slug}>
											<NetworkRow
												brand={brand}
												url={row.url}
												isActive={row.isActive}
												isFirst={index === 0}
												isLast={index === rows.length - 1}
												error={form.errors[row.slug]}
												notice={
													row.url && row.url === savedUrl ? addressError(row.url, brand) : undefined
												}
												onUrlChange={(url) => form.setUrl(row.slug, url)}
												onActiveChange={(isActive) => form.setActive(row.slug, isActive)}
												onMove={(move) => form.move(row.slug, move)}
												onRemove={() => remove(row.slug)}
												onBlur={() => form.leave(row.slug)}
											/>
										</div>
									)
								);
							})}
						</SettingList>
					)}
				</SectionCard>

				<section
					ref={addCard}
					tabIndex={-1}
					aria-label="Add a social link"
					className="rounded-xl focus-ring"
				>
					<SectionCard icon={Plus} title="Add a social link">
						<div className="space-y-3">
							<FormField id={SEARCH_ID} label="Search networks">
								{(control) => (
									<InputGroup>
										<InputGroupAddon>
											<Search aria-hidden="true" />
										</InputGroupAddon>
										<InputGroupInput
											{...control}
											className="-my-px h-(--control-height)"
											type="search"
											name="network-search"
											autoComplete="off"
											spellCheck={false}
											value={query}
											onChange={(e) => setQuery(e.target.value)}
											onKeyDown={(e) => {
												// Enter would save the list.
												if (e.key === "Enter") e.preventDefault();
											}}
										/>
									</InputGroup>
								)}
							</FormField>

							{/* With only networks to add, the count is just read out. */}
							<p
								role="status"
								className={
									found.length > 0 && !listedMatch ? "sr-only" : "text-helper text-muted-foreground"
								}
							>
								{/* New for each search: the same count twice is then read out twice. */}
								<span key={words}>{searchStatus()}</span>
							</p>
							{listedMatch && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => firstControl(rowOf(listedMatch.slug) || null)?.focus()}
								>
									Go to {listedMatch.name}
								</Button>
							)}

							{found.length > 0 && (
								<div className="@container">
									<ul
										aria-label="Networks you can add"
										className="-mx-2 grid @min-[500px]:grid-cols-2"
									>
										{found.map((brand) => (
											<li key={brand.slug} className="min-w-0">
												<button
													type="button"
													onClick={(event) => {
														// Safari doesn't focus a pressed button, and focus comes back to it on close.
														event.currentTarget.focus({ preventScroll: true });
														added.current = null;
														setDialog({ brand, isOpen: true });
													}}
													aria-label={`Add ${brand.name}, ${CATEGORY_LABELS[brand.category]}`}
													className="flex min-h-13 w-full items-center gap-3 rounded-md px-2 py-2 text-start state-layer focus-ring-inset"
												>
													<NetworkIcon brand={brand} />
													<span className="min-w-0 flex-1">
														<span className="block text-ui font-medium wrap-anywhere">
															{brand.name}
														</span>
														<span className="block text-helper text-muted-foreground">
															{CATEGORY_LABELS[brand.category]}
														</span>
													</span>
													<Plus
														className="size-4 shrink-0 text-muted-foreground"
														aria-hidden="true"
													/>
												</button>
											</li>
										))}
									</ul>
								</div>
							)}
						</div>
					</SectionCard>
				</section>
			</DesignForm>

			{/* Outside the form, or its submit would reach the page's. */}
			<Dialog
				open={dialog?.isOpen ?? false}
				disablePointerDismissal
				onOpenChange={(isOpen) => {
					if (dialog) setDialog({ ...dialog, isOpen });
				}}
				onOpenChangeComplete={(isOpen) => {
					if (isOpen || !added.current) return;
					// The dialog gives focus back without a scroll, and the new row can be far above.
					const row = rowOf(added.current);
					if (row) row.scrollIntoView?.({ block: "nearest" });
					form.sayAdded(added.current);
				}}
			>
				{dialog && (
					<DialogContent
						ref={popup}
						// On touch the dialog itself: focus in the field would open the keyboard.
						initialFocus={() =>
							isTouch() ? popup.current : document.getElementById("add-network")
						}
						finalFocus={() => {
							const row = added.current && rowOf(added.current);
							if (!row) return true;
							return (isTouch() ? menuOf(row) : row.querySelector<HTMLElement>("input")) ?? true;
						}}
					>
						<AddNetwork
							key={dialog.brand.slug}
							brand={dialog.brand}
							isOpen={dialog.isOpen}
							savedUrl={saved?.find((row) => row.slug === dialog.brand.slug)?.url ?? ""}
							onAdd={(url) => {
								added.current = dialog.brand.slug;
								form.add(dialog.brand.slug, url);
								setQuery("");
								setDialog({ ...dialog, isOpen: false });
							}}
						/>
					</DialogContent>
				)}
			</Dialog>
		</>
	);
}

/** The dialog's content: asks for a user name or an address, and shows what will be stored. */
function AddNetwork({
	brand,
	isOpen,
	savedUrl,
	onAdd,
}: {
	brand: SocialBrand;
	isOpen: boolean;
	/** Filled in when the network was only just removed from the list. */
	savedUrl: string;
	onAdd: (url: string) => void;
}) {
	const root = useRef<HTMLFormElement>(null);
	const start = extractSocialHandle(savedUrl, brand.urlTemplate);
	const [text, setText] = useState(start);
	// Typed text here counts as unsaved, so signing out doesn't close the page over it.
	useUnsavedChanges(isOpen && text !== start);

	const url = toAddress(text, brand.urlTemplate, brand.slug);
	const error = addressError(url, brand);
	const { visibleErrors, errorCount, blurError, touch, attempt } = useVisibleErrors(
		{ address: error },
		{ empty: text.trim() === "" ? ["address"] : [], root },
	);
	const isFullUrl = isFullUrlTemplate(brand.urlTemplate);
	const help = ADDRESS_HELP[brand.slug];
	const label = help?.label ?? (isFullUrl ? "Web address" : "Username or link");
	const savesAs = error ? undefined : `Saves as ${url}`;

	return (
		<form
			ref={root}
			noValidate
			className="grid gap-4"
			onSubmit={(event) => {
				event.preventDefault();
				if (attempt()) onAdd(url);
			}}
		>
			<DialogHeader>
				<div className="flex items-center gap-3">
					<NetworkIcon brand={brand} onPopover />
					<DialogTitle>Add {brand.name}</DialogTitle>
				</div>
				<DialogDescription>It shows as an icon under your bio.</DialogDescription>
			</DialogHeader>

			{/* Room for the lines under the field, so the buttons don't move under the pointer. */}
			<div
				className={help ? "min-h-34 pointer-coarse:min-h-36" : "min-h-27 pointer-coarse:min-h-29"}
			>
				<FormField
					id="add-network"
					label={label}
					hint={
						help ? (
							<>
								<span className="block">{help.hint}</span>{" "}
								{savesAs && <span className="block wrap-anywhere">{savesAs}</span>}
							</>
						) : (
							savesAs
						)
					}
					error={visibleErrors.address}
					onBlur={() => touch("address", label)}
				>
					{(control) => (
						<Input
							{...control}
							name="address"
							inputMode={isFullUrl && !help ? "url" : undefined}
							autoComplete="off"
							autoCapitalize="none"
							spellCheck={false}
							placeholder={addressExample(brand)}
							value={text}
							onChange={(e) => setText(e.target.value)}
						/>
					)}
				</FormField>
			</div>

			<span role="status" className="sr-only">
				{errorCount > 0 ? "1 field needs fixing" : (blurError ?? "")}
			</span>
			<DialogFooter>
				<DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
				<Button type="submit">Add {brand.name}</Button>
			</DialogFooter>
		</form>
	);
}
