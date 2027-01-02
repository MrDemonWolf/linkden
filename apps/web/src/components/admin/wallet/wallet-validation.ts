import {
	PASS_FIELD_LIMITS,
	passFieldSchema,
	passLocationSchema,
	walletConfigSchema,
} from "@linkden/validators/wallet";
import { isoToLocal, localToIso } from "@/lib/format";
import { fieldError, normalizeHex } from "@/lib/validate";
import { UNFINISHED_DATE } from "./date-time-input";
import {
	orderName,
	PLACE_ID,
	type Place,
	readRows,
	rowName,
	type WalletForm,
	ZONES,
} from "./wallet-form";

// The same rules as wallet.updateConfig, from the shared schemas: one bad row makes
// the server refuse the whole save, so every message names its field here instead.

export const PASS_FIELD_LABEL_MAX = passFieldSchema.shape.label.maxLength ?? 40;
export const PASS_FIELD_VALUE_MAX = passFieldSchema.shape.value.maxLength ?? 200;
export const ORGANIZATION_MAX = 100;
export const DESCRIPTION_MAX = 200;
export const PLACE_TEXT_MAX = 100;

const NOT_A_COLOR = "Enter a color code, like #0FACED, or pick a color with the square.";
const COLORS = ["foregroundColor", "labelColor", "backgroundColor"] as const;

/** Blank is not zero: an empty pair would put the pass in the sea off Africa. */
const coordinate = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

const PLACE_FIELDS = ["latitude", "longitude", "relevantText"] as const;
export type PlaceField = (typeof PLACE_FIELDS)[number];
/** By the place, not its position: a place that moves up doesn't get the errors of a removed one. */
export const placeName = (place: Place, index: number, field: PlaceField) =>
	`places.${place[PLACE_ID] ?? index}.${field}`;

export const blankPlaceNames = ({ places }: Pick<WalletForm, "places">): string[] =>
	places.flatMap((place, index) =>
		PLACE_FIELDS.filter((field) => place[field].trim() === "").map((field) =>
			placeName(place, index, field),
		),
	);

/** Field → message for one place; `{}` when the server would accept it. */
export function placeErrors(place: Place): Partial<Record<PlaceField, string>> {
	const result = passLocationSchema.safeParse({
		latitude: coordinate(place.latitude),
		longitude: coordinate(place.longitude),
		relevantText: place.relevantText,
	});
	if (result.success) return {};
	const wrong = new Set(result.error.issues.map((issue) => issue.path[0]));
	const isBlank = (field: PlaceField) => place[field].trim() === "";
	return {
		...(wrong.has("latitude") && {
			latitude: isBlank("latitude") ? "Enter a latitude." : "Enter a latitude from -90 to 90.",
		}),
		...(wrong.has("longitude") && {
			longitude: isBlank("longitude")
				? "Enter a longitude."
				: "Enter a longitude from -180 to 180.",
		}),
		...(wrong.has("relevantText") && {
			relevantText: `Shorten this to ${PLACE_TEXT_MAX} characters or fewer.`,
		}),
	};
}

/** Every field the server would refuse, in page order, with its message. */
export function walletErrors(form: WalletForm): Record<string, string> {
	const errors: Record<string, string> = {};
	const add = (name: string, message: string | null | undefined) => {
		if (message) errors[name] = message;
	};
	const { shape } = walletConfigSchema;
	add("organizationName", fieldError(shape.organizationName, form.organizationName));
	add("passDescription", fieldError(shape.passDescription, form.passDescription));

	for (const zone of ZONES) {
		const rows = readRows(form, zone);
		const limit = PASS_FIELD_LIMITS[zone];
		// Only when a field was added here and another one elsewhere.
		if (rows.length > limit) {
			const extra = rows.length - limit;
			add(
				orderName(zone),
				`Only ${limit} ${limit === 1 ? "field fits" : "fields fit"} here. Delete ${extra}.`,
			);
		}
		for (const { id, label, value } of rows) {
			add(rowName(zone, id, "label"), fieldError(passFieldSchema.shape.label, label));
			add(rowName(zone, id, "value"), fieldError(passFieldSchema.shape.value, value));
		}
	}

	form.places.forEach((place, index) => {
		const wrong = placeErrors(place);
		for (const field of PLACE_FIELDS) add(placeName(place, index, field), wrong[field]);
	});
	// A time the clocks skip, or a half-typed year, would be saved as another one, or as none.
	const date = form.relevantDate;
	if (date === UNFINISHED_DATE) {
		add("relevantDate", "Enter the whole date and time, or clear it.");
	} else if (date !== "" && isoToLocal(localToIso(date)) !== date.slice(0, 16)) {
		const year = new Date(date).getFullYear();
		add(
			"relevantDate",
			// The block editor's two sentences.
			year >= 1000 && year <= 9999
				? "The clocks skip this time that day. Choose another time."
				: "Enter a year with four digits.",
		);
	}
	for (const color of COLORS) {
		if (form[color].trim() && !normalizeHex(form[color])) errors[color] = NOT_A_COLOR;
	}
	return errors;
}

export type WalletTab = "details" | "images" | "when" | "colors" | "background";

/** The tab that holds a field. */
export function tabOf(name: string): WalletTab {
	if (name === "backgroundColor" || name === "stripUrl") return "background";
	if (name === "foregroundColor" || name === "labelColor") return "colors";
	if (name === "relevantDate" || name.startsWith("places.")) return "when";
	if (name.endsWith("Url")) return "images";
	return "details";
}
