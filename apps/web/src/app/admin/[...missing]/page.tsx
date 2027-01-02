import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Page not found" };

/** Any editor address no other route has, so `not-found.tsx` shows inside the editor. */
export default function MissingAdminPage() {
	notFound();
}
