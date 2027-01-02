"use client";

import { DEFAULT_RETENTION, NIGHTLY_COPY_DAYS } from "@linkden/validators/retention";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, Clock, Database, Info, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { SectionCard } from "@/components/admin/section-header";
import { DangerConfirmDialog } from "@/components/admin/settings/danger-confirm-dialog";
import {
	BackupSection,
	dataWrite,
	useDialogBackup,
	useWaitReason,
	VersionSection,
	WRAPS,
} from "@/components/admin/settings/data-section";
import { LinkListExport } from "@/components/admin/settings/link-list-export";
import { MigrationSection } from "@/components/admin/settings/migration-section";
import { mutationErrorMessage } from "@/components/admin/settings/mutation-error";
import { NightlyCopy } from "@/components/admin/settings/nightly-copy";
import { Button } from "@/components/ui/button";
import { FormField, SettingList } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { requestDiscard } from "@/hooks/use-unsaved-changes";
import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/notify";
import { trpc } from "@/utils/trpc";

// The numbers the daily job and the backup bucket really use.
const RETENTION: { label: string; time: string; help?: string }[] = [
	{ label: "Messages", time: `${DEFAULT_RETENTION.contactsDays} days` },
	{
		label: "Activity log",
		time: `${DEFAULT_RETENTION.auditDays} days`,
		help: "A list of changes such as deletes and restores, kept for troubleshooting. You can't open it in the editor.",
	},
	{
		label: "Old visit and click records",
		time: `${DEFAULT_RETENTION.analyticsDays} days`,
		help: "From earlier versions of LinkDen. This version doesn't record visits or clicks.",
	},
	{ label: "Nightly copies", time: `About ${NIGHTLY_COPY_DAYS} days` },
];

const NIGHTLY_COPIES_STAY = `Nightly copies in your Cloudflare account can still have this data. Cloudflare deletes each one about ${NIGHTLY_COPY_DAYS} days after it's made.`;

/** The paragraphs that apply, as `DangerConfirmDialog` takes them. */
const paragraphs = (...parts: (string | false)[]) => parts.filter(Boolean).join("\n\n");

export default function DataSettingsPage() {
	const qc = useQueryClient();

	return (
		<div className="space-y-6">
			<SectionCard icon={Database} title="Backup">
				<SettingList>
					<div>
						<BackupSection />
					</div>
					<LinkListExport />
					<NightlyCopy />
				</SettingList>
			</SectionCard>

			<SectionCard
				icon={ArrowDownUp}
				title="Move from another service"
				description="Your links are added below the blocks you have. Nothing is removed."
			>
				{/* The import can change blocks, profile and theme. */}
				<MigrationSection onImportComplete={() => void qc.invalidateQueries()} />
			</SectionCard>

			<SectionCard
				icon={Clock}
				title="How long data is kept"
				description="Older items and unused images are deleted once a day."
			>
				<dl className="divide-y divide-border text-ui">
					{RETENTION.map(({ label, time, help }) => (
						<div
							key={label}
							className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
						>
							<dt className="min-w-0 grow basis-36">{label}</dt>
							<dd className="text-end tabular-nums">{time}</dd>
							{help && <dd className="basis-full text-helper text-muted-foreground">{help}</dd>}
						</div>
					))}
				</dl>
			</SectionCard>

			<SectionCard icon={Info} title="Version">
				<VersionSection />
			</SectionCard>

			{/* Last, on purpose. */}
			<SectionCard icon={Trash2} title="Delete">
				<SettingList>
					<DeleteContent />
					<ResetLinkDen />
				</SettingList>
			</SectionCard>
		</div>
	);
}

function DeleteRow({
	title,
	text,
	onOpen,
	children,
}: {
	title: string;
	text: string;
	onOpen: () => void;
	children: React.ReactNode;
}) {
	// A restore can go on after its dialog was closed, and would put the deleted things back.
	const waitReason = useWaitReason("delete");
	const reasonId = useId();
	return (
		<div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
			<div className="min-w-0 space-y-1">
				<h3 className="text-ui font-medium">{title}</h3>
				<p className="text-helper text-muted-foreground">{text}</p>
				{waitReason && (
					<p id={reasonId} className="text-helper">
						{waitReason}
					</p>
				)}
			</div>
			<Button
				variant="destructive"
				className={WRAPS}
				disabled={waitReason !== null}
				focusableWhenDisabled={waitReason !== null}
				aria-describedby={waitReason ? reasonId : undefined}
				onClick={async () => {
					if (await requestDiscard()) onOpen();
				}}
			>
				{title}…
			</Button>
			{children}
		</div>
	);
}

function DeleteContent() {
	const qc = useQueryClient();
	const [isOpen, setIsOpen] = useState(false);
	const backup = useDialogBackup(isOpen);
	const remove = useMutation({
		...trpc.danger.deleteAllContent.mutationOptions(),
		meta: dataWrite("delete"),
	});
	// Not known yet counts as static: every sentence below is then still true.
	const mayBeStatic = useSaveEffect().mode !== "direct";
	const status = useQuery({
		...trpc.publication.status.queryOptions(),
		meta: { skipErrorToast: true },
		retry: false,
	});
	const [openedAt, setOpenedAt] = useState<number | null>(null);
	// An answer from before this opening may be old, so it is never used.
	const publishingNow =
		openedAt !== null &&
		status.isSuccess &&
		status.dataUpdatedAt >= openedAt &&
		!status.data.recoveryRequired &&
		status.data.current?.status === "publishing";

	return (
		<DeleteRow
			title="Delete page content"
			text="Deletes blocks, messages, old visit and click records and the saved copies of your page that publishing doesn't need. Keeps your account, settings, theme and social links."
			onOpen={() => {
				setOpenedAt(Date.now());
				setIsOpen(true);
				void status.refetch();
			}}
		>
			<DangerConfirmDialog
				open={isOpen}
				onOpenChange={setIsOpen}
				title="Delete page content?"
				description=""
				warning={
					mayBeStatic
						? `${
								publishingNow
									? "LinkDen shows a version as publishing. Wait until it finishes, then delete."
									: "If a version is publishing or being recovered, wait until it finishes, then delete."
							} Deleting before then can leave publishing paused until you reset LinkDen, which also deletes your account.`
						: undefined
				}
				warningLink={
					mayBeStatic
						? {
								label: "How to recover publishing",
								href: "https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#recover-publishing",
							}
						: undefined
				}
				removes={[
					"All blocks",
					"All messages",
					"Old visit and click records",
					"Scheduled publishing, and any version waiting to publish",
					"All saved copies of your page, except those listed under Kept",
				]}
				keeps={[
					"Your account",
					"Settings and theme",
					"Social links",
					"The saved copy of the last version LinkDen checked and found live, if there is one. It can include scheduled blocks.",
					"The saved copy of any version that is publishing or being recovered. A publish that was cut off counts as publishing for a day.",
				]}
				note={paragraphs(
					mayBeStatic &&
						"If you publish a static page, this doesn't take it down. To update it, publish again after you delete.",
					mayBeStatic &&
						"Deleting doesn't restart paused publishing. The guide linked above shows how to recover it, and what to do if a publish stopped but still shows as publishing. Recovery needs the last version LinkDen checked and found live to have the same target and public address as the interrupted one. If it doesn't, or if there is no such version, only Reset LinkDen starts publishing again.",
					NIGHTLY_COPIES_STAY,
				)}
				{...backup}
				confirmWord="DELETE"
				confirmLabel="Delete page content"
				pendingLabel="Deleting…"
				errorMessage={(error) =>
					mutationErrorMessage(
						error,
						"Couldn't delete the page content. Reload this page, then try again.",
					)
				}
				onConfirm={async () => {
					await remove.mutateAsync();
					notify.success("Page content deleted");
					void qc.invalidateQueries();
				}}
			/>
		</DeleteRow>
	);
}

/** The API's words for a wrong password. */
const WRONG_PASSWORD = "That isn't your current password.";

function ResetLinkDen() {
	const router = useRouter();
	const [isOpen, setIsOpen] = useState(false);
	const backup = useDialogBackup(isOpen);
	const reset = useMutation({
		...trpc.danger.resetEverything.mutationOptions(),
		meta: dataWrite("delete"),
	});
	const mayBeStatic = useSaveEffect().mode !== "direct";
	const [password, setPassword] = useState("");
	const [isRefused, setIsRefused] = useState(false);
	const passwordId = useId();
	// The field says why, so the focus goes there.
	useEffect(() => {
		if (isRefused) document.getElementById(passwordId)?.focus();
	}, [isRefused, passwordId]);

	return (
		<DeleteRow
			title="Reset LinkDen"
			text="Deletes everything, including your account, then starts setup again."
			onOpen={() => {
				setPassword("");
				setIsRefused(false);
				setIsOpen(true);
			}}
		>
			<DangerConfirmDialog
				open={isOpen}
				onOpenChange={(open) => {
					setIsOpen(open);
					if (!open) setPassword("");
				}}
				title="Reset LinkDen?"
				description=""
				removes={[
					"Your account",
					"Blocks and messages",
					"Old visit and click records",
					"Settings and theme, including your saved keys for email, spam protection and Wallet",
					"Social links",
					"Scheduled publishing, and any version waiting to publish",
					"All saved copies of your page, including versions that never finished publishing",
					"Activity log",
				]}
				note={paragraphs(
					"The backup doesn't include your account or your saved keys. Make sure you have your keys somewhere else first.",
					mayBeStatic &&
						"If you publish a static page, this doesn't take it down. To replace it, publish again after setup.",
					"You'll be signed out and setup will start again. The daily cleanup deletes unused images once they are at least 24 hours old.",
					NIGHTLY_COPIES_STAY,
				)}
				{...backup}
				confirmWord="RESET"
				confirmLabel="Reset LinkDen"
				pendingLabel="Resetting…"
				isReady={password !== ""}
				errorMessage={(error) => {
					const text = mutationErrorMessage(
						error,
						"Couldn't reset LinkDen. Reload this page, then try again.",
					);
					if (text === WRONG_PASSWORD) setIsRefused(true);
					return text;
				}}
				fieldError={WRONG_PASSWORD}
				onConfirm={async () => {
					setIsRefused(false);
					await reset.mutateAsync({ password });
					// The account is gone by now, so a failure here changes nothing.
					await authClient.signOut().catch(() => undefined);
					notify.success("LinkDen was reset. Starting setup…");
					router.push("/admin/setup");
				}}
			>
				<FormField
					id={passwordId}
					label="Current password"
					error={isRefused ? WRONG_PASSWORD : undefined}
				>
					{(control) => (
						<PasswordInput
							{...control}
							name="password"
							autoComplete="current-password"
							value={password}
							onChange={(event) => {
								setPassword(event.target.value);
								setIsRefused(false);
							}}
						/>
					)}
				</FormField>
			</DangerConfirmDialog>
		</DeleteRow>
	);
}
