"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AuthFrame, AuthView, authErrorMessage, WIDE_BUTTON } from "@/components/admin/auth-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { authClient } from "@/lib/auth-client";
import { isLocalDevelopmentUrl } from "@/lib/local-development";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";
import { CodeView } from "./code-view";
import { BackToSignIn, CheckEmailView, EmailRequestView } from "./email-views";
import { clearForgot, clearLanding, LANDING_TEXT, readLanding } from "./landing";
import { LegalLinks } from "./legal-links";
import { type Credentials, PasswordView } from "./password-view";
import { openEditor, postLoginTarget, safeAdminRedirect } from "./redirect";
import { ResetCommand } from "./reset-command";
import { readSession } from "./session";

const LOGIN = "/admin/login";
const SEND_FAILED = "Couldn't send the link. Try again.";

type View =
	| { name: "password"; notice?: string }
	| { name: "needs-password" }
	| { name: "landing"; landing: keyof typeof LANDING_TEXT }
	| { name: "code" }
	| { name: "forgot" }
	| { name: "link" }
	| { name: "sent"; kind: "sign-in" | "reset"; email: string }
	| { name: "signing-in" }
	/** Opened from "You're signed out" in another tab (`?tab=1`). */
	| { name: "signed-in" };

function firstView(search: URLSearchParams): View {
	const landing = readLanding(search);
	if (landing === "needs-password") return { name: "needs-password" };
	if (landing) return { name: "landing", landing };
	return { name: search.get("forgot") === "1" ? "forgot" : "password" };
}

async function askForSignInLink(email: string): Promise<string | null> {
	const fromTab = new URLSearchParams(window.location.search).get("tab") === "1";
	const target = fromTab ? `${LOGIN}?tab=1` : postLoginTarget();
	// A link that fails comes back here and still knows where the person was going.
	// Encoded twice: Better Auth decodes this address again when the link is opened,
	// and refuses the link if that shows a second "?", as in an Inbox message's address.
	const from = encodeURIComponent(encodeURIComponent(target));
	const { error } = await authClient.signIn.magicLink({
		email,
		callbackURL: target,
		errorCallbackURL: fromTab ? target : target === "/admin" ? LOGIN : `${LOGIN}?from=${from}`,
	});
	return error ? authErrorMessage(error, SEND_FAILED) : null;
}

async function askForReset(email: string): Promise<string | null> {
	const { error } = await authClient.requestPasswordReset({
		email,
		redirectTo: `${window.location.origin}/admin/reset-password`,
	});
	return error ? authErrorMessage(error, SEND_FAILED) : null;
}

export default function AdminLoginPage() {
	const router = useRouter();
	const client = useQueryClient();
	const search = useSearchParams();
	const [view, setView] = useState<View>(() => firstView(new URLSearchParams(search)));
	/** False until one screen has replaced another. */
	const [hasMoved, setHasMoved] = useState(false);
	/** Null while the server has not said. */
	const [session, setSession] = useState<"in" | "out" | "unknown" | null>(null);
	const [credentials, setCredentials] = useState<Credentials>({
		email: "",
		password: "",
		rememberMe: true,
	});
	const [trustDevice, setTrustDevice] = useState(false);
	const [canDevLogin, setCanDevLogin] = useState(false);

	const { data: setup, isPending: isSetupPending } = useQuery(
		trpc.public.getSetupStatus.queryOptions(),
	);
	const { data: users } = useQuery(trpc.public.hasUsers.queryOptions());
	const siteName = setup?.branding.siteName || "LinkDen";
	// Without it the API answers a request for a link and quietly sends nothing.
	const canEmail = setup?.emailConfigured !== false;
	const canEmailLink = setup?.magicLinkEnabled === true && canEmail;
	const focus = hasMoved ? "step" : "load";
	const target = safeAdminRedirect(search.get("from"));
	const wantsPage = target !== "/admin";

	const go = (next: View) => {
		if (next.name !== "forgot") clearForgot();
		setHasMoved(true);
		setView(next);
	};
	const changeCredentials = (change: Partial<Credentials>) =>
		setCredentials((current) => ({ ...current, ...change }));

	const finish = () => {
		if (new URLSearchParams(window.location.search).get("tab") === "1") {
			go({ name: "signed-in" });
			return;
		}
		go({ name: "signing-in" });
		openEditor(postLoginTarget());
	};
	const showPassword = (notice?: string) => {
		setCredentials((current) => ({ ...current, password: "" }));
		// Someone who is signed in already has nothing to do on that form.
		if (session === "in" && !notice) finish();
		else go({ name: "password", notice });
	};

	/** An email form waits for its answer, which opens the next screen. */
	const isAsking = useRef(false);
	// Not the code step: it ends in a full load that replaces this page, and an entry of its
	// own would stay behind the editor.
	useBackToClose(
		hasMoved && session !== "in" && ["forgot", "link", "sent"].includes(view.name),
		() => {
			if (isAsking.current) return false;
			showPassword();
		},
	);

	// Someone who is signed in goes on at once, unless this screen has something to
	// say or they came to set a new password.
	const onSession = useEffectEvent((answer: "in" | "out" | "unknown") => {
		setSession(answer);
		if (answer === "in" && view.name === "password") finish();
	});
	useEffect(() => {
		clearLanding();
		setCanDevLogin(
			process.env.NEXT_PUBLIC_DEV_LOGIN === "true" && isLocalDevelopmentUrl(window.location.href),
		);
		let isGone = false;
		void readSession().then((answer) => {
			if (!isGone) onSession(answer);
		});
		return () => {
			isGone = true;
		};
	}, []);

	// No account yet: this LinkDen still has to be set up.
	const needsSetup = users?.hasUsers === false;
	useEffect(() => {
		if (needsSetup) router.replace("/admin/setup");
	}, [needsSetup, router]);

	const passwordForm = (words: {
		title?: string;
		description: string;
		focus: "load" | "step" | "heading";
		notice?: string;
		canEmailLink: boolean;
	}) => (
		<PasswordView
			{...words}
			credentials={credentials}
			onChange={changeCredentials}
			canDevLogin={canDevLogin}
			onSignedIn={finish}
			onCodeNeeded={() => {
				changeCredentials({ password: "" });
				go({ name: "code" });
			}}
			onForgot={() => go({ name: "forgot" })}
			requestLink={async (email) => {
				const failure = await askForSignInLink(email);
				if (!failure) go({ name: "sent", kind: "sign-in", email });
				return failure;
			}}
		/>
	);

	const screen = () => {
		switch (view.name) {
			case "password":
				return passwordForm({
					description:
						target === "/admin/setup"
							? "You're signed out. Sign in to go on with setup."
							: wantsPage
								? "You're signed out. Sign in to open the page you asked for."
								: `The editor for ${siteName}`,
					// Why sign-in opened is said with the heading.
					focus: wantsPage && !hasMoved ? "heading" : focus,
					notice: view.notice,
					canEmailLink,
				});
			case "needs-password":
				return passwordForm({
					title: "Enter your password",
					description: "Two-factor sign-in is on, so an email link can't sign you in.",
					focus: "heading",
					canEmailLink: false,
				});
			case "landing": {
				const { title, text } = LANDING_TEXT[view.landing];
				return (
					<AuthView title={title} description={text} focus="heading">
						{view.landing !== "link-failed" ? (
							session === "in" ? (
								<a
									href="/admin/settings"
									className={cn(buttonVariants({ size: "lg" }), WIDE_BUTTON)}
								>
									Go to Account
								</a>
							) : (
								<Button
									type="button"
									size="lg"
									className={WIDE_BUTTON}
									loading={session === null}
									loadingText="Checking…"
									onClick={() => showPassword()}
								>
									Sign in
								</Button>
							)
						) : canEmailLink || isSetupPending ? (
							<div className="flex flex-col gap-3">
								<Button
									type="button"
									size="lg"
									className={WIDE_BUTTON}
									loading={isSetupPending}
									loadingText="Checking…"
									onClick={() => go({ name: "link" })}
								>
									Email me a new link
								</Button>
								<Button
									type="button"
									variant="link"
									className="h-auto min-h-(--control-height) w-full whitespace-normal"
									onClick={() => showPassword()}
								>
									Use your password
								</Button>
							</div>
						) : (
							<Button
								type="button"
								size="lg"
								className={WIDE_BUTTON}
								onClick={() => showPassword()}
							>
								Use your password
							</Button>
						)}
					</AuthView>
				);
			}
			case "code":
				return (
					<CodeView
						trustDevice={trustDevice}
						onTrustDeviceChange={setTrustDevice}
						onSignedIn={finish}
						onStartOver={showPassword}
					/>
				);
			case "forgot":
				if (!canEmail) {
					return (
						<AuthView
							title="Email isn't set up"
							description="LinkDen can't email you a link. In your LinkDen folder, run this command with your sign-in email:"
							focus="heading"
						>
							<div className="-mt-6 text-ui text-muted-foreground">
								<ResetCommand />
							</div>
							<BackToSignIn onClick={() => showPassword()} />
						</AuthView>
					);
				}
				return (
					<EmailRequestView
						title="Reset your password"
						description="Get a link by email to set a new one."
						submit="Send reset link"
						focus={focus}
						email={credentials.email}
						onEmailChange={(email) => changeCredentials({ email })}
						request={async (email) => {
							isAsking.current = true;
							try {
								// Without email the API says yes and sends nothing, so ask first. The
								// answer also swaps this form for the "Email isn't set up" card.
								const status =
									setup ??
									(await client.fetchQuery({
										...trpc.public.getSetupStatus.queryOptions(),
										meta: { skipErrorToast: true },
									}));
								if (status.emailConfigured === false) return null;
								const failure = await askForReset(email);
								if (!failure) go({ name: "sent", kind: "reset", email });
								return failure;
							} finally {
								isAsking.current = false;
							}
						}}
						onBack={() => showPassword()}
					/>
				);
			case "link":
				return (
					<EmailRequestView
						title="Get a sign-in link"
						description="Get a link by email that signs you in. It works once, for 10 minutes."
						submit="Email me a sign-in link"
						focus={focus}
						email={credentials.email}
						onEmailChange={(email) => changeCredentials({ email })}
						request={async (email) => {
							isAsking.current = true;
							try {
								const failure = await askForSignInLink(email);
								if (!failure) go({ name: "sent", kind: "sign-in", email });
								return failure;
							} finally {
								isAsking.current = false;
							}
						}}
						onBack={() => showPassword()}
					/>
				);
			case "sent":
				return (
					<CheckEmailView
						email={view.email}
						kind={view.kind}
						request={view.kind === "sign-in" ? askForSignInLink : askForReset}
						onBack={() => showPassword()}
					/>
				);
			case "signing-in":
				return (
					<AuthView
						title="Sign in"
						description={
							<span className="inline-flex items-center gap-2">
								<Spinner />
								Signing you in…
							</span>
						}
						focus="heading"
					/>
				);
			case "signed-in":
				return (
					<AuthView
						title="You're signed in"
						description="Go back to your other tab. Your changes are still there."
						focus="heading"
					>
						<a
							href="/admin"
							className={cn(buttonVariants({ variant: "outline", size: "lg" }), WIDE_BUTTON)}
						>
							Open the editor here
						</a>
					</AuthView>
				);
		}
	};

	return (
		<AuthFrame
			logoUrl={setup?.branding.logoUrl ?? null}
			footer={<LegalLinks branding={setup?.branding} />}
		>
			{/* A new screen, not the last one with other words: focus moves to it. */}
			<div key={view.name === "forgot" && !canEmail ? "no-email" : view.name}>{screen()}</div>
		</AuthFrame>
	);
}
