"use client";

import { useId, useRef, useState } from "react";
import { glassStyle } from "./page-colors";
import { ShareIcon } from "./page-icons";
import type { ShareMenuProps } from "./share-menu";
import { PartFailed, useLazyPart } from "./use-lazy-part";

const loadMenu = () => import("./share-menu").then((m) => ({ default: m.ShareMenu }));

/** 44px glass circle in the page controls. The menu, its dialogs and toasts load on use. */
export function ShareButton({ title }: { title: string }) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const buttonId = useId();
	const { Part, open, status, failures, preload, press, close } = useLazyPart<ShareMenuProps>(
		loadMenu,
		buttonRef,
	);
	const [focus, setFocus] = useState<ShareMenuProps["focus"]>(null);
	const isOpen = !!Part && open;
	const pressFor = (target: ShareMenuProps["focus"]) => {
		// While the menu loads, the first press decides where focus goes.
		if (open && !Part) return;
		setFocus(target);
		press();
	};

	return (
		<>
			<button
				ref={buttonRef}
				id={buttonId}
				type="button"
				aria-label="Share this page"
				aria-haspopup="menu"
				aria-expanded={isOpen}
				aria-busy={(open && !Part) || undefined}
				data-ld-needs-js=""
				onPointerEnter={preload}
				onFocus={preload}
				// A keyboard press has no click count: it lands on the first item.
				onClick={(e) => (isOpen ? close() : pressFor(e.detail === 0 ? "first" : null))}
				onKeyDown={(e) => {
					if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
					e.preventDefault();
					pressFor(e.key === "ArrowUp" ? "last" : "first");
				}}
				className="inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
				style={glassStyle()}
			>
				<ShareIcon className="h-5 w-5" />
			</button>
			<span role="status" className="order-last basis-full text-end text-small empty:absolute">
				{status === "failed" && <PartFailed what="the share menu" failures={failures} />}
			</span>
			{Part && (
				<Part title={title} open={open} focus={focus} onClose={close} buttonRef={buttonRef} />
			)}
		</>
	);
}
