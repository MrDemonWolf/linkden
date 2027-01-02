/** The row to go to when `gone` leave the list: the one after `id`, else the one before it. */
export function neighborOf(
	ids: readonly string[],
	id: string,
	gone: ReadonlySet<string>,
): string | null {
	const index = ids.indexOf(id);
	if (index < 0) return null;
	const stays = (other: string) => other !== id && !gone.has(other);
	return ids.slice(index).find(stays) ?? ids.slice(0, index).findLast(stays) ?? null;
}
