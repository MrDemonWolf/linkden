"use client";

import { useMutation } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { saveFailureReason } from "@/components/admin/settings/mutation-error";
import { Button } from "@/components/ui/button";
import { trpc } from "@/utils/trpc";

/** Sends one email through the saved service. Mount it again after a save, so an old answer goes. */
export function TestEmail({ isDirty }: { isDirty: boolean }) {
	const test = useMutation(trpc.settings.sendTestEmail.mutationOptions());
	const isSent = test.data?.result === "sent";
	const answer = test.isError
		? `Couldn't send the test email. ${saveFailureReason(test.error)}`
		: test.data?.message;
	return (
		<div className="space-y-2">
			<Button
				variant="outline"
				// At 200% text on a phone the words are wider than the card.
				className="h-auto min-h-(--control-height) max-w-full py-1 whitespace-normal"
				loading={test.isPending}
				loadingText="Sending…"
				disabled={isDirty}
				focusableWhenDisabled
				aria-describedby={isDirty ? "test-email-held" : undefined}
				onClick={() => test.mutate()}
			>
				Send a test email
			</Button>
			{isDirty && (
				<p id="test-email-held" className="text-helper text-muted-foreground">
					Save or discard your changes first. The test uses what is saved.
				</p>
			)}
			{/* Always here, so its words are read out. */}
			<p
				role="status"
				className={`flex gap-2 text-helper wrap-anywhere empty:sr-only ${isSent ? "" : "text-destructive"}`}
			>
				{!test.isPending && answer && (
					<>
						{!isSent && <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />}
						<span className="min-w-0">{answer}</span>
					</>
				)}
			</p>
		</div>
	);
}
