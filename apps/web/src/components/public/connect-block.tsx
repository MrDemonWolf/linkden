import type { ContactAction } from "@/lib/public-contact";
import { ActionButtonLabel, actionButtonProps } from "./action-button";
import type { ContactFormProps } from "./contact-form-layout";
import { ContactFormLoader } from "./contact-form-loader";
import { ContactFormPlaceholder } from "./contact-form-placeholder";
import { palette } from "./page-colors";
import { english, ownerWords, ownWords } from "./page-direction";
import type { InkFor } from "./page-palette";
import type { PrivacyNotice } from "./privacy-notice";

interface ConnectBlockProps {
	block: {
		id: string;
		title: string | null;
	};
	config: Record<string, unknown>;
	/** Heading level of a form on the page (headingLevels). */
	level?: number;
	inkFor?: InkFor;
	isPreview?: boolean;
	/** Where the form sends (PageRuntime.contact). */
	action: ContactAction | null;
	privacyNotice?: PrivacyNotice | null;
	captchaProvider?: string;
	captchaSiteKey?: string | null;
}

const TITLE = "Contact me";

export function ConnectBlock({ block, config, level = 2, inkFor, ...rest }: ConnectBlockProps) {
	const own = ownWords(block.title);
	const form: ContactFormProps = { ...rest, blockId: block.id, blockTitle: own || null, config };
	const title = own || TITLE;
	const Heading = `h${level}` as "h2";
	const withoutJs = (
		<noscript>
			<p className="text-center text-small" {...english}>
				Writing a message needs JavaScript. Turn it on in your browser, then load this page again.
			</p>
		</noscript>
	);

	if (config.displayMode === "inline")
		return (
			<div className="ld-connect-block ld-contact-block" data-ld-print="hide">
				<div
					className="rounded-2xl border p-[min(1.25rem,6.25vw)] [--ld-form-side:calc(min(1.25rem,6.25vw)+1px+min(1rem,5vw))] backdrop-blur-xl"
					style={{
						backgroundColor: palette.formCard,
						color: palette.cardFg,
						borderColor: palette.border,
						transition: "background-color 0.5s ease, color 0.5s ease, border-color 0.5s ease",
					}}
				>
					<Heading
						className="mb-4 text-base font-semibold text-center"
						{...ownerWords(block.title, TITLE)}
					/>
					<ContactFormLoader mode="inline" title={title} {...form}>
						<ContactFormPlaceholder {...form} />
					</ContactFormLoader>
					{withoutJs}
				</div>
			</div>
		);

	const button = actionButtonProps(config, inkFor);
	return (
		<div className="ld-connect-block ld-contact-block" data-ld-print="hide">
			<ContactFormLoader
				mode="dialog"
				title={title}
				buttonClassName={button.className}
				buttonStyle={button.style}
				{...form}
			>
				<ActionButtonLabel config={config}>
					<span {...ownerWords(config.buttonText, TITLE)} />
				</ActionButtonLabel>
			</ContactFormLoader>
			{withoutJs}
		</div>
	);
}
