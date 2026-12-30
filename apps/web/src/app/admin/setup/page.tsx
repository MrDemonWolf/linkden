"use client";

export const dynamic = "force-dynamic";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readSession } from "@/app/admin/login/session";
import { AuthFrame, AuthView, WIDE_BUTTON } from "@/components/admin/auth-form";
import { LoadingRegion } from "@/components/admin/skeleton-rows";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { isLocalDevelopmentUrl } from "@/lib/local-development";
import { trpc } from "@/utils/trpc";
import { clearProgress, loadProgress, type SetupProgress, saveProgress } from "./progress";
import { AccountStep } from "./steps/account-step";
import { FinishStep } from "./steps/finish-step";
import { LookStep } from "./steps/look-step";
import { PageStep } from "./steps/page-step";

// First-run setup: Account, Your page, Look, then a finish screen.
//
// Step 1 opens only while there is no account; the server then refuses every other
// sign-up. Later steps need that account's session, so a refresh, or signing in
// again, comes back to the step that `progress.ts` stored.

type Screen = "checking" | "unreachable" | 1 | 2 | 3 | "finish";

/**
 * Development only (`?test=true`): the account form comes filled in. The check is
 * inlined at build time, so production bundles drop it. A shared link must never
 * create the only account with a known password.
 */
function testAccount() {
	return process.env.NODE_ENV === "development" &&
		isLocalDevelopmentUrl(window.location.href) &&
		new URLSearchParams(window.location.search).get("test") === "true"
		? { email: "dev@linkden.local", password: "password123" }
		: undefined;
}

function SetupSkeleton() {
	return (
		<LoadingRegion label="Checking your setup…">
			<div className="flex flex-col gap-6">
				<div className="flex flex-col gap-2">
					<Skeleton className="h-4 w-28" />
					<Skeleton className="h-8 w-3/4" />
					<Skeleton className="h-4 w-full" />
				</div>
				{["first", "second", "third"].map((field) => (
					<div key={field} className="flex flex-col gap-2">
						<Skeleton className="h-4 w-20" />
						<Skeleton className="h-11 w-full" />
					</div>
				))}
				<Skeleton className="h-11 w-full" />
			</div>
		</LoadingRegion>
	);
}

export default function SetupPage() {
	const router = useRouter();
	const client = useQueryClient();
	const [screen, setScreen] = useState<Screen>("checking");
	/** Goes up with each "Try again". */
	const [attempt, setAttempt] = useState(0);
	const [isChecking, setIsChecking] = useState(true);
	const [progress, setProgress] = useState<SetupProgress | null>(null);
	/** The newest values, for two changes in one event. */
	const latest = useRef<SetupProgress | null>(null);
	const [isLinkSaved, setIsLinkSaved] = useState(false);
	/** Step 2 holds text that was typed and not saved. In memory only. */
	const [hasUnsavedPage, setHasUnsavedPage] = useState(false);
	const [prefill, setPrefill] = useState<ReturnType<typeof testAccount>>();

	const { data: setup } = useQuery({
		...trpc.public.getSetupStatus.queryOptions(),
		meta: { skipErrorToast: true },
	});

	/** Stores first, then shows, so a refresh never lands behind the screen. */
	const change = (values: Partial<SetupProgress>) => {
		const next = { ...(latest.current ?? loadProgress()), ...values };
		latest.current = next;
		saveProgress(next);
		setProgress(next);
	};
	const goTo = (step: 2 | 3) => {
		change({ step });
		setScreen(step);
	};
	const finish = () => {
		clearProgress();
		setScreen("finish");
	};

	const enter = useEffectEvent(async (isStale: () => boolean) => {
		setIsChecking(true);
		try {
			const { hasUsers } = await client.fetchQuery({
				...trpc.public.hasUsers.queryOptions(),
				staleTime: 0,
				meta: { skipErrorToast: true },
			});
			const session = hasUsers ? await readSession() : "out";
			if (isStale()) return;
			const stored = loadProgress();
			if (!hasUsers) {
				// Left over from an earlier database: the words are still useful, the rest is not.
				const test = testAccount();
				setPrefill(test);
				change({
					...stored,
					name: stored.name || (test ? "Dev User" : ""),
					step: null,
					linkId: null,
				});
				setScreen(1);
				return;
			}
			if (session === "unknown") throw new Error("Session not known");
			if (session === "in" && stored.step) {
				latest.current = stored;
				setProgress(stored);
				setHasUnsavedPage(
					stored.step === 2 &&
						Boolean(
							stored.bio ||
								stored.linkTitle ||
								stored.linkUrl ||
								stored.displayName !== stored.name,
						),
				);
				setScreen(stored.step);
				return;
			}
			// The skeleton stays until the next page is there.
			if (session === "in") router.replace("/admin/links");
			else router.replace(stored.step ? "/admin/login?from=/admin/setup" : "/admin/login");
		} catch {
			if (!isStale()) setScreen("unreachable");
		} finally {
			if (!isStale()) setIsChecking(false);
		}
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` checks again
	useEffect(() => {
		let isGone = false;
		void enter(() => isGone);
		return () => {
			isGone = true;
		};
	}, [attempt]);

	// Browser Back on the last step goes to the step before it. From step 2 it leaves
	// setup: the account exists already.
	useBackToClose(screen === 3, () => goTo(2));

	const content = () => {
		if (screen === "unreachable") {
			return (
				<AuthView
					title="Can't reach the server"
					description="Setup needs the server. Check that it's running, then try again."
					focus="heading"
				>
					<Button
						size="lg"
						className={WIDE_BUTTON}
						loading={isChecking}
						loadingText="Checking…"
						onClick={() => setAttempt((count) => count + 1)}
					>
						Try again
					</Button>
				</AuthView>
			);
		}
		if (screen === "checking" || !progress) return <SetupSkeleton />;
		if (screen === 1) {
			return (
				<AccountStep
					name={progress.name}
					onNameChange={(name) => change({ name })}
					prefill={prefill}
					onCreated={(name) => {
						change({ name, displayName: name });
						goTo(2);
					}}
				/>
			);
		}
		if (screen === 2) {
			return (
				<PageStep
					progress={progress}
					onChange={change}
					onUnsavedChange={setHasUnsavedPage}
					isLinkSaved={isLinkSaved}
					onLinkSaved={setIsLinkSaved}
					onDone={() => goTo(3)}
				/>
			);
		}
		if (screen === 3) {
			return (
				<LookStep
					hasUnsavedPage={hasUnsavedPage}
					preset={progress.themePreset}
					onPresetChange={(themePreset) => change({ themePreset })}
					onBack={() => goTo(2)}
					onDone={finish}
				/>
			);
		}
		return <FinishStep />;
	};

	return (
		<AuthFrame width={screen === 3 ? "wide" : "narrow"} logoUrl={setup?.branding.logoUrl ?? null}>
			{content()}
		</AuthFrame>
	);
}
