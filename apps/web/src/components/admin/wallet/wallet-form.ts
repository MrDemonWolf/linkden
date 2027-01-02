import { stripHtml } from "@linkden/api/utils/sanitize";
import {
	PASS_FIELD_LIMITS,
	PASS_TEMPLATE_PRESETS,
	type PassField,
	type PassTemplatePreset,
	parsePassFieldsJson,
	parsePassLocationsJson,
	seedFromPreset,
	type WalletConfig,
} from "@linkden/validators/wallet";
import type { PassZone } from "@/components/admin/wallet-pass-preview";
import { isoToLocal, localToIso } from "@/lib/format";
import { normalizeHex } from "@/lib/validate";

/** The groups of pass fields, in page order. */
export const ZONES = ["header", "primary", "secondary", "auxiliary", "back"] as const;

export const ZONE_NAMES: Record<PassZone, string> = {
	header: "Header",
	primary: "Main",
	secondary: "Second row",
	auxiliary: "Third row",
	back: "Back of pass",
};

/** Tells places apart on screen. A symbol, so it is never compared with the server and never sent. */
export const PLACE_ID: unique symbol = Symbol("place id");

/** One place, as typed. */
export interface Place {
	latitude: string;
	longitude: string;
	relevantText: string;
	[PLACE_ID]?: string;
}

let placeCount = 0;
export const newPlace = (): Place => ({
	latitude: "",
	longitude: "",
	relevantText: "",
	[PLACE_ID]: `new-${++placeCount}`,
});

const samePlace = (a: Place | undefined, b: Place | undefined) =>
	JSON.stringify(a) === JSON.stringify(b);

/**
 * Two lists of places that were changed on both sides, joined place by place.
 * Undefined when one side added or removed a place, or both changed the same one.
 */
export function combinePlaces(
	base: readonly Place[],
	mine: readonly Place[],
	theirs: readonly Place[],
): Place[] | undefined {
	if (mine.length !== base.length || theirs.length !== base.length) return undefined;
	const joined: Place[] = [];
	for (const [index, place] of mine.entries()) {
		const other = theirs[index];
		if (!other) return undefined;
		if (samePlace(place, base[index])) joined.push(other);
		else if (samePlace(other, base[index]) || samePlace(other, place)) joined.push(place);
		else return undefined;
	}
	return joined;
}

/** A pass field on screen. The id stays the same through edits, moves and saves. */
export interface PassRow extends PassField {
	id: string;
}

/** What a template can replace, for its Undo. */
export interface TemplateFields {
	templatePreset: PassTemplatePreset;
	rows: Record<PassZone, PassRow[]>;
}

interface PassDetails {
	templatePreset: PassTemplatePreset;
	organizationName: string;
	passDescription: string;
	backgroundColor: string;
	foregroundColor: string;
	labelColor: string;
	logoUrl: string;
	iconUrl: string;
	thumbnailUrl: string;
	stripUrl: string;
	showQrCode: boolean;
	/** A `datetime-local` value, "" when there is none. */
	relevantDate: string;
	places: Place[];
}

type OrderName = `order.${PassZone}`;
type RowName = `row.${string}`;

/**
 * The pass design as flat fields. Every label and value of a pass field is a
 * field of its own (`row.back.label.0:about`), and so is the order of each group,
 * because each is compared by itself with what another tab saved. A deleted row
 * keeps its names with `undefined`, so that a refresh does not bring it back.
 */
export type WalletForm = PassDetails &
	Record<OrderName, string[]> & { [name: RowName]: string | undefined };

type RowPart = "label" | "value";
const PARTS: readonly RowPart[] = ["label", "value"];

export const rowName = (zone: PassZone, id: string, part: RowPart): RowName =>
	`row.${zone}.${part}.${id}`;
export const orderName = (zone: PassZone): OrderName => `order.${zone}`;

/** `0:about`: how often the key came before, then the key. Restored data can repeat one. */
function rowsOf(fields: PassField[]): PassRow[] {
	const seen = new Map<string, number>();
	return fields.map((field) => {
		const count = seen.get(field.key) ?? 0;
		seen.set(field.key, count + 1);
		return { ...field, id: `${count}:${field.key}` };
	});
}

const keyOf = (id: string) => id.slice(id.indexOf(":") + 1);

const rowIds = (form: WalletForm, zone: PassZone): string[] => {
	const ids = new Set<string>();
	for (const part of PARTS) {
		const prefix = rowName(zone, "", part);
		for (const name of Object.keys(form)) {
			if (name.startsWith(prefix) && form[name as RowName] !== undefined) {
				ids.add(name.slice(prefix.length));
			}
		}
	}
	return [...ids];
};

/**
 * The fields of a group in order. One that is missing from the order stands last:
 * it was edited here and deleted elsewhere, or the other way round, and is not lost.
 */
export function readRows(form: WalletForm, zone: PassZone): PassRow[] {
	const present = rowIds(form, zone);
	const order = form[orderName(zone)].filter((id) => present.includes(id));
	return [...new Set([...order, ...present])].map((id) => ({
		id,
		key: keyOf(id),
		label: form[rowName(zone, id, "label")] ?? "",
		value: form[rowName(zone, id, "value")] ?? "",
	}));
}

/** The change that makes `rows` the fields of a group. */
export function writeRows(
	form: WalletForm,
	zone: PassZone,
	rows: readonly PassRow[],
): Partial<WalletForm> {
	const gone = Object.fromEntries(
		rowIds(form, zone).flatMap((id) => PARTS.map((part) => [rowName(zone, id, part), undefined])),
	);
	const present = Object.fromEntries(
		rows.flatMap((row) => PARTS.map((part) => [rowName(zone, row.id, part), row[part]])),
	);
	const order = { [orderName(zone)]: rows.map((row) => row.id) };
	return { ...gone, ...present, ...order } as Partial<WalletForm>;
}

export const readTemplate = (form: WalletForm): TemplateFields => ({
	templatePreset: form.templatePreset,
	rows: {
		header: readRows(form, "header"),
		primary: readRows(form, "primary"),
		secondary: readRows(form, "secondary"),
		auxiliary: readRows(form, "auxiliary"),
		back: readRows(form, "back"),
	},
});

export const writeTemplate = (
	form: WalletForm,
	{ templatePreset, rows }: TemplateFields,
): Partial<WalletForm> => ({
	...Object.assign({}, ...ZONES.map((zone) => writeRows(form, zone, rows[zone]))),
	templatePreset,
});

/** A template's own fields. Colors, images, names and signing keys are not part of it. */
export function templateFields(preset: PassTemplatePreset): TemplateFields {
	const seed = seedFromPreset(preset);
	return {
		templatePreset: preset,
		rows: {
			header: rowsOf(seed.headerFields),
			primary: rowsOf(seed.primaryFields),
			secondary: rowsOf(seed.secondaryFields),
			auxiliary: rowsOf(seed.auxiliaryFields),
			back: rowsOf(seed.backFields),
		},
	};
}

/** A new field, with nothing in it yet. */
export function newRow(count: number): PassRow {
	const key = `field${count + 1}_${Date.now()}`;
	return { id: `0:${key}`, key, label: "", value: "" };
}

/**
 * Stored pass fields, shape-checked by the shared lenient parser (a corrupt or
 * hand-edited backup must not crash the editor). A blank key, which no input
 * can fix and the server rejects, gets a placeholder.
 */
export function parseStoredFields(raw: string | undefined, max: number, zone: string): PassField[] {
	return parsePassFieldsJson(raw, max).map((field, index) =>
		field.key ? field : { ...field, key: `${zone}${index + 1}` },
	);
}

/** `wallet.getConfig` as the form shows it. Malformed stored lists read as empty. */
export function parseWallet(config: Partial<Record<string, string>>): WalletForm {
	const details: PassDetails = {
		templatePreset:
			PASS_TEMPLATE_PRESETS.find((preset) => preset === config.wallet_template_preset) ??
			"contact-card",
		organizationName: config.wallet_organization_name ?? "",
		passDescription: config.wallet_pass_description ?? "",
		backgroundColor: config.wallet_background_color ?? "",
		foregroundColor: config.wallet_foreground_color ?? "",
		labelColor: config.wallet_label_color ?? "",
		logoUrl: config.wallet_logo_url ?? "",
		iconUrl: config.wallet_icon_url ?? "",
		thumbnailUrl: config.wallet_thumbnail_url ?? "",
		stripUrl: config.wallet_strip_url ?? "",
		showQrCode: config.wallet_show_qr_code !== "false",
		relevantDate: isoToLocal(config.wallet_relevant_date),
		places: parsePassLocationsJson(config.wallet_locations).map((place, index) => ({
			latitude: String(place.latitude),
			longitude: String(place.longitude),
			relevantText: place.relevantText ?? "",
			[PLACE_ID]: String(index),
		})),
	};
	const empty: WalletForm = {
		...details,
		"order.header": [],
		"order.primary": [],
		"order.secondary": [],
		"order.auxiliary": [],
		"order.back": [],
	};
	const rows = ZONES.map((zone) => {
		const raw = config[`wallet_${zone}_fields`];
		return writeRows(empty, zone, rowsOf(parseStoredFields(raw, PASS_FIELD_LIMITS[zone], zone)));
	});
	return Object.assign(empty, ...rows);
}

const fieldsOf = (form: WalletForm, zone: PassZone): PassField[] =>
	readRows(form, zone).map(({ key, label, value }) => ({ key, label, value }));

/** The whole design as `wallet.updateConfig` takes it. */
function toRequest(form: WalletForm): WalletConfig {
	return {
		templatePreset: form.templatePreset,
		organizationName: form.organizationName,
		passDescription: form.passDescription,
		backgroundColor: form.backgroundColor,
		foregroundColor: form.foregroundColor,
		labelColor: form.labelColor,
		logoUrl: form.logoUrl,
		iconUrl: form.iconUrl,
		thumbnailUrl: form.thumbnailUrl,
		stripUrl: form.stripUrl,
		showQrCode: form.showQrCode,
		relevantDate: localToIso(form.relevantDate),
		headerFields: fieldsOf(form, "header"),
		primaryFields: fieldsOf(form, "primary"),
		secondaryFields: fieldsOf(form, "secondary"),
		auxiliaryFields: fieldsOf(form, "auxiliary"),
		backFields: fieldsOf(form, "back"),
		locations: form.places.map((place) => ({
			latitude: Number(place.latitude),
			longitude: Number(place.longitude),
			relevantText: place.relevantText,
		})),
	};
}

/** Only what differs from the saved design; null when nothing does. */
export function walletChanges(form: WalletForm, saved: WalletForm): WalletConfig | null {
	const base = toRequest(saved);
	const changed = Object.entries(toRequest(form)).filter(
		([name, value]) => JSON.stringify(value) !== JSON.stringify(base[name as keyof WalletConfig]),
	);
	return changed.length > 0 ? Object.fromEntries(changed) : null;
}

/** ` 37.770 ` is the same place as `37.77`. Anything that is no number stays as typed. */
const tidyNumber = (text: string) => {
	const trimmed = text.trim();
	return trimmed !== "" && Number.isFinite(Number(trimmed)) ? String(Number(trimmed)) : trimmed;
};

/** Only spaces is stored as empty, like the server's text settings. */
const storedText = (value: string) => {
	const text = stripHtml(value);
	return text.trim() ? text : "";
};

/** The server takes markup out of these. Doing it here too shows what is saved, and the two compare equal. */
const withoutMarkup = (form: WalletForm): Partial<WalletForm> => ({
	organizationName: storedText(form.organizationName),
	passDescription: storedText(form.passDescription),
	...Object.assign(
		{},
		...ZONES.flatMap((zone) =>
			readRows(form, zone).map(({ id, label, value }) => ({
				[rowName(zone, id, "label")]: stripHtml(label),
				[rowName(zone, id, "value")]: stripHtml(value),
			})),
		),
	),
});

/** Runs at the start of a save. `#abc` becomes `#AABBCC`; text that is no color stays, for the error. */
export const normalizeWallet = (form: WalletForm): WalletForm => ({
	...form,
	...withoutMarkup(form),
	backgroundColor: normalizeHex(form.backgroundColor) ?? form.backgroundColor.trim(),
	foregroundColor: normalizeHex(form.foregroundColor) ?? form.foregroundColor.trim(),
	labelColor: normalizeHex(form.labelColor) ?? form.labelColor.trim(),
	places: form.places.map((place) => ({
		...place,
		relevantText: stripHtml(place.relevantText),
		latitude: tidyNumber(place.latitude),
		longitude: tidyNumber(place.longitude),
	})),
});
