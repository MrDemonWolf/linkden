"use client";

import { httpUrlSchema } from "@linkden/validators/blocks";
import { WEB_ADDRESS_TEXT, webAddressProblem } from "@linkden/validators/primitives";
import { type ReactNode, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useBusyLock } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { cn } from "@/lib/utils";
import { fieldError, normalizeUrl } from "@/lib/validate";
import { notALinkText } from "./block-edit-state";
import { FULL_PAGE, SLOW } from "./block-messages";
import { BLOCK_TYPES, type BlockType } from "./builder-constants";

const GROUPS: ReadonlyArray<{ title: string; types: readonly BlockType[] }> = [
	{ title: "Links and media", types: ["link", "image", "embed"] },
	{ title: "Text and layout", types: ["header", "text", "divider"] },
	{ title: "Contact", types: ["connect", "vcard", "location"] },
];

const PASTE_ID = "paste-link";
const TITLE_MAX = 200;

/** `example.com` from `https://www.example.com/talks`, as it was typed. */
const hostName = (url: string) =>
	// In brackets an IPv6 address, which has colons of its own.
	(/^https?:\/\/(\[[^\]]*\]|[^/?#:]+)/i.exec(url)?.[1] ?? "")
		.toLowerCase()
		.replace(/^www\./, "")
		.slice(0, TITLE_MAX);

export interface NewBlock {
	type: BlockType;
	/** Only a pasted link has them. */
	title?: string;
	url?: string;
}

/** The control that adds: the paste field, or the tile of a type. */
export type AddSource = "paste" | BlockType;

/**
 * A pasted address first, then the nine kinds of block. Whoever shows it draws the
 * heading and the way out. Nothing is sent to the address.
 */
export function BlockPicker({
	address,
	onAddressChange,
	onAdd,
	adding,
	isFull = false,
}: {
	/** The paste field. It lives outside, so it survives the move between page and sheet. */
	address: string;
	onAddressChange: (address: string) => void;
	/** The caller makes the block, and shows a failure. */
	onAdd: (source: AddSource, block: NewBlock) => void;
	/** What is being added now. It lives outside, so a picker opened again still knows. */
	adding: AddSource | null;
	/** The page holds as many blocks as it can. */
	isFull?: boolean;
}) {
	const id = useId();
	const form = useRef<HTMLFormElement>(null);
	const isSlow = !useBusyLock(adding !== null) && adding !== null;

	const url = normalizeUrl(address);
	const problem = webAddressProblem(url);
	const { visibleErrors, errorCount, blurError, touch, attempt, clear } = useVisibleErrors(
		{
			[PASTE_ID]:
				notALinkText(url) ??
				fieldError(httpUrlSchema, url) ??
				(problem ? WEB_ADDRESS_TEXT[problem] : undefined),
		},
		{ root: form, empty: address.trim() ? [] : [PASTE_ID] },
	);

	// Every control stays focusable meanwhile, so a failure leaves focus where it was.
	const add = (source: AddSource, block: NewBlock) => {
		if (adding || isFull) return;
		// The person has moved on from the address.
		if (source !== "paste") clear();
		onAdd(source, block);
	};

	const status =
		(isSlow && SLOW) ||
		(errorCount > 0 && "1 field needs fixing") ||
		(adding && "Adding…") ||
		blurError ||
		"";

	return (
		<div data-block-picker="" className="@container/picker space-y-6">
			<form
				ref={form}
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					if (adding || isFull || !attempt()) return;
					add("paste", { type: "link", title: hostName(url), url });
				}}
			>
				<FormField id={PASTE_ID} label="Paste a link" error={visibleErrors[PASTE_ID]}>
					{(control) => (
						<div className="flex flex-col gap-2 @min-[20rem]/picker:flex-row">
							<Input
								{...control}
								// Leaving for another part of the picker shows no error: the line would
								// move the button under the pointer.
								onBlur={({ relatedTarget, currentTarget }) => {
									const picker = currentTarget.closest("[data-block-picker]");
									if (relatedTarget && !picker?.contains(relatedTarget))
										touch(PASTE_ID, "Paste a link");
								}}
								aria-describedby={
									[control["aria-describedby"], isFull && `${id}-full`].filter(Boolean).join(" ") ||
									undefined
								}
								name="address"
								type="text"
								inputMode="url"
								autoComplete="off"
								autoCapitalize="none"
								autoCorrect="off"
								spellCheck={false}
								dir="ltr"
								placeholder="https://example.com"
								// With large text on a phone the example would be cut. The label says enough.
								className="@max-[11rem]/picker:placeholder:text-transparent"
								value={address}
								disabled={isFull}
								readOnly={adding !== null}
								onChange={(event) => onAddressChange(event.target.value)}
							/>
							<Button
								type="submit"
								loading={adding === "paste"}
								loadingText="Adding…"
								disabled={isFull || adding !== null}
								focusableWhenDisabled
								aria-describedby={isFull ? `${id}-full` : undefined}
							>
								Add link
							</Button>
						</div>
					)}
				</FormField>
				{isFull && (
					<p id={`${id}-full`} className="mt-2 text-helper text-muted-foreground">
						{FULL_PAGE}
					</p>
				)}
				<p role="status" className={isSlow ? "mt-2 text-helper text-muted-foreground" : "sr-only"}>
					{status}
				</p>
			</form>

			{GROUPS.map(({ title, types }, index) => (
				<div key={title} className="space-y-2">
					<h3 id={`${id}-group-${index}`} className="text-ui font-medium">
						{title}
					</h3>
					<ul
						aria-labelledby={`${id}-group-${index}`}
						className="grid gap-2 @min-[40rem]/picker:grid-cols-3"
					>
						{types.map((type) => (
							<li key={type} className="min-w-0">
								<TypeTile
									type={type}
									isAdding={adding === type}
									isDisabled={isFull || adding !== null}
									describedBy={isFull ? `${id}-full` : undefined}
									onClick={() => add(type, { type })}
								/>
							</li>
						))}
					</ul>
				</div>
			))}
		</div>
	);
}

function TypeTile({
	type,
	isAdding,
	isDisabled,
	describedBy,
	onClick,
}: {
	type: BlockType;
	isAdding: boolean;
	isDisabled: boolean;
	describedBy: string | undefined;
	onClick: () => void;
}): ReactNode {
	const id = useId();
	const item = BLOCK_TYPES.find((known) => known.type === type);
	if (!item) return null;
	const isOff = isDisabled && !isAdding;
	return (
		<button
			type="button"
			data-block-type={type}
			aria-labelledby={`${id}-name`}
			aria-describedby={[`${id}-text`, describedBy].filter(Boolean).join(" ")}
			// Not `disabled`, which would drop the focus.
			aria-disabled={isDisabled || undefined}
			aria-busy={isAdding || undefined}
			onClick={onClick}
			className={cn(
				"flex h-full min-h-14 w-full cursor-pointer items-center gap-3 rounded-md border border-input-border bg-card px-3 py-2 text-start transition-[background-color,border-color] duration-fast state-layer focus-ring",
				// With large text on a phone the words need the room of the icon and of the padding.
				"@max-[12rem]/picker:px-[12px]",
				"aria-disabled:cursor-not-allowed not-aria-disabled:hover:border-muted-foreground",
				isOff && "border-border bg-muted text-muted-foreground",
			)}
		>
			<span
				aria-hidden="true"
				className="shrink-0 text-muted-foreground @max-[12rem]/picker:hidden"
			>
				{isAdding ? <Spinner /> : <item.icon className="size-4" />}
			</span>
			<span className="min-w-0">
				<span id={`${id}-name`} className="block text-ui font-medium">
					{item.label}
				</span>
				<span id={`${id}-text`} className="block text-helper text-muted-foreground">
					{isAdding ? "Adding…" : item.description}
				</span>
			</span>
		</button>
	);
}
