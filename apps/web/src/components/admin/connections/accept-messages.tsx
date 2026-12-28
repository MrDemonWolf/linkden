"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Switch } from "@/components/ui/switch";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { notify } from "@/lib/notify";
import type { SaveEffect } from "@/lib/save-result";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";
import type { FormState } from "./inbox-empty";
import { failureText } from "./message";

const TOAST_ID = "accept-messages";

const LINK =
	"rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75";

type Settings = Readonly<Record<string, string | undefined>>;

const FORM_STEP = {
	none: "Add a contact form so people can write to you.",
	hidden: "Your contact form is hidden. Show it on your page so people can write to you.",
} as const;

const LIMIT_REACHED = "Messages are on, but your page reached its daily limit";

/** What the switch does right now, and when the page shows a change. */
export function acceptHint(
	isAccepting: boolean,
	form: FormState,
	{ mode, canPublish }: SaveEffect,
	isLimitReached = false,
): string {
	if (isAccepting && (form === "none" || form === "hidden")) return FORM_STEP[form];
	let now = "Visitors can't write to you. Messages you already have stay here.";
	if (isAccepting && isLimitReached) now = `${LIMIT_REACHED}.`;
	else if (isAccepting) {
		now =
			form === "live" && mode === "direct"
				? "Visitors can write to you."
				: "Visitors can write to you when a contact form is on your page.";
	}
	if (mode === "direct") return `${now} Takes effect right away.`;
	if (mode === undefined) return now;
	return canPublish
		? `${now} Your page shows the change after you publish.`
		: `${now} Publishing isn't ready. Open the publishing status to see why.`;
}

/** `contact_form_enabled`: changes on screen at once, and goes back when it can't be saved. */
export function useAcceptMessages(
	settings: Settings | undefined,
	form: FormState,
	isLimitReached = false,
) {
	const qc = useQueryClient();
	const saveEffect = useSaveEffect();
	const { mode, canPublish } = saveEffect;
	// One after the other, so the last press is also the last one saved.
	const { mutateAsync } = useMutation({
		...trpc.settings.update.mutationOptions(),
		scope: { id: "contact_form_enabled" },
	});
	const [wanted, setWanted] = useState<boolean | null>(null);
	const newest = useRef(0);

	const confirm = (isOn: boolean) => {
		notify.dismiss(TOAST_ID);
		if (!isOn) notify.success("Visitors can't write to you", { id: TOAST_ID });
		else if (form === "none" || form === "hidden") {
			const step = form === "none" ? "Add a contact form" : "Show your contact form";
			notify.success(`Messages are on. ${step} so people can write to you.`, { id: TOAST_ID });
		} else if (form === undefined || mode === "static") {
			// A static page shows the form only after the next publish.
			notify.saved("Messages are on", { canPublish });
		} else
			notify.success(isLimitReached ? LIMIT_REACHED : "Visitors can write to you", {
				id: TOAST_ID,
			});
	};

	const change = async (isOn: boolean) => {
		newest.current += 1;
		const press = newest.current;
		setWanted(isOn);
		try {
			await mutateAsync({ key: "contact_form_enabled", value: String(isOn) });
			qc.setQueryData(
				trpc.settings.getAll.queryKey(),
				(old) => old && { ...old, contact_form_enabled: String(isOn) },
			);
			if (press === newest.current) confirm(isOn);
		} catch (error) {
			if (press === newest.current) {
				const sentence = `Couldn't turn messages ${isOn ? "on" : "off"}. Try again.`;
				notify.error(failureText(error, sentence), { id: TOAST_ID });
			}
		} finally {
			if (press === newest.current) {
				setWanted(null);
				// Covers getAll and every settings.get({ key }).
				void qc.invalidateQueries({ queryKey: trpc.settings.pathKey() });
			}
		}
	};

	const isAccepting = wanted ?? settings?.contact_form_enabled === "true";
	return { isAccepting, hint: acceptHint(isAccepting, form, saveEffect, isLimitReached), change };
}

interface AcceptMessagesProps {
	isAccepting: boolean;
	/** From `useAcceptMessages`. */
	hint: string;
	/** While the list holds messages, no empty state says what to do about the form. */
	formLink?: { label: string; href: Route };
	onChange: (isOn: boolean) => void;
	isLoaded: boolean;
	hasFailed: boolean;
	onRetry: () => void;
}

/** The Inbox header's one action. */
export function AcceptMessages({
	isAccepting,
	hint,
	formLink,
	onChange,
	isLoaded,
	hasFailed,
	onRetry,
}: AcceptMessagesProps) {
	return (
		<div className="w-full sm:w-72">
			<FormField
				id="accept-messages"
				label="Accept messages"
				hint={
					hasFailed ? (
						<>
							Couldn't load this setting.{" "}
							<Button variant="link" className="h-auto p-0 text-helper" onClick={onRetry}>
								Try again
							</Button>
						</>
					) : (
						<>
							{/* Before the setting has loaded, its sentence only holds the place. */}
							<span aria-hidden={!isLoaded || undefined} className={cn(!isLoaded && "invisible")}>
								{hint}
							</span>
							{isLoaded && formLink && (
								<>
									{" "}
									<Link href={formLink.href} className={LINK}>
										{formLink.label}
									</Link>
								</>
							)}
						</>
					)
				}
				layout="switch"
			>
				{(control) => (
					<Switch
						{...control}
						checked={isAccepting}
						onCheckedChange={onChange}
						disabled={!isLoaded}
					/>
				)}
			</FormField>
		</div>
	);
}
