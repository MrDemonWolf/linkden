import { safeHttpUrl } from "@/lib/safe-url";
import { PrivacyButton } from "./privacy-button";

/**
 * Where the site's privacy policy lives: a link (url mode), or text (text
 * mode), which the page prints once in #ld-privacy-text and a dialog shows.
 * public.getPage only sends the field for the active mode.
 */
export type PrivacyNotice = { kind: "url"; url: string } | { kind: "text" };

/** A link wins over text; null when the admin published neither. */
export function resolvePrivacyNotice(
	url: string | null | undefined,
	text: string | null | undefined,
): PrivacyNotice | null {
	const href = safeHttpUrl(url);
	if (href) return { kind: "url", url: href };
	if (text?.trim()) return { kind: "text" };
	return null;
}

interface PrivacyNoticeLinkProps {
	notice: PrivacyNotice;
	children: React.ReactNode;
	className?: string;
	style?: React.CSSProperties;
	isPreview?: boolean;
}

/** "Privacy Policy" as a link, or a button opening the policy text. */
export function PrivacyNoticeLink({
	notice,
	children,
	className,
	style,
	isPreview,
}: PrivacyNoticeLinkProps) {
	return notice.kind === "url" ? (
		<a
			href={notice.url}
			target="_blank"
			rel="noopener noreferrer"
			lang="en"
			className={className}
			style={style}
		>
			{/* Its own box: beside a flex item the printed address would lose its space. */}
			<span data-ld-print-url={notice.url}>{children}</span>
			<span className="sr-only"> (opens in new tab)</span>
		</a>
	) : (
		<PrivacyButton className={className} style={style} isPreview={isPreview}>
			{children}
		</PrivacyButton>
	);
}
