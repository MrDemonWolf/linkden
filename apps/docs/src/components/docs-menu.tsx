"use client";

import type { Node } from "fumadocs-core/page-tree";
import { useSidebar } from "fumadocs-ui/components/sidebar/base";
import { useTreeContext } from "fumadocs-ui/contexts/tree";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentProps, useEffect, useRef } from "react";
import { PAGE_CHOSEN, SearchButton } from "./search-button";

const TRIGGER_ID = "ld-docs-menu";
const DRAWER_ID = "nd-sidebar-mobile";

/** The links beside the search field. Every page under /docs is Docs, except the changelog. */
export function DocsLinks() {
	const pathname = usePathname();
	const changelog = pathname === "/docs/changelog";
	return (
		<nav aria-label="Main" className="ld-docs-links">
			<Link href="/docs" aria-current={changelog ? undefined : "true"}>
				Docs
			</Link>
			<Link href="/docs/changelog" aria-current={changelog ? "page" : undefined}>
				Changelog
			</Link>
		</nav>
	);
}

/** Search and menu buttons of the docs header on phones. */
export function DocsPhoneTools() {
	const { open, setOpen } = useSidebar();
	return (
		<>
			<SearchButton look="icon" />
			<noscript>
				<span className="ld-docs-links">
					<Link href="/docs">Docs</Link>
				</span>
			</noscript>
			<button
				id={TRIGGER_ID}
				data-ld-needs-js=""
				type="button"
				className="ld-icon-button"
				aria-label={open ? "Close menu" : "Open menu"}
				aria-expanded={open}
				aria-controls={open ? DRAWER_ID : undefined}
				onClick={() => setOpen(!open)}
			>
				<Menu aria-hidden="true" />
			</button>
		</>
	);
}

/** Top of the phone menu. While it is open, the page behind it can't be reached. */
function DrawerTop() {
	const { open, setOpen } = useSidebar();
	const closeButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (!open) return;
		const drawer = document.getElementById(DRAWER_ID);
		const behind = [
			...document.querySelectorAll<HTMLElement>(
				".ld-skip, #nd-subnav, #nd-page, [data-toc-popover], footer",
			),
		].filter((element) => !drawer?.contains(element));
		for (const element of behind) element.inert = true;
		// Fumadocs shows the drawer one step after it adds it, with reduced motion one more frame later,
		// and a hidden button takes no focus. So this tries on each frame until the drawer has the focus.
		let frame = requestAnimationFrame(function focusClose() {
			if (drawer?.contains(document.activeElement)) return;
			closeButton.current?.focus();
			frame = requestAnimationFrame(focusClose);
		});
		const onKey = (event: KeyboardEvent) => {
			// Escape closes only the top layer. The search dialog has used the key by now, and a plain
			// dialog still shows as open here.
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (!document.querySelector("dialog[open]")) setOpen(false);
		};
		// Fumadocs closes the menu only when the path changes. Choosing this page again, or a heading on
		// it, does not change the path.
		const onChosen = () => setOpen(false);
		// On the document, so the link handles the click before the menu goes away.
		const onClick = (event: MouseEvent) => {
			const link = event.target instanceof Element ? event.target.closest("a") : null;
			if (!link || !drawer?.contains(link)) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			if (link.origin === location.origin && link.pathname === location.pathname) setOpen(false);
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("click", onClick);
		window.addEventListener(PAGE_CHOSEN, onChosen);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("click", onClick);
			window.removeEventListener(PAGE_CHOSEN, onChosen);
			for (const element of behind) element.inert = false;
			// After choosing a page, the browser puts the focus on the new page instead.
			const active = document.activeElement;
			if (active === document.body || drawer?.contains(active))
				document.getElementById(TRIGGER_ID)?.focus();
		};
	}, [open, setOpen]);
	return (
		<div className="ld-drawer-top">
			<button
				ref={closeButton}
				type="button"
				className="ld-icon-button"
				aria-label="Close menu"
				onClick={() => setOpen(false)}
			>
				<X aria-hidden="true" />
			</button>
		</div>
	);
}

/** Fumadocs puts this above the page list, in the column and in the phone menu. */
export function DocsSidebarTop(_: ComponentProps<"div">) {
	return useSidebar().mode === "drawer" ? <DrawerTop /> : <PlainPageList />;
}

/** Without JavaScript the folders of the page list can't open, so every page is listed instead. */
function PlainPageList() {
	const { root } = useTreeContext();
	return (
		<noscript className="min-h-0 w-full flex-1 overflow-y-auto p-4 text-sm">
			<PlainPages nodes={root.children} />
		</noscript>
	);
}

function PlainPages({ nodes }: { nodes: Node[] }) {
	const pathname = usePathname();
	return (
		<ul>
			{nodes.map((node, index) => (
				<li key={node.$id ?? index}>
					{node.type === "page" ? (
						<Link
							href={node.url}
							data-active={node.url === pathname}
							aria-current={node.url === pathname ? "page" : undefined}
							className="flex items-center px-2 py-1.5"
						>
							{node.name}
						</Link>
					) : (
						<p className="mt-4 px-2 font-medium">{node.name}</p>
					)}
					{node.type === "folder" && <PlainPages nodes={node.children} />}
				</li>
			))}
		</ul>
	);
}
