"use client";

import { httpUrlSchema, WEB_ADDRESS_TEXT, webAddressProblem } from "@linkden/validators/primitives";
import { DEFAULT_BRANDING_TEXT } from "@linkden/validators/public-settings";
import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { Info, Palette, PanelBottom, Scale } from "lucide-react";
import { useScheduleNow } from "@/components/admin/builder/block-schedule";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import { SectionCard } from "@/components/admin/section-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { replaceTemplateVars } from "@/lib/format";
import { fieldError, normalizeUrl } from "@/lib/validate";
import { FieldGroup } from "./field-group";
import { PRIVACY_POLICY_TEMPLATE, TERMS_TEMPLATE } from "./legal-templates";
import { LegalTextField } from "./legal-text-field";
import { SwitchRow } from "./switch-row";

// Same caps the server applies (it truncates silently past them).
const SITE_NAME_MAX = SETTING_REGISTRY.branding_site_name?.maxLength ?? 50;
const FOOTER_TEXT_MAX = SETTING_REGISTRY.branding_text?.maxLength ?? 100;
const PP_TEXT_MAX = SETTING_REGISTRY.branding_pp_text?.maxLength ?? 20_000;
const TOS_TEXT_MAX = SETTING_REGISTRY.branding_tos_text?.maxLength ?? 20_000;

export interface BrandingValues {
	siteName: string;
	logoUrl: string;
	faviconUrl: string;
	footerBrandingEnabled: boolean;
	footerBrandingText: string;
	footerBrandingLink: string;
	/** Which of the two people see: the link or the owner's own text. */
	ppMode: "url" | "text";
	ppUrl: string;
	ppText: string;
	tosMode: "url" | "text";
	tosUrl: string;
	tosText: string;
}

/** Blank means "cleared". An address saved before the rule may stay. */
export function legalLinkError(value: string, saved?: string): string | null {
	if (!value) return null;
	const wrong = fieldError(httpUrlSchema, value);
	if (wrong || value === saved) return wrong;
	const problem = webAddressProblem(value);
	return problem && WEB_ADDRESS_TEXT[problem];
}

/** Counts as the server and the counter do, so most emoji are two. Zod's `max` takes them as one. */
export function legalTextError(value: string, max = PP_TEXT_MAX): string | null {
	return value.length > max
		? `Shorten this to ${max.toLocaleString("en-US")} characters or fewer.`
		: null;
}

/**
 * The link or text that can't be saved and sits in the choice not in use. It is
 * left out of the save, so it neither blocks the rest nor gets lost.
 */
export function heldLegalFields(
	v: Pick<BrandingValues, "ppMode" | "ppUrl" | "ppText" | "tosMode" | "tosUrl" | "tosText">,
	saved?: Partial<BrandingValues> | null,
): Array<"ppUrl" | "ppText" | "tosUrl" | "tosText"> {
	const held: ReturnType<typeof heldLegalFields> = [];
	const isWrong = (name: "ppUrl" | "tosUrl") =>
		legalLinkError(normalizeUrl(v[name]), saved?.[name]);
	if (v.ppMode === "text" && isWrong("ppUrl")) held.push("ppUrl");
	if (v.ppMode === "url" && legalTextError(v.ppText, PP_TEXT_MAX)) held.push("ppText");
	if (v.tosMode === "text" && isWrong("tosUrl")) held.push("tosUrl");
	if (v.tosMode === "url" && legalTextError(v.tosText, TOS_TEXT_MAX)) held.push("tosText");
	return held;
}

/**
 * Field → message for invalid branding values, in page order; `{}` when all valid.
 * Hidden fields (footer link while the footer is off, the legal choice not in use)
 * are skipped. Upload fields hold relative `/api/images/…` paths and are not URLs.
 */
export function brandingErrors(
	v: Omit<BrandingValues, "logoUrl" | "faviconUrl">,
	saved?: Partial<BrandingValues> | null,
): Record<string, string> {
	const errors: Record<string, string> = {};
	const siteName = legalTextError(v.siteName, SITE_NAME_MAX);
	if (siteName) errors.siteName = siteName;
	if (v.footerBrandingEnabled) {
		const text = legalTextError(v.footerBrandingText, FOOTER_TEXT_MAX);
		if (text) errors.footerBrandingText = text;
		const link = legalLinkError(v.footerBrandingLink, saved?.footerBrandingLink);
		if (link) errors.footerBrandingLink = link;
	}
	const pp =
		v.ppMode === "url"
			? legalLinkError(v.ppUrl, saved?.ppUrl)
			: legalTextError(v.ppText, PP_TEXT_MAX);
	if (pp) errors[v.ppMode === "url" ? "ppUrl" : "ppText"] = pp;
	const tos =
		v.tosMode === "url"
			? legalLinkError(v.tosUrl, saved?.tosUrl)
			: legalTextError(v.tosText, TOS_TEXT_MAX);
	if (tos) errors[v.tosMode === "url" ? "tosUrl" : "tosText"] = tos;
	return errors;
}

interface BrandingSectionProps {
	values: BrandingValues;
	/** What the form compares with. A held value equal to it needs no line. */
	saved?: Partial<BrandingValues> | null;
	/** Names of typed values that a switch hides and a save leaves out. */
	hidden?: readonly string[];
	onChange: (patch: Partial<BrandingValues>) => void;
	/** The messages to show now, by field. */
	errors?: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
	/** For the line that shows how the footer text comes out. */
	profileName: string;
}

const LEGAL_MODES = [
	{ value: "url", label: "Link" },
	{ value: "text", label: "Your own text" },
] as const;

const NOTICE_ID = "branding-legal-notice";
const HELD_END = "or choose Discard, which drops every change you haven't saved.";

const DOCUMENTS = [
	{
		id: "branding-pp",
		label: "Privacy policy",
		mode: "ppMode",
		link: "ppUrl",
		linkLabel: "Link to your privacy policy",
		placeholder: "https://example.com/privacy",
		text: "ppText",
		textLabel: "Privacy policy text",
		textMax: PP_TEXT_MAX,
		template: PRIVACY_POLICY_TEMPLATE,
		buttonLabel: "Use the privacy policy template",
		dialogTitle: "Replace your privacy policy text?",
	},
	{
		id: "branding-tos",
		label: "Terms of service",
		mode: "tosMode",
		link: "tosUrl",
		linkLabel: "Link to your terms",
		placeholder: "https://example.com/terms",
		text: "tosText",
		textLabel: "Terms text",
		textMax: TOS_TEXT_MAX,
		template: TERMS_TEMPLATE,
		buttonLabel: "Use the terms template",
		dialogTitle: "Replace your terms text?",
	},
] as const;

/** Site name and logo, Footer, and Privacy policy and terms: the first three cards of Branding. */
export function BrandingSection({
	values,
	saved,
	hidden = [],
	onChange,
	errors = {},
	touch,
	profileName,
}: BrandingSectionProps) {
	// A value that moves on at New Year: a clock read while drawing can be kept by the React Compiler.
	const year = String(useScheduleNow([]).getFullYear());
	/** A web address gets its `https://` when the field is left. */
	const leaveLink = (name: "footerBrandingLink" | "ppUrl" | "tosUrl", label: string) => () => {
		const url = normalizeUrl(values[name]);
		if (url !== values[name]) onChange({ [name]: url });
		touch?.(name, label);
	};
	const held = heldLegalFields(values, saved).filter((name) => values[name] !== saved?.[name]);
	const { footerBrandingText } = values;

	return (
		<>
			<div id="site-name-and-logo" className="scroll-mt-20">
				<SectionCard
					icon={Palette}
					title="Site name and logo"
					description="Your own name and logo in place of LinkDen's."
				>
					<div className="space-y-4">
						<FormField
							id="branding-site-name"
							label="Site name"
							hint="Shown in the editor menu and on the sign-in page."
							error={errors.siteName}
							counter={{ value: values.siteName, max: SITE_NAME_MAX }}
							onBlur={() => touch?.("siteName", "Site name")}
						>
							{(control) => (
								<Input
									{...control}
									name="siteName"
									value={values.siteName}
									onChange={(event) => onChange({ siteName: event.target.value })}
									placeholder="LinkDen"
									autoComplete="off"
								/>
							)}
						</FormField>
						<FieldGroup columns={2}>
							<ImageUploadField
								id="branding-logo"
								label="Logo"
								hint="Shown on the sign-in page and in the editor menu."
								value={values.logoUrl}
								purpose="logo"
								aspectRatio="logo"
								previewFit="contain"
								onUploadComplete={(logoUrl) => onChange({ logoUrl })}
							/>
							<ImageUploadField
								id="branding-favicon"
								label="Browser tab icon"
								hint="Cropped to a square."
								value={values.faviconUrl}
								purpose="favicon"
								aspectRatio="logo"
								onUploadComplete={(faviconUrl) => onChange({ faviconUrl })}
							/>
						</FieldGroup>
					</div>
				</SectionCard>
			</div>

			<div id="footer" className="scroll-mt-20">
				<SectionCard icon={PanelBottom} title="Footer">
					<div className="space-y-6">
						<div className="space-y-2">
							<SwitchRow
								label="Show footer"
								description="A line at the bottom of your page."
								checked={values.footerBrandingEnabled}
								onCheckedChange={(footerBrandingEnabled) => onChange({ footerBrandingEnabled })}
							/>
							<p
								id="branding-footer-held"
								role="status"
								className="text-helper text-muted-foreground"
							>
								{hidden.includes("footerBrandingText") &&
									`The footer text isn't saved, because it's over ${FOOTER_TEXT_MAX} characters. `}
								{hidden.includes("footerBrandingLink") &&
									"The footer link isn't saved, because it can't be used as a link. "}
								{hidden.some((name) => name.startsWith("footerBranding")) &&
									"Turn the footer on to fix this."}
							</p>
						</div>
						{values.footerBrandingEnabled && (
							<FieldGroup columns={2}>
								<FormField
									id="branding-footer-text"
									label="Footer text"
									error={errors.footerBrandingText}
									counter={{ value: footerBrandingText, max: FOOTER_TEXT_MAX }}
									onBlur={() => touch?.("footerBrandingText", "Footer text")}
									hint={
										<>
											Leave blank to show this line: {DEFAULT_BRANDING_TEXT} You can use{" "}
											<code className="rounded-sm bg-muted px-1 font-mono">{"{{year}}"}</code> for
											the year,{" "}
											<code className="rounded-sm bg-muted px-1 font-mono">{"{{copyright}}"}</code>{" "}
											for © and{" "}
											<code className="rounded-sm bg-muted px-1 font-mono">{"{{name}}"}</code> for
											your name.
											{/\{\{(year|copyright|name)\}\}/.test(footerBrandingText) && (
												<span className="mt-1 block text-foreground">
													{replaceTemplateVars(
														footerBrandingText.replaceAll("{{year}}", year),
														profileName || "Your Name",
													)}
												</span>
											)}
										</>
									}
								>
									{(control) => (
										<Input
											{...control}
											name="footerBrandingText"
											value={footerBrandingText}
											onChange={(event) => onChange({ footerBrandingText: event.target.value })}
										/>
									)}
								</FormField>
								<FormField
									id="branding-footer-link"
									label="Footer link"
									error={errors.footerBrandingLink}
									onBlur={leaveLink("footerBrandingLink", "Footer link")}
								>
									{(control) => (
										<Input
											{...control}
											name="footerBrandingLink"
											type="url"
											value={values.footerBrandingLink}
											onChange={(event) => onChange({ footerBrandingLink: event.target.value })}
											placeholder="https://example.com"
										/>
									)}
								</FormField>
							</FieldGroup>
						)}
					</div>
				</SectionCard>
			</div>

			<div id="privacy-policy-and-terms" className="scroll-mt-20">
				<SectionCard
					icon={Scale}
					title="Privacy policy and terms"
					description="Both show on the sign-in page. The privacy policy also shows on your page, in the footer and by the contact form, and in the privacy banner unless the banner has its own link."
				>
					<div className="space-y-6">
						<Alert variant="info" id={NOTICE_ID}>
							<Info aria-hidden="true" />
							<AlertDescription>
								You run this site, so you're responsible for it and for what these texts say. The
								templates are a starting point. LinkDen doesn't give legal advice, and the LinkDen
								project isn't responsible for sites other people run.
							</AlertDescription>
						</Alert>
						<SettingList>
							{DOCUMENTS.map((doc) => (
								<div key={doc.id} className="space-y-4">
									<div className="space-y-2">
										<FormField id={`${doc.id}-mode`} label={doc.label} group>
											{(control) => (
												<SegmentedControl
													{...control}
													value={values[doc.mode]}
													onValueChange={(mode) => onChange({ [doc.mode]: mode })}
													options={LEGAL_MODES}
												/>
											)}
										</FormField>
										{/* Focus comes here when a held value is the only thing left to save. */}
										<p
											id={`${doc.id}-held`}
											role="status"
											tabIndex={-1}
											className="rounded-sm text-helper text-muted-foreground focus-ring"
										>
											{held.includes(doc.link) &&
												`The address under Link isn't saved, because it can't be used as a link. Fix it there, ${HELD_END}`}
											{held.includes(doc.text) &&
												`Your own text isn't saved, because it's over ${doc.textMax.toLocaleString("en-US")} characters. Shorten it there, ${HELD_END}`}
										</p>
									</div>
									{values[doc.mode] === "url" ? (
										<FormField
											id={doc.id}
											label={doc.linkLabel}
											error={errors[doc.link]}
											onBlur={leaveLink(doc.link, doc.linkLabel)}
										>
											{(control) => (
												<Input
													{...control}
													name={doc.link}
													type="url"
													value={values[doc.link]}
													onChange={(event) => onChange({ [doc.link]: event.target.value })}
													placeholder={doc.placeholder}
												/>
											)}
										</FormField>
									) : (
										<LegalTextField
											id={doc.id}
											name={doc.text}
											label={doc.textLabel}
											buttonLabel={doc.buttonLabel}
											dialogTitle={doc.dialogTitle}
											template={doc.template}
											noticeId={NOTICE_ID}
											value={values[doc.text]}
											onChange={(text) => onChange({ [doc.text]: text })}
											error={errors[doc.text]}
											max={doc.textMax}
											onBlur={() => touch?.(doc.text, doc.textLabel)}
										/>
									)}
								</div>
							))}
						</SettingList>
					</div>
				</SectionCard>
			</div>
		</>
	);
}
