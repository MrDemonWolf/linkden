import type { ReactNode } from "react";
import { liveCustomCss, previewCustomCss } from "@/lib/custom-css";
import { safeImageSrc } from "@/lib/safe-url";
import { cn } from "@/lib/utils";
import { Avatar } from "./avatar";
import { ConnectBlock } from "./connect-block";
import { ConsentLoader } from "./consent-loader";
import { consentOffered } from "./consent-store";
import { DividerBlock } from "./divider-block";
import { EmbedBlock, showsEmbedTitle } from "./embed-block";
import { FooterActions } from "./footer-actions";
import { HeaderBlock } from "./header-block";
import { ImageBlock } from "./image-block";
import { LinkBlock } from "./link-block";
import { LocationBlock } from "./location-block";
import { palette } from "./page-colors";
import type { PageData, RenderIcon } from "./page-data";
import { english, ownWords, pageLanguage } from "./page-direction";
import type { InkFor, PageCover } from "./page-palette";
import type { PageRuntime } from "./page-runtime";
import { PrivacyNoticeLink, resolvePrivacyNotice } from "./privacy-notice";
import { ProfileSocialIcons } from "./profile-social-icons";
import { ShaderBanner } from "./shader-banner";
import { TextBlock } from "./text-block";
import { VCardBlock } from "./vcard-block";
import { WhitelabelFooter } from "./whitelabel-footer";

interface PageContentProps
	extends Pick<PageData, "profile" | "blocks" | "socialNetworks" | "settings"> {
	/** Finished `fill` for each social network's slug (page-palette.ts). */
	iconFills: Record<string, string>;
	/** The chosen banner; null for none, a picture or an unknown id. */
	cover: PageCover | null;
	/** Checks a block's own text color against what it stands on (page-palette.ts). */
	inkFor?: InkFor;
	/** Live page controls (Admin, Share, color mode); absent in the admin preview. */
	toolbar?: ReactNode;
	isPreview?: boolean;
	/** Not needed in the preview: it sends and downloads nothing. */
	runtime?: PageRuntime;
	/** Editor preview only: draws an icon that has no resolved glyph. */
	renderIcon?: RenderIcon;
	/** Editor preview only: origins the custom CSS may load assets from. */
	assetOrigins?: Set<string>;
}

/**
 * Whether a stored setting has a type its block can draw. Older rows may hold
 * anything: an object would stop the whole page, and a color that is not
 * #RRGGBB could add styles of its own. Older words and numbers stay.
 */
function usable(key: string, value: unknown): boolean {
	if (key === "customBgColor" || key === "customTextColor")
		return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
	if (key === "coordinates") {
		const { lat, lng } = (value ?? {}) as { lat?: unknown; lng?: unknown };
		return Number.isFinite(lat) && Number.isFinite(lng);
	}
	return typeof value !== "object";
}

/** A block's usable settings; {} for anything that isn't a plain JSON object. */
function parseConfig(config: string | null): Record<string, unknown> {
	if (!config) return {};
	try {
		const v: unknown = JSON.parse(config);
		if (!v || typeof v !== "object" || Array.isArray(v)) return {};
		return Object.fromEntries(Object.entries(v).filter(([key, value]) => usable(key, value)));
	} catch {
		return {};
	}
}

type Block = PageContentProps["blocks"][number];

interface Section {
	header: Block | null;
	blocks: Block[];
	/** Entrance index of the section's first element (header or block), page-wide. */
	start: number;
}

/**
 * A header starts a section. Every block keeps a full-width row, including
 * pages saved with the previous per-section grid or carousel settings.
 */
function groupSections(blocks: Block[]): Section[] {
	const sections: Section[] = [];
	let current: Section = { header: null, blocks: [], start: 0 };
	for (const [i, b] of blocks.entries()) {
		if (b.type === "header") {
			if (current.header || current.blocks.length) sections.push(current);
			current = {
				header: b,
				blocks: [],
				start: i,
			};
		} else {
			current.blocks.push(b);
		}
	}
	if (current.header || current.blocks.length) sections.push(current);
	return sections;
}

/**
 * The heading level of every block that draws a heading, under the owner's name
 * (h1): a header keeps the level the owner chose unless that would skip one,
 * and a titled embed or a form goes one below its section.
 */
export function headingLevels(blocks: Block[]): Map<string, number> {
	const levels = new Map<string, number>();
	let section = 1;
	let last = 1;
	for (const block of blocks) {
		const config = parseConfig(block.config);
		if (block.type === "header" && ownWords(block.title)) {
			const chosen = Number(/^h([1-6])$/.exec(String(config.headingLevel))?.[1] ?? 2);
			section = last = Math.min(Math.max(chosen, 2), last + 1);
		} else if (
			(block.type === "embed" && showsEmbedTitle(block, config)) ||
			(block.type === "connect" && config.displayMode === "inline")
		) {
			last = Math.min(section + 1, 6);
		} else continue;
		levels.set(block.id, last);
	}
	return levels;
}

function renderBlock(
	block: Block,
	{ settings, blocks, isPreview, runtime, renderIcon, inkFor }: PageContentProps,
	{ level, eager }: { level?: number; eager: boolean },
) {
	const config = parseConfig(block.config);
	const props = { block, config };

	switch (block.type) {
		case "link":
			return (
				<LinkBlock
					{...props}
					key={block.id}
					renderIcon={renderIcon}
					inkFor={inkFor}
					eager={eager}
				/>
			);
		case "header":
			return <HeaderBlock {...props} key={block.id} level={level} />;
		case "embed":
			return (
				<EmbedBlock
					{...props}
					key={block.id}
					level={level}
					isPreview={isPreview}
					gated={settings.consentBannerEnabled !== false}
					consentStored={consentOffered(settings, blocks)}
				/>
			);
		case "connect":
			return (
				<ConnectBlock
					{...props}
					key={block.id}
					level={level}
					inkFor={inkFor}
					isPreview={isPreview}
					action={runtime?.contact ?? null}
					privacyNotice={resolvePrivacyNotice(settings.brandingPpUrl, settings.brandingPpText)}
					captchaProvider={settings.captchaProvider}
					captchaSiteKey={settings.captchaSiteKey}
				/>
			);
		case "vcard":
			return (
				<VCardBlock
					{...props}
					key={block.id}
					href={isPreview ? undefined : runtime?.vcardHref(block.id)}
					inkFor={inkFor}
				/>
			);
		case "location":
			return <LocationBlock {...props} key={block.id} />;
		case "image":
			return <ImageBlock {...props} key={block.id} eager={eager} />;
		case "text":
			return <TextBlock key={block.id} config={config} />;
		case "divider":
			return <DividerBlock key={block.id} config={config} />;
		default:
			return null;
	}
}

// Point the page's own names at the palette, so shared @linkden/ui components
// and the owner's custom CSS (which read var(--ld-*)) follow the theme and the
// mode. `.ld-page` paints `--ld-background` itself (index.css).
const pageStyle = {
	"--ld-primary": palette.primary,
	"--ld-secondary": palette.secondary,
	"--ld-accent": palette.accent,
	"--ld-background": palette.bg,
	"--ld-foreground": palette.fg,
	"--ld-card": palette.card,
	"--ld-card-foreground": palette.cardFg,
	"--ld-border": palette.border,
	"--ld-muted": palette.muted,
	"--ld-muted-foreground": palette.mutedFg,
	// Signal line in the page's own palette (the admin token uses brand colors).
	"--signal": "linear-gradient(90deg, var(--ld-primary), var(--ld-secondary))",
	color: palette.fg,
	transition: "background-color 0.5s ease, color 0.5s ease",
} as React.CSSProperties;

// The hero is a solid, tappable panel over a flat background (no blur backdrop
// to rely on).
const heroCardStyle: React.CSSProperties = {
	backgroundColor: palette.card,
	// The name/bio sit on the card, so they take the card's foreground (fg
	// is only guaranteed against the page background).
	color: palette.cardFg,
	borderColor: palette.border,
	transition: "background-color 0.5s ease, border-color 0.5s ease",
};

export function PageContent(props: PageContentProps) {
	const { profile, socialNetworks, settings, toolbar, isPreview, runtime, cover } = props;

	const bannerImage =
		settings.bannerMode === "custom" ? safeImageSrc(settings.bannerCustomUrl) : null;
	const showCover = !!(settings.bannerEnabled && (settings.bannerPreset || bannerImage));

	const Wrapper = isPreview ? "div" : "main";
	const ProfileWrapper = isPreview ? "div" : "header";

	const contentBlocks = props.blocks.filter(
		(b) =>
			// Social icons render in the hero card, not as blocks.
			b.type !== "social_icons" &&
			// A link without a usable address leads nowhere, and an empty contact card
			// downloads nothing. The owner still sees them.
			(isPreview || !(b.missing === "address" || b.missing === "contact")),
	);
	const hasVcardBlock = contentBlocks.some((b) => b.type === "vcard");
	// The footer pill only when /api/vcard has something to serve: the page's
	// own vCard block renders its button instead, and with no block the API
	// falls back to the global vCard — when getPage says there is one.
	const showFooterVcard =
		!hasVcardBlock && (settings.vcardDownloadAvailable ?? !!settings.vcardEnabled);
	const showConsentLink = !isPreview && consentOffered(settings, contentBlocks);
	// Always reachable from the footer, whichever mode the policy is published in.
	const privacyNotice = resolvePrivacyNotice(settings.brandingPpUrl, settings.brandingPpText);
	// The banner's own link wins over the text there (SPEC 5.13).
	const bannerNotice = resolvePrivacyNotice(settings.consentPrivacyUrl, settings.brandingPpText);
	const showLegalRow = showConsentLink || !!privacyNotice;
	const sections = groupSections(contentBlocks);
	const splitLayout = settings.pageLayout !== "stacked";
	// The toolbar and the content share these, so their edges line up.
	const columnWidth = splitLayout ? "max-w-lg @4xl:max-w-6xl" : "max-w-2xl";
	const levels = headingLevels(contentBlocks);
	const firstBlock = contentBlocks.find((b) => b.type !== "header");
	const drawBlock = (block: Block) =>
		renderBlock(
			block,
			{ ...props, blocks: contentBlocks },
			{ level: levels.get(block.id), eager: block === firstBlock },
		);
	// Lets the editor's preview find a block's place.
	const mark = (block: Block) => (isPreview ? { "data-ld-block": block.id } : undefined);

	return (
		<div
			className={isPreview ? "ld-page flex min-h-full flex-col" : "ld-page flex min-h-dvh flex-col"}
			style={pageStyle}
		>
			{/* Inside .ld-page so the page background, owner custom CSS included,
			    runs behind it and it counts toward the full-height column. */}
			{toolbar && (
				<header
					lang="en"
					data-ld-toolbar=""
					className={cn(
						"mx-auto flex w-full items-center gap-2 px-[min(1rem,5vw)] pt-4",
						columnWidth,
					)}
				>
					{toolbar}
				</header>
			)}
			{settings.customCss && (
				// The preview runs inside the admin document: scoped + no external fetches.
				<style>
					{isPreview
						? previewCustomCss(settings.customCss, props.assetOrigins ?? new Set())
						: liveCustomCss(settings.customCss)}
				</style>
			)}

			{/* The preview responds to its own width; split pages gain a sticky
			    profile column from 896px without splitting the block list. */}
			<Wrapper
				{...(!isPreview ? { id: "main-content", tabIndex: -1 } : {})}
				className={cn(
					// Focus target for the skip link and a dismissed consent banner, not a control.
					// At 320px 5vw is 1rem: with large text the sides stay as they are and the words get the room.
					"mx-auto w-full px-[min(1rem,5vw)] py-8 outline-none",
					columnWidth,
					splitLayout &&
						"@4xl:grid @4xl:grid-cols-[320px_minmax(0,1fr)] @4xl:items-start @4xl:gap-8",
				)}
			>
				{/* Hero card: cover + avatar + name + bio + socials */}
				<ProfileWrapper
					className={cn(
						"ld-hero ld-profile relative mb-6 overflow-hidden rounded-3xl border shadow-card backdrop-blur-2xl",
						splitLayout &&
							// Scrolling the page can't move a stuck card out from under the consent banner, so it ends above it.
							"@4xl:sticky @4xl:top-8 @4xl:mb-0 @4xl:max-h-[calc(100dvh-4rem-var(--ld-consent-h,0px))] @4xl:overflow-y-auto",
					)}
					style={heroCardStyle}
				>
					{showCover && (
						<div className="ld-hero-cover relative h-28 w-full overflow-hidden has-[img[data-ld-failed]]:bg-(--pt-muted) @min-[640px]:h-36">
							{bannerImage ? (
								<img
									src={bannerImage}
									alt=""
									data-ld-img=""
									suppressHydrationWarning
									fetchPriority="high"
									className="h-full w-full object-cover data-ld-failed:invisible"
								/>
							) : cover?.type === "css" ? (
								<div className={`absolute inset-0 ${cover.className ?? ""}`} style={cover.style} />
							) : cover ? (
								<div className="absolute inset-0">
									<ShaderBanner
										preset={cover.light}
										// The preview shows one mode, whatever the editor's own is.
										darkPreset={isPreview ? undefined : cover.dark}
										showPauseControl={!isPreview}
									/>
								</div>
							) : null}
						</div>
					)}

					<div
						className={`ld-hero-body px-[min(1.5rem,7.5vw)] pb-6 text-center ${showCover ? "-mt-12" : "pt-8"}`}
					>
						<Avatar src={safeImageSrc(profile.image)} name={profile.name} hasBanner={showCover} />

						<h1 dir="auto" className="mt-4 text-h1 font-bold">
							{/* Room for the mark after the last word, so the two wrap together. */}
							<span className={profile.isVerified ? "pe-8" : undefined}>{profile.name}</span>
							{profile.isVerified && (
								<svg
									// As high as a line, so the mark is centered on it. It stands in that room.
									className="absolute -ms-6 inline h-[1lh] w-6"
									style={{
										color: palette.markInk,
										filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.15))",
									}}
									viewBox="0 0 24 24"
									fill="currentColor"
									aria-hidden="true"
								>
									<path
										fillRule="evenodd"
										d="M8.603 3.799A4.49 4.49 0 0112 2.25c1.357 0 2.573.6 3.397 1.549a4.49 4.49 0 013.498 1.307 4.491 4.491 0 011.307 3.497A4.49 4.49 0 0121.75 12a4.49 4.49 0 01-1.549 3.397 4.491 4.491 0 01-1.307 3.497 4.491 4.491 0 01-3.497 1.307A4.49 4.49 0 0112 21.75a4.49 4.49 0 01-3.397-1.549 4.49 4.49 0 01-3.498-1.306 4.491 4.491 0 01-1.307-3.498A4.49 4.49 0 012.25 12c0-1.357.6-2.573 1.549-3.397a4.49 4.49 0 011.307-3.497 4.49 4.49 0 013.497-1.307zm7.007 6.387a.75.75 0 10-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 00-1.06 1.06l2.25 2.25a.75.75 0 001.14-.094l3.75-5.25z"
										clipRule="evenodd"
									/>
								</svg>
							)}
						</h1>
						{/* Signal line — the brand's signature mark, in the page palette. */}
						<span
							aria-hidden="true"
							className="mx-auto mt-3 block h-0.5 w-10 rounded-full bg-[image:var(--signal)]"
						/>

						{profile.bio && (
							<p
								dir="auto"
								className="ld-bio mx-auto mt-3 max-w-sm text-body"
								style={{ color: palette.mutedFg, transition: "color 0.5s ease" }}
							>
								{profile.bio}
							</p>
						)}

						{socialNetworks && socialNetworks.length > 0 && (
							<ProfileSocialIcons
								networks={socialNetworks}
								fills={props.iconFills}
								shape={settings.socialIconShape ?? "circle"}
							/>
						)}
					</div>
				</ProfileWrapper>

				<div className="min-w-0">
					{sections.length === 0 && (
						<div
							className="rounded-2xl px-6 py-8 text-center text-small"
							style={{ backgroundColor: palette.muted, color: palette.mutedFg }}
						>
							<p {...english}>Nothing here yet.</p>
						</div>
					)}

					{/* One entrance mechanism: `.ld-blocks > *` rises with a delay of
					    `--ld-i` × 45ms (index.css). The index runs across sections and
					    caps at 12 so a long page doesn't keep the fold waiting. */}
					<div className="space-y-6">
						{sections.map((section) => {
							const start = section.start + (section.header ? 1 : 0);
							return (
								<section key={section.header?.id ?? "lead"} className="space-y-3">
									{section.header && (
										<div
											{...mark(section.header)}
											className="ld-blocks"
											style={{ "--ld-i": Math.min(section.start, 12) } as React.CSSProperties}
										>
											{drawBlock(section.header)}
										</div>
									)}
									{section.blocks.length > 0 && (
										<ul
											className="ld-blocks space-y-3"
											aria-label={ownWords(section.header?.title) || undefined}
										>
											{section.blocks.map((block, i) => (
												<li
													key={block.id}
													{...mark(block)}
													style={{ "--ld-i": Math.min(start + i, 12) } as React.CSSProperties}
												>
													{drawBlock(block)}
												</li>
											))}
										</ul>
									)}
								</section>
							);
						})}
					</div>

					{!isPreview && showFooterVcard && <FooterActions vcardHref={runtime?.vcardHref()} />}
				</div>
			</Wrapper>

			{(settings.brandingEnabled || showLegalRow) && (
				// Side by side, the footer centers under the content column, not the page.
				<footer
					className={cn(
						"mt-auto",
						splitLayout &&
							"@4xl:mx-auto @4xl:w-full @4xl:max-w-6xl @4xl:ps-[calc(1rem+320px+2rem)] @4xl:pe-4",
					)}
				>
					{showLegalRow && (
						<div
							className={`flex flex-wrap items-center justify-center gap-x-2 ${settings.brandingEnabled ? "" : "pb-6"}`}
						>
							{privacyNotice && (
								<PrivacyNoticeLink
									notice={privacyNotice}
									isPreview={isPreview}
									className="ld-privacy-link inline-flex min-h-11 items-center px-3 text-xs underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2"
									style={{ color: palette.mutedFg, outlineColor: palette.ring }}
								>
									Privacy Policy
								</PrivacyNoticeLink>
							)}
							{showConsentLink && (
								<ConsentLoader
									text={settings.consentBannerText ?? null}
									privacy={bannerNotice}
									lang={pageLanguage(settings.siteLanguage)}
								/>
							)}
						</div>
					)}
					{/* The one copy of a written policy: the dialog reads it from here, and
					    without JavaScript this shows instead (NoScriptStyle). Not `hidden`:
					    Tailwind's reset makes that impossible to show again. */}
					{!isPreview &&
						(privacyNotice?.kind === "text" ||
							(showConsentLink && bannerNotice?.kind === "text")) && (
							<details
								className="ld-privacy-noscript mx-auto w-full max-w-2xl px-[min(1rem,5vw)] pb-6 text-sm"
								style={{ display: "none", color: palette.mutedFg }}
							>
								<summary
									lang="en"
									className="min-h-11 cursor-pointer py-3 text-center underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
									style={{ outlineColor: palette.fg }}
								>
									Privacy Policy
								</summary>
								<div
									id="ld-privacy-text"
									dir="auto"
									className="whitespace-pre-wrap [overflow-wrap:anywhere] [unicode-bidi:plaintext]"
								>
									{settings.brandingPpText}
								</div>
							</details>
						)}
					{settings.brandingEnabled && (
						<WhitelabelFooter
							text={settings.brandingText}
							link={settings.brandingLink}
							profileName={profile.name}
							compact={showLegalRow}
						/>
					)}
				</footer>
			)}
		</div>
	);
}
