import type { Metadata } from "next";
import { BrandPage } from "@/components/brand-page";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = {
	title: "Can't reach this page",
	robots: { index: false, follow: false },
};

// The service worker precaches this route and serves it when a navigation fails,
// so it must render without fetching anything. The navigation also fails when
// only this site is down, so the words never claim that the reader is offline.
export default function OfflinePage() {
	return (
		<BrandPage
			scene="line-down"
			label="No connection to this site"
			title="Can't reach this page"
			actions={<RetryButton />}
		>
			<p>
				Check your <span className="whitespace-nowrap">Wi-Fi</span> or mobile data, then try again.
				If other sites open, this one may be down for now.
			</p>
		</BrandPage>
	);
}
