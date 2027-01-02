import { stripHtml } from "@linkden/api/utils/sanitize";
import { httpUrlSchema } from "@linkden/validators/blocks";
import { LINKSTACK_LIMITS } from "@linkden/validators/linkstack";
import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";

/** What LinkDen keeps of a name and a bio. The server cuts the rest off without a word. */
export const NAME_MAX = SETTING_REGISTRY.profile_name?.maxLength ?? LINKSTACK_LIMITS.name;
export const BIO_MAX = SETTING_REGISTRY.bio?.maxLength ?? LINKSTACK_LIMITS.description;

// A LinkStack "Export all data" file is untrusted JSON straight from another
// app's database: `button_id` is a number (a row id in LinkStack's own buttons
// table), `type` is a string, and unset columns are `null`. Sending it raw made
// backup.importLinkStack reject the whole file. The wizard sends only the
// fields the importer uses, as the types it accepts.

export interface LinkStackLinkPayload {
	link: string;
	title?: string;
	button_id?: string;
	order?: number;
}

export interface LinkStackPayload {
	littlelink_name?: string;
	littlelink_description?: string;
	theme?: string;
	links: LinkStackLinkPayload[];
}

export interface PreparedLinkStackImport {
	payload: LinkStackPayload;
	/** Links in the file that have any URL at all. */
	linksFound: number;
	/** Of those, how many the importer drops (only http/https become blocks). */
	linksSkipped: number;
	/** The file's text is longer than LinkDen keeps, so the payload holds its start. */
	isNameCut: boolean;
	isBioCut: boolean;
}

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null;

/** A non-blank string, clamped to the importer's bound; anything else (null, numbers) is unset. */
function text(value: unknown, max: number): string | undefined {
	return typeof value === "string" && value.trim() ? value.slice(0, max) : undefined;
}

/** Profile text as it will be saved: LinkStack writes a bio as HTML, and LinkDen keeps plain text. */
const plain = (value: unknown) => (typeof value === "string" ? stripHtml(value).trim() : "");

export function prepareLinkStackImport(raw: Obj & { links: unknown[] }): PreparedLinkStackImport {
	const withUrl = raw.links
		.filter(isObject)
		.map((row) => ({ row, link: typeof row.link === "string" ? row.link.trim() : "" }))
		.filter((l) => l.link !== "");
	const importable = withUrl.filter((l) => httpUrlSchema.safeParse(l.link).success);

	const name = plain(raw.littlelink_name);
	const bio = plain(raw.littlelink_description);
	return {
		payload: {
			littlelink_name: text(name, NAME_MAX),
			littlelink_description: text(bio, BIO_MAX),
			theme: text(raw.theme, LINKSTACK_LIMITS.theme),
			links: importable.map(({ row, link }) => ({
				link,
				title: text(row.title, LINKSTACK_LIMITS.title),
				// A numeric id names a row in LinkStack's buttons table, not a network;
				// only a string id ("github") can be mapped to an icon.
				button_id: text(row.button_id, LINKSTACK_LIMITS.buttonId),
				order: typeof row.order === "number" && Number.isFinite(row.order) ? row.order : undefined,
			})),
		},
		linksFound: withUrl.length,
		linksSkipped: withUrl.length - importable.length,
		isNameCut: name.length > NAME_MAX,
		isBioCut: bio.length > BIO_MAX,
	};
}
