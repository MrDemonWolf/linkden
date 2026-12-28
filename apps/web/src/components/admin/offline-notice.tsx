"use client";

import { CircleCheck, TriangleAlert, WifiOff } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { SignInLink } from "@/components/admin/sticky-save-bar";
import { useSignedOut } from "@/hooks/use-admin-session";

const BRIEF_MS = 3_000;

function subscribe(onChange: () => void) {
	window.addEventListener("online", onChange);
	window.addEventListener("offline", onChange);
	return () => {
		window.removeEventListener("online", onChange);
		window.removeEventListener("offline", onChange);
	};
}

const useIsOnline = () =>
	useSyncExternalStore(
		subscribe,
		() => navigator.onLine,
		() => true,
	);

type Problem = "offline" | "signed-out";

const OVER: Record<Problem, string> = {
	offline: "Back online",
	"signed-out": "You're signed in again",
};

/**
 * The line under the header while saving can't work: offline, or signed out with
 * work still open. When that ends it says so for 3 seconds. The status is always
 * in the page, so each change is read out.
 */
export function OfflineNotice() {
	const isOnline = useIsOnline();
	const isSignedOut = useSignedOut();
	let problem: Problem | null = null;
	if (!isOnline) problem = "offline";
	else if (isSignedOut) problem = "signed-out";

	const [last, setLast] = useState(problem);
	const [over, setOver] = useState<Problem | null>(null);
	if (problem !== last) {
		setLast(problem);
		setOver(problem === null ? last : null);
	}
	useEffect(() => {
		if (!over) return;
		const timer = setTimeout(() => setOver(null), BRIEF_MS);
		return () => clearTimeout(timer);
	}, [over]);

	return (
		<div role="status">
			{problem === "offline" && (
				<Notice tone="warning" icon={WifiOff}>
					You're offline. Changes can't be saved right now.
				</Notice>
			)}
			{problem === "signed-out" && (
				<Notice tone="warning" icon={TriangleAlert} action={<SignInLink />}>
					You're signed out. Your changes are still here.
				</Notice>
			)}
			{problem === null && over && (
				<Notice tone="success" icon={CircleCheck}>
					{OVER[over]}
				</Notice>
			)}
		</div>
	);
}

const TONES = {
	warning: { box: "border-warning-border bg-warning-subtle", icon: "text-warning" },
	success: { box: "border-success-border bg-success-subtle", icon: "text-success" },
};

function Notice({
	tone,
	icon: Icon,
	action,
	children,
}: {
	tone: keyof typeof TONES;
	icon: typeof WifiOff;
	action?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<div
			className={`flex min-h-11 items-center gap-x-2 border-b px-4 py-1 text-helper text-foreground sm:px-6 lg:px-8 ${TONES[tone].box}`}
		>
			<Icon className={`size-4 shrink-0 ${TONES[tone].icon}`} aria-hidden="true" />
			{/* A link that doesn't fit beside the text goes under it, not under the icon. */}
			<div className="flex min-w-0 flex-wrap items-center gap-x-1">
				<p className="min-w-0">{children}</p>
				{action}
			</div>
		</div>
	);
}
