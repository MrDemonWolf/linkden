/** Text limits of the LinkStack importer; the admin wizard clamps to them before sending. */
export const LINKSTACK_LIMITS = {
	name: 100,
	description: 1000,
	theme: 2000,
	title: 200,
	buttonId: 100,
} as const;

/** A LinkStack "Export all data" file: profile keys plus a links array. */
export function isLinkStackExport(
	data: unknown,
): data is Record<string, unknown> & { links: unknown[] } {
	return (
		typeof data === "object" &&
		data !== null &&
		("littlelink_name" in data || "littlelink_description" in data) &&
		"links" in data &&
		Array.isArray(data.links)
	);
}
