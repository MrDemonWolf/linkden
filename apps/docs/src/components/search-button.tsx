"use client";

import { useSearchContext } from "fumadocs-ui/contexts/search";
import { Search } from "lucide-react";

/** Search sends this event to the window when somebody chooses a page in it. */
export const PAGE_CHOSEN = "ld-page-chosen";

/** Opens the search dialog: as a field in the header, an icon on phones, or a full button. */
export function SearchButton({ look }: { look: "field" | "icon" | "action" }) {
	const { hotKey, setOpenSearch } = useSearchContext();
	const label = "Search the docs";
	return (
		<button
			type="button"
			data-ld-needs-js=""
			className={look === "action" ? "ld-action ld-action-primary" : `ld-search-${look}`}
			aria-label={look === "icon" ? label : undefined}
			aria-haspopup="dialog"
			onClick={(event) => {
				// Safari does not focus a clicked button, and the dialog returns the focus to it.
				event.currentTarget.focus();
				setOpenSearch(true);
			}}
		>
			{look === "action" ? null : <Search aria-hidden="true" />}
			{look === "icon" ? null : label}
			{look === "field" ? (
				<span className="ld-search-keys" aria-hidden="true">
					{hotKey.map(({ display }, index) => (
						<kbd key={index}>{display}</kbd>
					))}
				</span>
			) : null}
		</button>
	);
}
