import type { Metadata } from "next";

// The page reads its address while it renders, so an emailed link opens its own
// card at once instead of flashing the form.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sign in" };

export default function Layout({ children }: { children: React.ReactNode }) {
	return children;
}
