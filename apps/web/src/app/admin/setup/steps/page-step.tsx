"use client";

import { env } from "@linkden/env/web";
import { createBlockSchema } from "@linkden/validators/blocks";
import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
	AuthFormError,
	AuthFormStatus,
	AuthView,
	useAuthErrors,
	WIDE_BUTTON,
} from "@/components/admin/auth-form";
import { SectionLabel } from "@/components/admin/section-header";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { localHttpUrl } from "@/lib/local-development";
import { cn } from "@/lib/utils";
import { normalizeUrl, schemaErrors } from "@/lib/validate";
import { trpc } from "@/utils/trpc";
import type { SetupProgress } from "../progress";
import {
	answeredStatus,
	missingTimeZone,
	readBlocks,
	type StepFailure,
	stepFailure,
} from "../requests";
import { StepProgress, useIsHere } from "./step-parts";

const NAME_MAX = SETTING_REGISTRY.profile_name?.maxLength ?? 50;
const BIO_MAX = SETTING_REGISTRY.bio?.maxLength ?? 300;

const PROFILE_FAILED = "Couldn't save your profile. Try again, or skip this for now.";
const LINK_FAILED =
	"Couldn't save the link, but your name and bio were saved. Try again, or skip this for now.";
const LINK_UNKNOWN =
	"Your name and bio were saved. Couldn't check whether your link was saved too. Try again, or skip this for now.";

type PageText = Pick<SetupProgress, "displayName" | "bio" | "linkTitle" | "linkUrl">;

const tooLong = (value: string, max: number) =>
	value.length > max ? `Shorten this to ${max} characters or fewer.` : undefined;

/** The link needs both parts or neither. */
function linkErrors(title: string, url: string) {
	if (!title && !url) return {};
	const { title: titleError, url: urlError } = schemaErrors(createBlockSchema, {
		id: "first-link",
		type: "link",
		position: 0,
		title,
		url,
	});
	return {
		linkTitle: title ? titleError : "Enter a title.",
		linkUrl: url ? urlError : "Enter a web address, like https://example.com",
	};
}

const pageErrors = ({ displayName, bio, linkTitle, linkUrl }: PageText) => ({
	displayName: tooLong(displayName.trim(), NAME_MAX),
	bio: tooLong(bio.trim(), BIO_MAX),
	...linkErrors(linkTitle.trim(), linkUrl.trim()),
});

/** Who can see this once it is saved. Saving can be public, so it is said before. */
export function visibilityHint(isLocal: boolean, mode: "direct" | "static" | undefined): string {
	if (isLocal) return "Other people can't open your page yet. You can change what it says later.";
	if (mode === "static") return "Visitors see this after you publish. You can change it later.";
	return mode === "direct"
		? "Visitors can see this as soon as you save it. You can change it later."
		: "Visitors may see this as soon as you save it. You can change it later.";
}

export function PageStep({
	progress,
	onChange,
	isLinkSaved,
	onLinkSaved,
	onDone,
}: {
	progress: SetupProgress;
	/** Stores the change at once. */
	onChange: (change: Partial<SetupProgress>) => void;
	/** The server said it has the link. Not known after a refresh. */
	isLinkSaved: boolean;
	onLinkSaved: (isSaved: boolean) => void;
	onDone: () => void;
}) {
	const { displayName, bio, linkTitle, linkUrl } = progress;
	const client = useQueryClient();
	const { mode } = useSaveEffect();
	const saveSettings = useMutation(trpc.settings.updateBulk.mutationOptions());
	const createLink = useMutation(trpc.blocks.create.mutationOptions());
	const updateLink = useMutation(trpc.blocks.update.mutationOptions());
	const [isSaving, setIsSaving] = useState(false);
	const [failure, setFailure] = useState<StepFailure | null>(null);
	const isHere = useIsHere();
	const formRef = useRef<HTMLFormElement>(null);

	// After a refresh only the server knows whether the link is there.
	const findSavedLink = useEffectEvent(async () => {
		const id = progress.linkId;
		if (!id || isLinkSaved) return;
		try {
			const blocks = await readBlocks(client);
			if (isHere.current && blocks.some((block) => block.id === id)) onLinkSaved(true);
		} catch {
			// Save asks again before it sends the link.
		}
	});
	useEffect(() => void findSavedLink(), []);

	const values = { displayName, bio, linkTitle, linkUrl };
	// The address as a save checks it: one without https:// is not wrong.
	const form = useAuthErrors(pageErrors({ ...values, linkUrl: normalizeUrl(linkUrl) }), {
		empty: Object.entries(values).flatMap(([key, value]) => (value.trim() ? [] : [key])),
		root: formRef,
	});

	const type = (change: Partial<PageText>) => onChange({ ...change, isPageUnsaved: true });

	/** Null when the link is saved. Throws nothing. */
	const saveLink = async (title: string, url: string): Promise<StepFailure | null> => {
		let id = progress.linkId;
		let exists = isLinkSaved;
		// An earlier try may have arrived without its answer.
		if (id && !exists) {
			try {
				exists = (await readBlocks(client)).some((block) => block.id === id);
			} catch (error) {
				return stepFailure(error, LINK_UNKNOWN);
			}
			if (!isHere.current) return null;
		}
		if (!id) {
			id = crypto.randomUUID();
			onChange({ linkId: id });
		}
		try {
			if (exists) await updateLink.mutateAsync({ id, title, url });
			else {
				await createLink.mutateAsync({
					id,
					type: "link",
					title,
					url,
					position: 0,
					isEnabled: true,
					// On the page from the start, not a draft.
					status: "published",
					config: "{}",
				});
			}
			onLinkSaved(true);
			return null;
		} catch (error) {
			// Skipped in the meantime: another read here would cancel the one of a later screen.
			if (!isHere.current) return null;
			onLinkSaved(false);
			if (answeredStatus(error) !== undefined) return stepFailure(error, LINK_FAILED);
		}
		// No answer: only the server knows whether it arrived.
		try {
			const saved = (await readBlocks(client)).find((block) => block.id === id);
			// For a change, the id was there before, so the new words have to be too.
			const isSaved = saved && (!exists || (saved.title === title && saved.url === url));
			if (saved) onLinkSaved(true);
			return isSaved ? null : { text: LINK_FAILED, signIn: false };
		} catch (error) {
			return stepFailure(error, LINK_UNKNOWN);
		}
	};

	const savePage = async (page: PageText): Promise<StepFailure | null> => {
		try {
			const timeZone = await missingTimeZone(client);
			if (!isHere.current) return null;
			await saveSettings.mutateAsync([
				{ key: "profile_name", value: page.displayName },
				{ key: "bio", value: page.bio },
				...(timeZone ? [{ key: "timezone" as const, value: timeZone }] : []),
			]);
		} catch (error) {
			return stepFailure(error, PROFILE_FAILED);
		}
		// Skipped in the meantime: the link is not sent.
		if (!isHere.current || !page.linkUrl) return null;
		return saveLink(page.linkTitle, page.linkUrl);
	};

	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (isSaving) return;
		const page = {
			displayName: displayName.trim(),
			bio: bio.trim(),
			linkTitle: linkTitle.trim(),
			linkUrl: normalizeUrl(linkUrl),
		};
		onChange(page);
		setFailure(null);
		if (!form.check(pageErrors(page))) return;
		setIsSaving(true);
		const failed = await savePage(page);
		if (!isHere.current) return;
		setIsSaving(false);
		if (failed) setFailure(failed);
		else {
			onChange({ isPageUnsaved: false });
			onDone();
		}
	};

	return (
		<AuthView
			title="What should your page say?"
			description={visibilityHint(localHttpUrl(env.NEXT_PUBLIC_SITE_URL) !== null, mode)}
			focus="heading"
			progress={<StepProgress step={2} />}
		>
			<form
				ref={formRef}
				method="post"
				onSubmit={submit}
				noValidate
				className="flex flex-col gap-4"
			>
				<FormField
					id="page-name"
					label="Name on your page"
					optional
					hint="If you leave this blank, your page shows your account name."
					error={form.visibleErrors.displayName}
					onBlur={() => form.touch("displayName", "Name on your page")}
				>
					{(control) => (
						<Input
							{...control}
							name="displayName"
							// The answer is about the values that were sent, here and below.
							readOnly={isSaving}
							size="lg"
							autoComplete="off"
							value={displayName}
							onChange={(event) => type({ displayName: event.target.value })}
						/>
					)}
				</FormField>
				<FormField
					id="page-bio"
					label="Bio"
					optional
					error={form.visibleErrors.bio}
					counter={{ value: bio, max: BIO_MAX }}
					onBlur={() => form.touch("bio", "Bio")}
				>
					{(control) => (
						<Textarea
							{...control}
							name="bio"
							readOnly={isSaving}
							rows={3}
							placeholder="Designer and illustrator in Leeds"
							value={bio}
							onChange={(event) => type({ bio: event.target.value })}
						/>
					)}
				</FormField>

				<fieldset
					aria-describedby={isLinkSaved ? "first-link-saved" : undefined}
					className="min-w-0 pt-2"
				>
					<legend className="sr-only">First link (optional)</legend>
					<div aria-hidden="true">
						<SectionLabel className="mb-3">
							First link{" "}
							<span className="font-sans font-normal text-muted-foreground">(optional)</span>
						</SectionLabel>
					</div>
					<div className="flex flex-col gap-4">
						<FormField
							id="link-title"
							label="Link title"
							error={form.visibleErrors.linkTitle}
							onBlur={() => form.touch("linkTitle", "Link title")}
						>
							{(control) => (
								<Input
									{...control}
									name="linkTitle"
									readOnly={isSaving}
									size="lg"
									autoComplete="off"
									placeholder="My shop"
									value={linkTitle}
									onChange={(event) => type({ linkTitle: event.target.value })}
								/>
							)}
						</FormField>
						<FormField
							id="link-url"
							label="Web address"
							error={form.visibleErrors.linkUrl}
							onBlur={() => {
								onChange({ linkUrl: normalizeUrl(linkUrl) });
								form.touch("linkUrl", "Web address");
							}}
						>
							{(control) => (
								<Input
									{...control}
									name="linkUrl"
									readOnly={isSaving}
									size="lg"
									type="url"
									inputMode="url"
									autoComplete="off"
									autoCapitalize="none"
									spellCheck={false}
									placeholder="https://example.com"
									value={linkUrl}
									onChange={(event) => type({ linkUrl: event.target.value })}
								/>
							)}
						</FormField>
						{isLinkSaved && (
							<p id="first-link-saved" className="text-helper text-muted-foreground">
								{linkTitle.trim() || linkUrl.trim()
									? "Your first link is saved. To change it, edit it here and choose Save and continue. You can delete it later in the editor."
									: "Clearing these fields doesn't remove the link you saved. You can delete it later in the editor."}
							</p>
						)}
					</div>
				</fieldset>

				<div className="pt-2">
					<AuthFormError message={failure?.text ?? ""} signIn={failure?.signIn} />
					{/* No Back: the account exists already and can't be made twice. */}
					<div className="flex flex-wrap items-center gap-2">
						{/* Always works, also while a save has no answer. */}
						<Button
							type="button"
							variant="outline"
							size="lg"
							className="max-w-full"
							onClick={onDone}
						>
							Skip for now
						</Button>
						<Button
							type="submit"
							size="lg"
							className={cn(WIDE_BUTTON, "sm:ml-auto sm:w-auto")}
							loading={isSaving}
							loadingText="Saving…"
						>
							Save and continue
						</Button>
					</div>
					<AuthFormStatus
						attempt={form.attempt}
						errorCount={form.errorCount}
						blurError={form.blurError}
						isBusy={isSaving}
					/>
				</div>
			</form>
		</AuthView>
	);
}
