"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ConsentBannerProps } from "./consent-banner";
import { readStoredConsent } from "./consent-store";
import { palette } from "./page-colors";
import { PartFailed, useLazyPart } from "./use-lazy-part";

const loadBanner = () => import("./consent-banner").then((m) => ({ default: m.ConsentBanner }));

/**
 * "Cookie settings" and the privacy banner behind it. The banner loads by
 * itself only when there is no current answer. It goes in #ld-consent, before
 * the page: it is fixed to the window, and `.ld-page` would place it against itself.
 */
export function ConsentLoader(props: Pick<ConsentBannerProps, "text" | "privacy" | "lang">) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const { Part, open, status, failures, preload, press, close } = useLazyPart<ConsentBannerProps>(
		loadBanner,
		buttonRef,
	);
	const [openRequests, setOpenRequests] = useState(0);

	const ask = useEffectEvent(() => {
		if (!readStoredConsent()?.current) preload();
	});
	useEffect(() => ask(), []);

	// A press that still stands when the banner is here opens its choices.
	const closeWait = useEffectEvent(close);
	const ready = !!Part && open;
	useEffect(() => {
		if (!ready) return;
		setOpenRequests((n) => n + 1);
		closeWait();
	}, [ready]);

	return (
		<>
			{/* Withdrawing or changing consent must be as easy as giving it. */}
			<button
				ref={buttonRef}
				type="button"
				onClick={press}
				onPointerEnter={preload}
				onFocus={preload}
				aria-busy={(open && !Part) || undefined}
				lang="en"
				data-ld-needs-js=""
				data-ld-print="hide"
				className="ld-consent-settings min-h-11 px-3 text-xs underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2"
				style={{ color: palette.mutedFg, outlineColor: palette.ring }}
			>
				Cookie settings
			</button>
			<span
				role="status"
				data-ld-print="hide"
				className="basis-full px-3 text-center text-small empty:absolute"
			>
				{status === "failed" && <PartFailed what="the cookie settings" failures={failures} />}
			</span>
			{Part &&
				createPortal(
					<Part {...props} openRequests={openRequests} openerRef={buttonRef} />,
					document.getElementById("ld-consent") ?? document.body,
				)}
		</>
	);
}
