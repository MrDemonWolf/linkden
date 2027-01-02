"use client";

import { type ComponentProps, type ReactNode, type RefObject, useEffect, useState } from "react";
import { LoadError } from "@/components/admin/load-error";
import { LoadingRegion, SettingsSkeleton } from "@/components/admin/skeleton-rows";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { DiscardCount } from "./discard-count";

/** What a Design page shows until its settings are there. */
export function DesignLoading({
	name,
	cards = 1,
	isError,
	refetch,
}: {
	/** The page in a sentence, such as "theme". */
	name: string;
	cards?: number;
	isError: boolean;
	refetch: () => Promise<unknown>;
}) {
	const [isRetrying, setIsRetrying] = useState(false);
	const retry = async () => {
		setIsRetrying(true);
		await refetch();
		setIsRetrying(false);
	};
	// The error stays while it tries again, so the button and the focus on it do too.
	return isError || isRetrying ? (
		<LoadError
			size="page"
			title={`Couldn't load your ${name}`}
			onRetry={() => void retry()}
			isRetrying={isRetrying}
		/>
	) : (
		<LoadingRegion page label={`Loading your ${name}…`}>
			<SettingsSkeleton cards={cards} />
		</LoadingRegion>
	);
}

/** The cards of a Design page in one form, so Enter in a field saves, above its save bar. */
export function DesignForm({
	root,
	bar,
	children,
}: {
	root: RefObject<HTMLFormElement | null>;
	bar: ComponentProps<typeof StickySaveBar>;
	children: ReactNode;
}) {
	const [discards, setDiscards] = useState(0);
	// A link to a card, such as #contact-card, is followed before the cards are drawn.
	useEffect(() => {
		document.getElementById(location.hash.slice(1))?.scrollIntoView?.();
	}, []);
	const handleDiscard = () => {
		setDiscards((count) => count + 1);
		bar.onDiscard();
	};
	return (
		<form
			ref={root}
			noValidate
			className="space-y-6"
			onSubmit={(event) => {
				event.preventDefault();
				void bar.onSave();
			}}
		>
			<DiscardCount value={discards}>{children}</DiscardCount>
			{/* Lets Enter in a field save, as the button in the bar does. */}
			<button type="submit" hidden tabIndex={-1}>
				Save changes
			</button>
			<StickySaveBar {...bar} onDiscard={handleDiscard} />
		</form>
	);
}
