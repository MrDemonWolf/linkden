"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { GitHubLink } from "../github-link";
import { SearchButton } from "../search-button";
import { ThemeSwitch } from "../theme-switch";

const links = [
	["Why LinkDen", "/#features"],
	["Themes", "/#themes"],
	["Self-hosting", "/#self-hosting"],
	["Docs", "/docs"],
] as const;

const MENU_ID = "ld-menu";

/** Header of the landing page and the 404 page. Below 64rem the rest moves into a menu. */
export function SiteHeader({ brand }: { brand: ReactNode }) {
	const [open, setOpen] = useState(false);
	const header = useRef<HTMLElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const close = () => setOpen(false);

	useEffect(() => {
		if (!open) return;
		const wide = window.matchMedia("(min-width: 64rem)");
		const onKey = (event: KeyboardEvent) => {
			// Escape closes only the top layer. The search dialog has used the key by now, and a plain
			// dialog still shows as open here.
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (document.querySelector("dialog[open]")) return;
			setOpen(false);
			trigger.current?.focus();
		};
		// Also closes when Tab leaves the header, so the menu never covers the focused link.
		const onLeave = (event: Event) => {
			// Search opens above the menu, and closing it returns the focus to the link that had it. This
			// looks for the dialog, not at the target, because its backdrop is outside the dialog.
			if (document.querySelector('dialog[open], [role="dialog"]')) return;
			if (!header.current?.contains(event.target as Node)) setOpen(false);
		};
		const onWide = () => setOpen(false);
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onLeave);
		document.addEventListener("focusin", onLeave);
		wide.addEventListener("change", onWide);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onLeave);
			document.removeEventListener("focusin", onLeave);
			wide.removeEventListener("change", onWide);
		};
	}, [open]);

	return (
		<header id="nd-nav" ref={header} className="ld-header">
			<nav aria-label="Main">
				<div className="ld-header-bar">
					<Link href="/" className="ld-brand" onClick={close}>
						{brand}
					</Link>
					<ul className="ld-header-links">
						{links.map(([text, href]) => (
							<li key={href}>
								<Link href={href}>{text}</Link>
							</li>
						))}
					</ul>
					<div className="ld-header-tools">
						<SearchButton look="field" />
						<ThemeSwitch />
						<GitHubLink />
						<Link href="/docs/self-hosting/deploy" className="ld-header-action">
							Deploy your page
						</Link>
					</div>
					<div className="ld-header-phone">
						<SearchButton look="icon" />
						<noscript>
							<span className="ld-docs-links">
								<Link href="/docs">Docs</Link>
							</span>
						</noscript>
						<button
							ref={trigger}
							data-ld-needs-js=""
							type="button"
							className="ld-icon-button"
							aria-label={open ? "Close menu" : "Open menu"}
							aria-expanded={open}
							aria-controls={open ? MENU_ID : undefined}
							onClick={() => setOpen(!open)}
						>
							{open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
						</button>
					</div>
				</div>
				{open ? (
					<div id={MENU_ID} className="ld-menu">
						<ul>
							<li>
								<Link href="/docs/self-hosting/deploy" className="ld-menu-action" onClick={close}>
									Deploy your page
								</Link>
							</li>
							{links.map(([text, href]) => (
								<li key={href}>
									<Link href={href} onClick={close}>
										{text}
									</Link>
								</li>
							))}
							<li>
								<GitHubLink label />
							</li>
						</ul>
						<ThemeSwitch />
					</div>
				) : null}
			</nav>
		</header>
	);
}
