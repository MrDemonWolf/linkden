"use client";

import { resolvePublicPageSettings } from "@linkden/validators/public-settings";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useAdminTimeZone } from "@/components/admin/analytics/admin-time-zone";
import { copyTime } from "@/components/admin/settings/nightly-copy";
import { resolvePrivacyNotice } from "@/components/public/privacy-notice";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { trpc } from "@/utils/trpc";
import { isSpamKeyMissing } from "./accept-messages";
import type { FormState } from "./inbox-empty";
import { useMinute } from "./received";

const LINK = "inline-flex min-h-6 items-center rounded-sm focus-ring pointer-coarse:min-h-11";

/** The daily limit. Undefined while it is not known: it is a warning, not content. */
export function useDailyLimit() {
	const { data, isError } = useQuery({
		...trpc.forms.quota.queryOptions(),
		meta: { skipErrorToast: true },
		refetchInterval: 60_000,
	});
	return isError ? undefined : data;
}

interface InboxNoticesProps {
	quota: ReturnType<typeof useDailyLimit>;
	settings: Readonly<Record<string, string | undefined>> | undefined;
	isAccepting: boolean;
	form: FormState;
}

/** What the owner should know about the form, above the list and any empty state. */
export function InboxNotices({ settings, isAccepting, form, quota }: InboxNoticesProps) {
	const timeZone = useAdminTimeZone();
	const now = useMinute();
	const needsKey = isSpamKeyMissing(settings);
	// The reset opens a form again only when one is on the page and can send.
	const again =
		form === "live" && !needsKey ? "Visitors can write to you again" : "The limit resets";
	const page = settings && resolvePublicPageSettings(settings, false);
	const hasNoSpamCheck = page !== undefined && page.captchaProvider === "none";
	const hasNoPolicy =
		page !== undefined &&
		isAccepting &&
		form === "live" &&
		resolvePrivacyNotice(page.brandingPpUrl, page.brandingPpText) === null;

	return (
		<>
			{isAccepting && form === "live" && needsKey && (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						<p>Your contact form can't take messages, because a spam protection key is missing.</p>
						<Link href="/admin/settings/integrations" className={LINK}>
							Add the key
						</Link>
					</AlertDescription>
				</Alert>
			)}
			{quota?.reached && isAccepting && (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						<p>
							{`Your page reached its limit of ${quota.limit} messages a day.`}
							{/* Without the owner's time zone the day could be wrong. */}
							{timeZone &&
								` ${again} ${copyTime(quota.resetsAt, new Date(now), timeZone, {
									inSentence: true,
								})}.`}
						</p>
						{hasNoSpamCheck && (
							<Link href="/admin/settings/integrations" className={LINK}>
								Turn on spam protection
							</Link>
						)}
					</AlertDescription>
				</Alert>
			)}
			{hasNoPolicy && (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						<p>
							Your form collects names and email addresses, but your page has no privacy policy.
						</p>
						<Link href="/admin/design/branding" className={LINK}>
							Add a privacy policy
						</Link>
					</AlertDescription>
				</Alert>
			)}
		</>
	);
}
