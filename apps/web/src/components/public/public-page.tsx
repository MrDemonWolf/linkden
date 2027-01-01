import { AdminBadge } from "./admin-badge";
import type { ColorMode } from "./color-mode-script";
import { palette } from "./page-colors";
import type { PageData, RenderIcon } from "./page-data";
import { pageDirection, pageLanguage } from "./page-direction";
import {
	coverPreset,
	documentGround,
	inkFor,
	pageColors,
	pagePalette,
	socialIconFill,
} from "./page-palette";
import type { PageRuntime } from "./page-runtime";
import { PageContent } from "./public-page-content";
import { ShareButton } from "./share-button";
import { ThemeToggle } from "./theme-toggle";

export type { ColorMode } from "./color-mode-script";

interface PublicPageProps {
	data: PageData;
	/** Resolved on the server from the `linkden-color-mode` cookie (else the admin default). */
	initialColorMode?: ColorMode;
	/** What differs between the live and the static page. The preview needs none. */
	runtime?: PageRuntime;
	/**
	 * Admin previewer: color mode follows this prop, page controls and the
	 * consent banner are hidden, nothing is tracked, and the wrapper fills its
	 * frame (`min-h-full`) instead of the viewport. See PublicPagePreview.
	 */
	previewMode?: ColorMode;
	/**
	 * A session cookie came with the editor-host request. Shows only a shortcut;
	 * the destination enforces authentication without a public session probe.
	 */
	maybeAdmin?: boolean;
	/** Editor preview only, passed on to PageContent. */
	renderIcon?: RenderIcon;
	assetOrigins?: Set<string>;
}

/**
 * The public page, drawn by plain components: on the server for visitors, at
 * build time for the static page and in the browser for the editor preview.
 * Both modes' colors are in it and CSS picks one (index.css, `.ld-theme`), so
 * it is never drawn twice. client-boundary.test.ts holds the rules.
 */
export function PublicPage({
	data,
	initialColorMode,
	runtime,
	previewMode,
	maybeAdmin,
	renderIcon,
	assetOrigins,
}: PublicPageProps) {
	const { settings } = data;
	const isPreview = !!previewMode;
	const colors = pageColors(settings);
	const shown = previewMode && colors[previewMode];
	const ground = documentGround(colors);

	return (
		<div
			className={`ld-theme ${isPreview ? "ld-editor-preview min-h-full" : "min-h-dvh"}`}
			lang={pageLanguage(settings.siteLanguage)}
			dir={pageDirection(settings.siteLanguage)}
			data-ld-initial={
				previewMode ?? initialColorMode ?? (settings.defaultColorMode === "dark" ? "dark" : "light")
			}
			data-ld-preview={isPreview ? "" : undefined}
			style={{
				...pagePalette(colors),
				backgroundColor: palette.bg,
				color: palette.fg,
				transition: "background-color 0.5s ease, color 0.5s ease",
				// Room for the fixed consent banner (its measured height, set by
				// ConsentBanner while it shows) so the last links can scroll clear.
				paddingBottom: isPreview ? undefined : "var(--ld-consent-h, 0px)",
			}}
		>
			{!isPreview && (
				<>
					{/* Fixed navy/white pair (not admin tokens): AA-safe over any public theme.
					    Keep keyboard navigation visible above page content. */}
					<a
						href="#main-content"
						lang="en"
						data-ld-print="hide"
						className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-[#091533] focus:px-4 focus:py-2.5 focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-solid"
						style={{ outlineColor: palette.fg }}
					>
						Skip to content
					</a>
					{/* The privacy banner opens here, not at the end: it is on the screen from the
					    start, so it is second with the Tab key too. */}
					<div id="ld-consent" />
					{ground && <style>{ground}</style>}
				</>
			)}
			<PageContent
				profile={data.profile}
				blocks={data.blocks}
				socialNetworks={data.socialNetworks}
				settings={settings}
				runtime={runtime}
				isPreview={isPreview}
				renderIcon={renderIcon}
				assetOrigins={assetOrigins}
				inkFor={inkFor(colors)}
				iconFills={Object.fromEntries(
					(data.socialNetworks ?? []).map(({ slug, hex }) => [slug, socialIconFill(colors, hex)]),
				)}
				cover={
					settings.bannerMode === "custom" || !settings.bannerPreset
						? null
						: coverPreset(shown ? { light: shown, dark: shown } : colors, settings.bannerPreset)
				}
				toolbar={
					isPreview ? undefined : (
						<>
							{maybeAdmin && <AdminBadge />}
							<div className="ms-auto flex flex-wrap items-center justify-end gap-2">
								<ShareButton title={data.profile.name} />
								<ThemeToggle />
							</div>
						</>
					)
				}
			/>
			{/* Every menu, dialog and toast opens here: the page's colors have a
			    value only inside this wrapper, and `.ld-page` would misplace a fixed box. */}
			{!isPreview && <div id="ld-portal" />}
		</div>
	);
}
