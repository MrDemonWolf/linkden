import { DenScene, type DenSceneName } from "@linkden/ui/den-scene";
import { Montserrat, Roboto } from "next/font/google";
import type * as React from "react";
import { cn } from "@/lib/utils";
import "@linkden/ui/den-scene.css";

// The admin's two families (app/admin/layout.tsx), without the preload: the root
// 404 and error boundaries travel with the public page, which never uses them.
const heading = Montserrat({
	subsets: ["latin"],
	variable: "--font-admin-display",
	display: "swap",
	preload: false,
});
const body = Roboto({
	subsets: ["latin"],
	variable: "--font-admin-sans",
	display: "swap",
	preload: false,
});

interface BrandPageProps {
	scene: DenSceneName;
	/** The plain fact, in small type. It shares the h1 with the title. */
	label: string;
	title: string;
	/** What happened and what to do, under the title. */
	children: React.ReactNode;
	/** One to three 44px buttons or links. Mark the home link `data-home` to light up the den. */
	actions?: React.ReactNode;
	/** Small print after the actions, such as an error reference. */
	footnote?: React.ReactNode;
	/** Read the message out when the page appears without a page load. */
	announce?: boolean;
	/** Show the finished picture without its one-time movement. */
	still?: boolean;
}

/**
 * Full-page frame for the 404, root error and offline pages: a den scene, and
 * the message standing on its snow. The colours are set here because `<body>`
 * keeps the base palette outside /admin. It fetches no data, so the service
 * worker can serve it offline.
 */
export function BrandPage({
	scene,
	label,
	title,
	children,
	actions,
	footnote,
	announce = false,
	still = false,
}: BrandPageProps) {
	return (
		<main
			className={cn(
				"admin-scope @container flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground",
				// Safari on iPhone colors its own bars from a sticky element at that edge, else from `<body>`,
				// which keeps the base palette here. At this distance sticky never moves anything.
				"sticky top-[-9999px]",
				// The sky: a share of the free height, never more, so it cannot push the message down.
				"before:min-h-4 before:flex-[1_1_0px]",
				// On a phone held sideways, height is the scarce side.
				"[@media(max-height:440px)]:before:h-2 [@media(max-height:440px)]:before:min-h-0 [@media(max-height:440px)]:before:flex-none",
				heading.variable,
				body.variable,
			)}
		>
			<DenScene
				scene={scene}
				className={cn(
					// 108% on phones: the drawing's outer edges are only sky and trees.
					"h-auto w-[min(30rem,108%)] shrink-0 self-center",
					"[@media(min-height:800px)]:w-[min(40rem,108%)] [@media(max-height:600px)]:w-[min(17.5rem,100%)]",
					"[@media(min-width:1600px)_and_(min-height:1000px)]:w-[60rem]",
					// Short and narrow is a window at 400% zoom or a split screen: the way out matters more than the picture.
					// `!` because den-scene.css sets `display` outside every layer.
					"[@media(max-height:380px)_and_(max-width:480px)]:hidden!",
					still && "den-still",
				)}
			/>
			<div className="sticky bottom-[-9999px] min-h-max flex-[1.8_1_0px] bg-card px-6 pt-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] text-center [@media(max-height:600px)]:pt-3 [@media(max-height:600px)]:pb-6">
				<div role={announce ? "alert" : undefined}>
					<h1>
						<span className="block font-mono text-helper leading-snug font-medium text-muted-foreground">
							{label}
						</span>{" "}
						<span className="mt-2 block font-display text-[clamp(1.75rem,7.5cqi,2.5rem)] leading-[1.15] font-bold tracking-[-0.02em] text-balance [@media(max-height:600px)]:mt-1 [@media(max-height:600px)]:text-[1.75rem]">
							{title}
						</span>
					</h1>
					<div className="mx-auto mt-3 max-w-[44ch] text-base leading-normal text-pretty text-muted-foreground [@media(max-height:440px)]:mt-2 [@media(max-height:440px)]:max-w-none">
						{children}
					</div>
				</div>
				{actions ? (
					<div
						className={cn(
							"mt-6 flex flex-wrap justify-center gap-3 [@media(max-height:600px)]:mt-4 [@media(max-height:380px)_and_(max-width:480px)]:mt-3",
							// With enlarged text a label may wrap instead of running out of a narrow window.
							"[&>:is(a,button)]:h-auto [&>:is(a,button)]:min-h-(--control-height-large) [&>:is(a,button)]:max-w-full [&>:is(a,button)]:shrink [&>:is(a,button)]:py-2 [&>:is(a,button)]:whitespace-normal",
						)}
					>
						{actions}
					</div>
				) : null}
				{footnote ? <div className="mt-6 text-muted-foreground">{footnote}</div> : null}
			</div>
		</main>
	);
}
