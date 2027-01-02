import {
	type BlockType,
	blockTypeSchema,
	httpUrlSchema,
	MAX_BLOCK_CONFIG_LENGTH,
	newAddressProblem,
} from "@linkden/validators/blocks";
import { WEB_ADDRESS_TEXT, webAddressProblem } from "@linkden/validators/primitives";
import { z } from "zod";
import type { SaveFailure } from "@/components/admin/settings/mutation-error";
import { shouldAskWhereMet } from "@/lib/contact-form";
import { isoToLocal } from "@/lib/format";
import { configErrors, fieldError, normalizeHex, normalizeUrl } from "@/lib/validate";
import { dayError, UNFINISHED_DATE } from "../wallet/date-time-input";
import { type Block, validateEmbedUrl } from "./builder-constants";

const text = (value: unknown) => (value ? String(value) : null);
// The editor edits schedules as `datetime-local` (minute precision), so a stored
// value with seconds must not read as an edit the moment the panel opens.
const minute = (value: unknown) =>
	value ? Math.floor(new Date(value as string | number | Date).getTime() / 60_000) : null;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);

/** Sorted keys, blank ("") values dropped — at every object level. */
function normalize(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(normalize);
	if (!isPlainObject(value)) return value;
	const out: Record<string, unknown> = {};
	for (const key of Object.keys(value).sort()) {
		const v = value[key];
		if (v === "" || v === undefined) continue;
		out[key] = normalize(v);
	}
	return out;
}

/**
 * The config as a canonical string, so formatting (compact on create, pretty
 * after a structured edit), key order and a field that was set then cleared
 * don't count as changes. Text that isn't a JSON object compares raw.
 */
function canonicalConfig(config: string | null | undefined): string {
	const parsed = parseConfig(config);
	return parsed ? JSON.stringify(normalize(parsed)) : (config ?? "");
}

type EditableField =
	| "title"
	| "url"
	| "icon"
	| "embedType"
	| "embedUrl"
	| "config"
	| "scheduledStart"
	| "scheduledEnd";

/** How each field is compared. The keys are the columns the editor can change. */
const COMPARE: Record<EditableField, (value: never) => unknown> = {
	title: text,
	url: text,
	icon: text,
	embedType: text,
	embedUrl: text,
	config: canonicalConfig,
	scheduledStart: minute,
	scheduledEnd: minute,
};
const FIELDS = Object.keys(COMPARE) as EditableField[];

const isSame = (field: EditableField, a: Partial<Block>, b: Partial<Block>) =>
	COMPARE[field](a[field] as never) === COMPARE[field](b[field] as never);

export function hasBlockEditChanges(block: Block | null, changes: Partial<Block> | null) {
	if (!block || !changes) return false;
	return FIELDS.some((field) => !isSame(field, changes, block));
}

/** What `blocks.update` takes beside the id: only the edited fields, and what they held before. */
export interface BlockSaveRequest {
	/** "" clears a text field and null a time. Empty when nothing was edited: send no request. */
	changes: Partial<Block>;
	/** The same fields with their values from when the editor opened the block. */
	base: Partial<Block>;
	/** Put the draft on the page once it is saved. */
	add?: true;
}

export function changedBlockFields(saved: Block, edited: Partial<Block>): BlockSaveRequest {
	const fields = FIELDS.filter((field) => !isSame(field, edited, saved));
	const pick = (value: (field: EditableField) => unknown) =>
		Object.fromEntries(fields.map((field) => [field, value(field)])) as Partial<Block>;
	// A cleared time stays null: undefined would drop out of the request, and `base` would name a
	// field that is not in it.
	return { changes: pick((field) => edited[field]), base: pick((field) => saved[field] ?? null) };
}

/** What the save did. Without an answer the caller has shown the result itself. */
export type BlockSaveResult =
	/** With the row as the server stored it, when the caller has it. */
	| { status: "saved"; block?: Block }
	| { status: "failed"; failure: SaveFailure }
	/** Someone saved one of the edited fields meanwhile. Nothing was written. */
	| { status: "conflict"; newest: Block }
	| { status: "deleted" };

/**
 * A stored time as `datetime-local` text. That needs four digits of the year: with fewer the
 * control stays blank.
 */
const localTime = (value: Date | string | null | undefined) => {
	const local = isoToLocal(value);
	return local ? local.padStart(16, "0") : "";
};

const TIMES = ["scheduledStart", "scheduledEnd"] as const;

/**
 * The form as text, the way its controls hold it. The times are local, as `datetime-local` has
 * them, or UNFINISHED_DATE while a part is missing.
 */
export type BlockValues = Record<EditableField, string>;

export function blockValues(block: Partial<Block>): BlockValues {
	return {
		title: block.title ?? "",
		url: block.url ?? "",
		icon: block.icon ?? "",
		embedType: block.embedType ?? "",
		embedUrl: block.embedUrl ?? "",
		config: block.config ?? "{}",
		scheduledStart: localTime(block.scheduledStart),
		scheduledEnd: localTime(block.scheduledEnd),
	};
}

/**
 * The instant a time control stands for. One nobody changed keeps the stored instant: the
 * control has no seconds, and an hour that happens twice looks the same both times. An invalid
 * date for text that is no time, such as an hour the clocks skip: never a time nobody chose.
 */
function instant(local: string, saved: Date | string | null | undefined): Date | null {
	if (!local) return null;
	if (saved && localTime(saved) === local) return new Date(saved);
	const date = new Date(local);
	return localTime(date) === local.slice(0, 16) ? date : new Date(Number.NaN);
}

/**
 * The form as block columns. "" stays: the server reads it as "cleared". `saved` is the block
 * the values were read from.
 */
export function blockColumns(values: BlockValues, saved?: Partial<Block>) {
	return {
		title: values.title,
		url: values.url,
		icon: values.icon,
		embedType: values.embedType,
		embedUrl: values.embedUrl,
		config: values.config || "{}",
		scheduledStart: instant(values.scheduledStart, saved?.scheduledStart),
		scheduledEnd: instant(values.scheduledEnd, saved?.scheduledEnd),
	} satisfies Partial<Block>;
}

/**
 * The newest block with only the fields edited here laid over it. Inside the
 * config each setting counts by itself.
 */
export function applyBlockEdits(saved: Block, edited: Partial<Block>, newest: Block): Block {
	const next: Record<string, unknown> = { ...newest };
	for (const field of FIELDS) {
		if (isSame(field, edited, saved)) continue;
		if (field === "config") next.config = mergedConfig(saved.config, edited.config, newest.config);
		else next[field] = edited[field];
	}
	return next as unknown as Block;
}

/**
 * The form after a move from the block `from` to `stored`: the newest values with only what was
 * edited here over them. An edited time keeps its text, also one that is no time yet: through a
 * date it would come out blank or moved.
 */
export function moveValues(values: BlockValues, from: Block, stored: Block): BlockValues {
	const edited = blockColumns(values, from);
	const next = blockValues(applyBlockEdits(from, edited, stored));
	for (const field of TIMES) if (!isSame(field, edited, from)) next[field] = values[field];
	return next;
}

/**
 * `values` for another control, with the times as they were typed: `values` may have come through
 * dates, which can't hold every text. The parts of an unfinished time are lost with their control,
 * so there the time of `saved` comes back: a blank control would clear it. The same goes for the
 * birthday of a contact card, which is in the config.
 */
export function withTypedTimes(
	values: BlockValues,
	typed: BlockValues,
	saved: Partial<Block>,
): BlockValues {
	const next = { ...values };
	for (const field of TIMES) {
		next[field] = typed[field] === UNFINISHED_DATE ? localTime(saved[field]) : typed[field];
	}
	const config = parseConfig(next.config);
	if (config?.birthday === UNFINISHED_DATE) {
		const was = parseConfig(saved.config)?.birthday;
		if (was === undefined) delete config.birthday;
		else config.birthday = was;
		next.config = JSON.stringify(config, null, 2);
	}
	return next;
}

function mergedConfig(
	saved: string | null,
	edited: string | null | undefined,
	newest: string | null,
): string {
	const [was, now, theirs] = [parseConfig(saved), parseConfig(edited), parseConfig(newest)];
	if (!was || !now || !theirs) return edited ?? "{}";
	// Nothing changed there: the text keeps its layout.
	if (canonicalConfig(saved) === canonicalConfig(newest)) return edited ?? "{}";
	const next = { ...theirs };
	for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
		if (JSON.stringify(normalize(was[key])) === JSON.stringify(normalize(now[key]))) continue;
		if (now[key] === undefined) delete next[key];
		else next[key] = key === "urls" ? mergedLinks(was.urls, now.urls, theirs.urls) : now[key];
	}
	// The measures belong to the picture, also one that is the same as before.
	if (!sameValue(was.src, now.src)) {
		for (const key of ["width", "height"]) {
			if (now[key] === undefined) delete next[key];
			else next[key] = now[key];
		}
	}
	return JSON.stringify(next, null, 2);
}

/** The most links a contact card holds. */
export const MAX_CARD_LINKS = 20;

const sameValue = (a: unknown, b: unknown) =>
	JSON.stringify(normalize(a ?? "")) === JSON.stringify(normalize(b ?? ""));

/**
 * The links of a contact card, each label and address by itself. Rows have no id: they count as
 * the same links only while each old row is in its old place in both lists, unchanged or with its
 * label or its address, and new rows come after them. An address that only this old row has
 * proves the row, whatever its label says now. A blank part proves nothing, and nor does one that
 * another old row has too. Otherwise the list edited here stays whole, because half of one link
 * must never end up in another.
 */
export function mergedLinks<L>(was: L, mine: L, theirs: L): L;
export function mergedLinks(was: unknown, mine: unknown, theirs: unknown): unknown {
	const [old, now, other] = [was ?? [], mine ?? [], theirs ?? []];
	const isLinks = (list: unknown): list is CardLink[] =>
		Array.isArray(list) && list.every(isPlainObject);
	if (!isLinks(old) || !isLinks(now) || !isLinks(other)) return mine;
	const keepsRows = (list: CardLink[]) =>
		old.every((row, i) => {
			const here = list[i];
			if (!here) return false;
			if (sameValue(here, row)) return true;
			const isOnlyHere = old.every((another, j) => j === i || !sameValue(another.url, row.url));
			if (isOnlyHere && !sameValue(row.url, "") && sameValue(here.url, row.url)) return true;
			const parts = (["label", "url"] as const).filter((key) => !sameValue(here[key], ""));
			// With a part of another old row it may be that row, moved up after a removed one.
			const isOther = old.some(
				(another, j) => j !== i && parts.some((key) => sameValue(here[key], another[key])),
			);
			return !isOther && parts.some((key) => sameValue(here[key], row[key]));
		});
	if (!keepsRows(now) || !keepsRows(other)) return mine;
	const kept = old.map((row, i) => {
		const next: Record<string, unknown> = { ...other[i] };
		const edited: Record<string, unknown> = { ...now[i] };
		const before: Record<string, unknown> = { ...row };
		for (const key of new Set([...Object.keys(before), ...Object.keys(edited)])) {
			if (!sameValue(before[key], edited[key])) next[key] = edited[key];
		}
		return next;
	});
	const added = other.slice(old.length);
	const own = now.slice(old.length).filter((row) => !added.some((there) => sameValue(row, there)));
	const all = [...kept, ...added, ...own];
	return all.length > MAX_CARD_LINKS ? mine : all;
}

/**
 * True when "Save my version" puts the whole list of links edited here in the place of another
 * one, because the rows can't be matched or are too many. `mergedLinks` then gives back that list.
 */
export function replacesLinks(saved: Block, edited: Partial<Block>, newest: Block): boolean {
	if (saved.type !== "vcard") return false;
	const [was, mine, theirs] = [saved, edited, newest].map(
		({ config }) => parseConfig(config)?.urls,
	);
	if ([was, mine].some((list) => sameValue(list, theirs)) || sameValue(was, mine)) return false;
	return mergedLinks(was, mine, theirs) === mine;
}

/** Labels of the settings, as the editor shows them. */
const SETTING_LABELS: Record<string, string> = {
	description: "Description",
	variant: "Card style",
	thumbnail: "Thumbnail",
	isHighlighted: "Highlight",
	newTab: "Open in new tab",
	noFollow: "Tell search engines not to follow this link",
	headingLevel: "Heading level",
	body: "Text",
	textAlign: "Alignment",
	src: "Image",
	width: "Image",
	height: "Image",
	alt: "Description for people who can't see it",
	caption: "Caption",
	aspect: "Shape",
	fit: "Image fit",
	showTitle: "Show title",
	aspectRatio: "Shape",
	maxWidth: "Width",
	style: "Style",
	size: "Spacing",
	preset: "Form type",
	displayMode: "Show as",
	buttonText: "Button text",
	buttonEmoji: "Button emoji",
	buttonEmojiPosition: "Emoji side",
	successMessage: "Thank-you text",
	showWhereMet: "Ask where you met",
	fullName: "Full name",
	nickname: "Nickname",
	birthday: "Birthday",
	photo: "Photo link",
	org: "Organization",
	title: "Job title",
	department: "Department",
	email: "Personal email",
	workEmail: "Work email",
	phone: "Personal phone",
	workPhone: "Work phone",
	address: "Address",
	urls: "Links",
	linkType: "Map",
	customLinkUrl: "Your own link",
	isOutlined: "Outlined style",
	customBgColor: "Button color",
	customTextColor: "Text color",
};

/** The fields that were changed here and somewhere else, by their labels. */
export function conflictFields(saved: Block, edited: Partial<Block>, newest: Block): string[] {
	const labels: Record<Exclude<EditableField, "config">, string> = {
		title: "Title",
		url: saved.type === "image" ? "Link" : "Address",
		icon: "Icon",
		embedType: "Service",
		embedUrl: "Link to the video, playlist or page",
		scheduledStart: "Starts",
		scheduledEnd: "Ends",
	};
	const names = FIELDS.flatMap((field) =>
		field === "config" || isSame(field, edited, saved) || isSame(field, newest, saved)
			? []
			: [labels[field]],
	);
	const [was, now, theirs] = [saved, edited, newest].map(({ config }) => parseConfig(config) ?? {});
	for (const key of Object.keys({ ...was, ...now, ...theirs })) {
		if (sameValue(was?.[key], now?.[key]) || sameValue(was?.[key], theirs?.[key])) continue;
		const isFeatured = key === "thumbnail" && now?.variant === "featured";
		names.push(isFeatured ? "Featured image" : (SETTING_LABELS[key] ?? "Advanced"));
	}
	return [...new Set(names)];
}

/** Which block it is, for the line under the editor's title. */
export function editorBlockName(block: Pick<Block, "type" | "title" | "config">): string {
	const fullName = block.type === "vcard" ? parseConfig(block.config)?.fullName : "";
	return block.title?.trim() || (typeof fullName === "string" ? fullName.trim() : "");
}

/** The config as an object, or null for text that isn't one. Every renderer reads properties off it. */
export function parseConfig(config: string | null | undefined): Record<string, unknown> | null {
	if (!config?.trim()) return {};
	try {
		const parsed: unknown = JSON.parse(config);
		return isPlainObject(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

export interface CardLink {
	label?: string;
	url?: string;
}

/**
 * The links of a Contact card with their places in the stored list. An Advanced edit can put
 * something there that is no link: that has no row and stays where it is.
 */
export const cardLinks = (config: Record<string, unknown>): { index: number; link: CardLink }[] =>
	Array.isArray(config.urls)
		? config.urls.flatMap((link: unknown, index) => (isPlainObject(link) ? [{ index, link }] : []))
		: [];

/** The type while the server still knows it: a page can hold a block of a retired one. */
export function knownType(type: string): BlockType | null {
	const parsed = blockTypeSchema.safeParse(type);
	return parsed.success ? parsed.data : null;
}

// ── Before a save ───────────────────────────────────────────────────────────

const COLORS = ["customBgColor", "customTextColor"];
const CONFIG_ADDRESSES = ["photo", "customLinkUrl"];

/** Web addresses with their `https://`, colors as `#AABBCC`. Anything else stays as typed. */
export function tidyBlockValues(values: BlockValues): BlockValues {
	const config = parseConfig(values.config);
	const tidied: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(config ?? {})) {
		if (typeof value !== "string" || !value) continue;
		if (CONFIG_ADDRESSES.includes(key)) tidied[key] = normalizeUrl(value);
		if (COLORS.includes(key)) tidied[key] = normalizeHex(value) ?? value;
	}
	if (config && Array.isArray(config.urls)) {
		tidied.urls = config.urls.map((link: unknown) =>
			isPlainObject(link) && typeof link.url === "string"
				? { ...link, url: normalizeUrl(link.url) }
				: link,
		);
	}
	const next = { ...config, ...tidied };
	return {
		...values,
		url: normalizeUrl(values.url),
		embedUrl: normalizeUrl(values.embedUrl),
		// The text of the Advanced field keeps its layout when nothing had to change.
		config:
			config && JSON.stringify(next) !== JSON.stringify(config)
				? JSON.stringify(next, null, 2)
				: values.config,
	};
}

const titleSchema = z.string().max(200);

const LOOK = { customBgColor: "edit-custom-bg", customTextColor: "edit-custom-text" };
const BUTTON = { buttonText: "edit-button-text", buttonEmoji: "edit-button-emoji" };

/** Config key → id of its control, for the controls that are in the form right now, in form order. */
function configControls(type: BlockType, config: Record<string, unknown>): Record<string, string> {
	switch (type) {
		case "link":
			return {
				description: "edit-description",
				...((config.variant === "thumbnail" || config.variant === "featured") && {
					thumbnail: "edit-thumbnail",
				}),
				...LOOK,
			};
		case "image":
			return { src: "edit-src", alt: "edit-alt", caption: "edit-caption" };
		case "text":
			return { body: "edit-body" };
		case "connect":
			return config.displayMode === "inline"
				? { successMessage: "edit-success-msg" }
				: { ...BUTTON, successMessage: "edit-success-msg", ...LOOK };
		case "vcard":
			return {
				...BUTTON,
				fullName: "vc-fullname",
				nickname: "vc-nickname",
				birthday: "vc-birthday",
				photo: "vc-photo",
				org: "vc-org",
				title: "vc-jobtitle",
				department: "vc-department",
				email: "vc-email",
				workEmail: "vc-work-email",
				phone: "vc-phone",
				workPhone: "vc-work-phone",
				address: "vc-address",
				...Object.fromEntries(
					cardLinks(config).flatMap(({ index }) => [
						[`urls.${index}.label`, `vc-url-${index}-label`],
						[`urls.${index}.url`, `vc-url-${index}-url`],
					]),
				),
				...LOOK,
			};
		case "location":
			return {
				address: "edit-address",
				...(config.linkType === "custom" && { customLinkUrl: "edit-custom-link" }),
			};
		default:
			return {};
	}
}

/**
 * What is wrong with an address in the setting `key`. One that `saved` has in the same setting is
 * let be; the links of a contact card are one setting. Under its own key, because only an image
 * may be the path of an uploaded file.
 */
function settingProblem(key: string, value: unknown, saved: Partial<Block> | undefined) {
	const only = (value: unknown) => ({ config: JSON.stringify({ [key]: value }) });
	return newAddressProblem(only(value), only(parseConfig(saved?.config)?.[key]));
}

/** What the server refuses in the settings, by dotted key. */
function settingErrors(
	type: BlockType,
	config: Record<string, unknown>,
	saved?: Partial<Block>,
): Record<string, string> {
	const errors: Record<string, string> = {};
	const add = (name: string, key: string, value: unknown) => {
		const problem = settingProblem(key, value, saved);
		if (problem) errors[name] = WEB_ADDRESS_TEXT[problem];
	};
	for (const key of ["customLinkUrl", "src", "thumbnail", "photo"]) add(key, key, config[key]);
	for (const { index, link } of cardLinks(config)) add(`urls.${index}.url`, "urls", [link]);
	const wrong = { ...errors, ...configErrors(type, config) };
	// The contact card's schema takes any ten letters for the birthday.
	const day = dayError(config.birthday, parseConfig(saved?.config)?.birthday);
	if (day) wrong.birthday = day;
	return wrong;
}

/** What is wrong with the address in the control `id`. */
function addressProblem(id: string, url: string, saved: Partial<Block>) {
	if (id === "edit-url") return newAddressProblem({ url }, saved);
	if (id === "edit-embed-url") return newAddressProblem({ embedUrl: url }, saved);
	if (id === "edit-custom-link") return settingProblem("customLinkUrl", url, saved);
	if (id === "vc-photo") return settingProblem("photo", url, saved);
	return settingProblem("urls", [{ url }], saved);
}

/**
 * True for an address with a sign-in name that `saved` already has in the field `id`: visitors
 * get it without.
 */
export function isSavedLogin(id: string, url: string, saved: Partial<Block>): boolean {
	return webAddressProblem(url) === "login" && !addressProblem(id, url, saved);
}

/**
 * The settings with `patch` laid over them. A wrong value goes out with its field, into `parked`,
 * and comes back when the field does: nobody can fix what is not in the form. A good value stays,
 * and so does an address that `saved` has.
 */
export function patchConfig(
	type: string,
	config: Record<string, unknown>,
	patch: Record<string, unknown>,
	parked: Record<string, unknown>,
	saved?: Partial<Block>,
): Record<string, unknown> {
	const next = { ...config, ...patch };
	const known = knownType(type);
	if (!known) return next;
	const before = configControls(known, config);
	const after = configControls(known, next);
	const wrong = settingErrors(known, next, saved);
	for (const key of Object.keys(before)) {
		if (key in after) continue;
		delete parked[key];
		if (!wrong[key]) continue;
		parked[key] = next[key];
		delete next[key];
	}
	for (const key of Object.keys(after)) {
		if (!(key in before) && next[key] === undefined && key in parked) next[key] = parked[key];
	}
	return next;
}

/** Types whose title is the last field. */
export const TITLE_LAST: ReadonlySet<string> = new Set([
	"image",
	"text",
	"divider",
	"vcard",
	"location",
]);

/** Null for a time that can be saved, and for the stored one: it stays as it is. */
function timeError(local: string, saved: Date | string | null | undefined): string | null {
	if (!local || local === localTime(saved)) return null;
	if (local === UNFINISHED_DATE) return "Enter the whole date and time, or clear it.";
	const date = new Date(local);
	const year = date.getFullYear();
	// Also when it is no date at all: the browser takes years of up to six digits.
	if (!(year >= 1000 && year <= 9999)) return "Enter a year with four digits.";
	if (localTime(date) !== local.slice(0, 16)) {
		return "The clocks skip this time that day. Choose another time.";
	}
	// The last evening of 9999 is already the year 10000 in UTC, which can't be stored.
	return date.getUTCFullYear() > 9999 ? "Choose an earlier time." : null;
}

/** Names the block for what a link can't open; null for anything else. */
export function notALinkText(typed: string): string | null {
	const text = typed.trim();
	if (/^mailto:/i.test(text) || /^[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(text)) {
		return "A link can't open an email address. Add a Contact form or a Contact card instead.";
	}
	// Dots count too, as in 503.555.0142. Four dotted groups are read as an IP address, a mistyped
	// one too (256.10.0.1), unless a group has a 0 before another digit, as in 079.555.01.23.
	const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(text) && !/(^|\.)0\d/.test(text);
	if (
		/^tel:/i.test(text) ||
		(/^\+?[\d\s().-]+$/.test(text) && !isIpAddress && text.replace(/\D/g, "").length >= 7)
	) {
		return "A link can't call a number. Add a Contact card instead.";
	}
	return null;
}

/**
 * Every wrong value, by the id of its control, in form order. The rules are the
 * server's. A blank field is never wrong: a block may miss a part. `saved` is the
 * block the values were read from.
 */
export function blockErrors(
	type: string,
	values: BlockValues,
	saved?: Partial<Block>,
): Record<string, string> {
	const errors: Record<string, string> = {};
	const add = (id: string, message: string | null | undefined) => {
		if (message && !errors[id]) errors[id] = message;
	};
	const addTitle = () => add("edit-title", fieldError(titleSchema, values.title));
	const addressError = (url: string, input: { url: string } | { embedUrl: string }) => {
		if (!url) return null;
		const problem = newAddressProblem(input, saved);
		return fieldError(httpUrlSchema, url) ?? (problem && WEB_ADDRESS_TEXT[problem]);
	};
	const embedError = () => {
		const { embedType, embedUrl } = values;
		const error = addressError(embedUrl, { embedUrl }) ?? validateEmbedUrl(embedType, embedUrl);
		if (!error || !saved || !isSavedLogin("edit-embed-url", embedUrl, saved)) return error;
		// The server looks at it again only together with another service.
		return embedType === (saved.embedType ?? "") ? null : WEB_ADDRESS_TEXT.login;
	};

	const known = knownType(type);
	const config = parseConfig(values.config);
	const wrong = known && config ? settingErrors(known, config, saved) : {};
	const controls = known && config ? configControls(known, config) : {};

	if (!TITLE_LAST.has(type) && type !== "embed" && type !== "connect") addTitle();
	const addUrl = () =>
		add("edit-url", notALinkText(values.url) ?? addressError(values.url, { url: values.url }));
	if (type === "link") addUrl();
	if (type === "embed") {
		// Without a service the page would frame the address as it is, and most sites refuse that.
		const isStored = !saved?.embedType && !!saved?.embedUrl && saved.embedUrl === values.embedUrl;
		if (values.embedUrl && !values.embedType && !isStored) {
			add("edit-embed-type", "Choose a service for this link.");
		}
		add("edit-embed-url", embedError());
		addTitle();
	}
	if (type === "connect") addTitle();
	const isLook = (id: string) => Object.values(LOOK).includes(id);
	const addControls = (which: (id: string) => boolean) => {
		for (const [key, id] of Object.entries(controls)) if (which(id)) add(id, wrong[key]);
	};
	addControls((id) => !isLook(id));
	if (type === "image") addUrl();
	addControls(isLook);
	if (TITLE_LAST.has(type)) addTitle();

	add("edit-start", timeError(values.scheduledStart, saved?.scheduledStart));
	add("edit-end", timeError(values.scheduledEnd, saved?.scheduledEnd));
	const { scheduledStart, scheduledEnd } = blockColumns(values, saved);
	if (scheduledStart && scheduledEnd && scheduledStart >= scheduledEnd) {
		add("edit-end", "Choose an end time after the start time.");
	}

	if (!config) {
		add(
			"edit-config",
			isJson(values.config)
				? 'This needs to be a JSON object, like {"key": "value"}. Fix it or clear it, then save.'
				: "This isn't valid JSON. Fix it or clear it, then save.",
		);
	}
	if (values.config.length > MAX_BLOCK_CONFIG_LENGTH) {
		add(
			"edit-config",
			`Shorten this to ${MAX_BLOCK_CONFIG_LENGTH.toLocaleString("en-US")} characters or fewer.`,
		);
	}
	// A wrong setting without a control of its own can only be put right in Advanced.
	const other = Object.entries(wrong).find(([key]) => !controls[key]);
	if (other) add("edit-config", `${other[0]}: ${other[1]}`);
	return errors;
}

function isJson(value: string): boolean {
	try {
		JSON.parse(value);
		return true;
	} catch {
		return false;
	}
}

// ── Form types of the contact form ──────────────────────────────────────────

interface FormType {
	label: string;
	buttonText: string;
	successMessage: string;
	asksWhereMet: boolean;
	/** Starting words of earlier versions, by field. */
	old: { buttonText?: string; successMessage?: string };
}

/** Without a prototype, so a stored type like "constructor" finds nothing. */
export const FORM_TYPES: Record<string, FormType> = Object.assign(Object.create(null), {
	contact: {
		label: "Contact form",
		buttonText: "Contact me",
		successMessage: "Thanks. Your message was sent.",
		asksWhereMet: false,
		old: { buttonText: "Contact Me", successMessage: "Thanks for reaching out!" },
	},
	connect: {
		label: "Networking",
		buttonText: "Connect with me",
		successMessage: "Thanks for connecting.",
		asksWhereMet: true,
		old: { buttonText: "Connect with Me", successMessage: "Thanks for connecting!" },
	},
	feedback: {
		label: "Feedback",
		buttonText: "Send feedback",
		successMessage: "Thanks for your feedback.",
		asksWhereMet: false,
		old: { buttonText: "Leave Feedback", successMessage: "Thanks for your feedback!" },
	},
	rsvp: {
		label: "RSVP",
		buttonText: "RSVP",
		successMessage: "Thanks. Your RSVP was sent.",
		asksWhereMet: false,
		old: { successMessage: "Your RSVP has been received!" },
	},
} satisfies Record<string, FormType>);

/**
 * What changes with the form type. The words and the question move to the new
 * type's start only where they are empty or still the old type's start.
 */
export function switchFormType(
	config: Record<string, unknown>,
	next: string,
): Record<string, unknown> {
	const from = FORM_TYPES[String(config.preset ?? "contact")];
	const to = FORM_TYPES[next];
	if (!to) return {};
	const isUntouched = (key: "buttonText" | "successMessage") => {
		const value = typeof config[key] === "string" ? config[key].trim() : "";
		return !value || value === from?.[key] || value === from?.old[key];
	};
	return {
		preset: next,
		...(isUntouched("buttonText") && { buttonText: to.buttonText }),
		...(isUntouched("successMessage") && { successMessage: to.successMessage }),
		...((!from || shouldAskWhereMet(config) === from.asksWhereMet) && {
			showWhereMet: to.asksWhereMet,
		}),
	};
}
