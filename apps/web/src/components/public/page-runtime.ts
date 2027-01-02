import type { ContactAction } from "@/lib/public-contact";

/** What differs between the live page and the static page. */
export interface PageRuntime {
	/** Where the contact form sends; null when nothing takes messages. */
	contact: ContactAction | null;
	/** Address of the contact card file, for one block or for the page. */
	vcardHref: (blockId?: string) => string | undefined;
}
