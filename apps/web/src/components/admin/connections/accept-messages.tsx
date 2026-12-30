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
const UNKNOWN = "Couldn't check whether messages are on.";
/** Sonner removes a pressed toast after 200ms and two animation frames, and a new one with the
 * same id along with it. */
const TOAST_LEAVES_MS = 400;

// Both outlive the page: a change or a check goes on after it is left, and must know of a press
// made after coming back.
/** The `wanted` of the switch that was pressed last, while its change runs. An older one stops. */
let newestPress: object | null = null;
/** Goes up with every press, on the switch or on Try again: only the newest Try again may answer. */
let turn = 0;

const LINK =
	"rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75";

type Settings = Readonly<Record<string, string | undefined>>;

const FORM_STEP = {
	none: "Add a contact form so people can write to you.",
	hidden: "Your contact form is hidden. Show it on your page so people can write to you.",
} as const;

const LIMIT_REACHED = "Messages are on, but your page reached its daily limit";
const KEY_MISSING = "Messages are on, but a spam protection key is missing";

/** A spam check is on without both its keys, so the server refuses every message. */
export const isSpamKeyMissing = (settings: Settings | undefined) => {
	const provider = settings?.captcha_provider;
	return (
		!!provider && provider !== "none" && !(settings.captcha_site_key && settings.captcha_secret_key)
	);
};

/** Why nothing arrives although messages are on, or null. */
const stoppedBy = (needsKey: boolean, isLimitReached: boolean) => {
	if (needsKey) return KEY_MISSING;
	return isLimitReached ? LIMIT_REACHED : null;
};

/** What the switch does right now, and when the page shows a change. */
export function acceptHint(
	isAccepting: boolean,
	form: FormState,
	{ mode, canPublish }: SaveEffect,
	isLimitReached = false,
	needsKey = false,
): string {
	if (isAccepting && (form === "none" || form === "hidden")) return FORM_STEP[form];
	const stopped = stoppedBy(needsKey, isLimitReached);
	let now = "Visitors can't write to you. Messages you already have stay here.";
	// Only here is the form on the page now, and gone as soon as this is off.
	if (!isAccepting && form === "live" && mode === "direct") {
		now =
			"Your page doesn't show the contact form while this is off. Messages you already have stay here.";
	}
	if (isAccepting && stopped) now = `${stopped}.`;
	else if (isAccepting) {
		now =
			form === "live" && mode === "direct"
				? "Visitors can write to you."
				: "Visitors can write to you when a contact form is on your page.";
	}
	// While no message gets through there is nothing that takes effect.
	if (mode === "direct") {
		return isAccepting && stopped ? now : `${now} Takes effect right away.`;
	}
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
	const needsKey = isSpamKeyMissing(settings);
	const stopped = stoppedBy(needsKey, isLimitReached);
	// One after the other, also after leaving the page and coming back: the last press is the last one saved.
	const { mutateAsync } = useMutation({
		...trpc.settings.update.mutationOptions(),
		scope: { id: "contact_form_enabled" },
	});
	/** What the person just chose, until the server has answered. */
	const [chosen, setChosen] = useState<boolean | null>(null);
	/** The newest choice while a request runs. A second press waits for its turn, so the last one wins. */
	const wanted = useRef<boolean | null>(null);

	const confirm = (isOn: boolean) => {
		notify.dismiss(TOAST_ID);
		if (!isOn) notify.success("Visitors can't write to you", { id: TOAST_ID });
		else if (form === "none" || form === "hidden") {
			const step = form === "none" ? "Add a contact form" : "Show your contact form";
			notify.success(`Messages are on. ${step} so people can write to you.`, { id: TOAST_ID });
		} else if (form === undefined || mode === "static") {
			// A static page shows the form only after the next publish.
			notify.saved(stopped ?? "Messages are on", { canPublish });
		} else notify.success(stopped ?? "Visitors can write to you", { id: TOAST_ID });
	};

	const show = (isStored: boolean) =>
		qc.setQueryData(
			trpc.settings.getAll.queryKey(),
			(old) => old && { ...old, contact_form_enabled: String(isStored) },
		);
	/** What the server has now; null when that can't be read. */
	const readStored = async () => {
		const one = trpc.settings.get.queryOptions({ key: "contact_form_enabled" });
		// A read still on its way may be older than the change, and a second one would join it.
		await qc.cancelQueries({ queryKey: one.queryKey, exact: true });
		return qc
			.fetchQuery({
				...one,
				staleTime: 0,
				gcTime: 0,
				retry: false,
				meta: { skipErrorToast: true },
			})
			.then((row) => row?.value === "true")
			.catch(() => null);
	};
	/** Try again, when nobody knows what is stored: asks, and changes nothing. */
	const check = async () => {
		// A change that is running gives its own answer, and needs its own read.
		if (newestPress) return;
		const mine = ++turn;
		// The pressed toast fades out, and would take a new one with the same id along.
		const isGone = new Promise((done) => setTimeout(done, TOAST_LEAVES_MS));
		const [stored] = await Promise.all([readStored(), isGone]);
		// So does a press made meanwhile, also one that is done by now: this read is older.
		if (turn !== mine) return;
		if (stored === null) {
			notify.error(UNKNOWN, { id: TOAST_ID, retry: () => void check() });
			return;
		}
		show(stored);
		confirm(stored);
	};

	const change = async (isOn: boolean) => {
		turn += 1;
		newestPress = wanted;
		setChosen(isOn);
		const isRunning = wanted.current !== null;
		wanted.current = isOn;
		if (isRunning) return;
		let sent = isOn;
		const isNewest = () => newestPress === wanted;
		try {
			do {
				sent = wanted.current ?? sent;
				try {
					await mutateAsync({ key: "contact_form_enabled", value: String(sent) });
					show(sent);
				} catch (error) {
					// A newer choice is sent whatever became of this one: it may have arrived, with
					// only its answer lost. With no newer one, a read tells.
					if (!isNewest() || wanted.current !== sent) continue;
					const stored = await readStored();
					if (!isNewest() || wanted.current !== sent) continue;
					if (stored === null) {
						notify.error(failureText(error, UNKNOWN), {
							id: TOAST_ID,
							retry: () => void check(),
						});
						return;
					}
					show(stored);
					if (stored !== sent) {
						const sentence = `Couldn't turn messages ${sent ? "on" : "off"}. Try again.`;
						notify.error(failureText(error, sentence), { id: TOAST_ID });
						return;
					}
				}
			} while (isNewest() && wanted.current !== sent);
			// The newer press gives the answer.
			if (!isNewest()) return;
			confirm(sent);
			// Covers getAll and every settings.get({ key }).
			void qc.invalidateQueries({ queryKey: trpc.settings.pathKey() });
		} finally {
			if (isNewest()) newestPress = null;
			wanted.current = null;
			setChosen(null);
		}
	};

	const isAccepting = chosen ?? settings?.contact_form_enabled === "true";
	const hint = acceptHint(isAccepting, form, saveEffect, isLimitReached, needsKey);
	return { isAccepting, hint, change };
}

interface AcceptMessagesProps {
	isAccepting: boolean;
	/** From `useAcceptMessages`. */
	hint: string;
	/** While the list holds messages, no empty state says what to do. */
	link?: { label: string; href: Route };
	onChange: (isOn: boolean) => void;
	isLoaded: boolean;
	hasFailed: boolean;
	onRetry: () => void;
}

/** The Inbox header's one action. */
export function AcceptMessages({
	isAccepting,
	hint,
	link,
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
							{isLoaded && link && (
								<>
									{" "}
									<Link href={link.href} className={LINK}>
										{link.label}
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
						// Not known yet: drawn, it would say that messages are off.
						className={cn(!isLoaded && !hasFailed && "invisible")}
					/>
				)}
			</FormField>
		</div>
	);
}
