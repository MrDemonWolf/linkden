import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils/trpc", () => ({ trpc: {} }));

import {
	addRow,
	editedFields,
	listed,
	mergeRows,
	moveRow,
	patchRow,
	rowErrors,
	type SocialDraft,
	type SocialRow,
	socialUpdate,
	toRows,
} from "../social-drafts";

const row = (slug: SocialRow["slug"], url = `https://${slug}.test/me`, isActive = true) => ({
	slug,
	url,
	isActive,
});
const SAVED: SocialRow[] = [row("x"), row("github"), row("instagram"), row("tiktok")];
const slugs = (rows: readonly SocialDraft[]) => listed(rows).map((r) => r.slug);
/** What the form keeps when the server answers with something newer. */
const refresh = (rows: readonly SocialDraft[], next: SocialRow[], base = SAVED) =>
	mergeRows(rows, next, new Set(editedFields(rows, base)));

describe("the order of the page", () => {
	it("sorts by addedAt, then slug, and leaves out networks it doesn't know", () => {
		const list = [
			{ ...row("github"), addedAt: "2026-02-01T00:00:00.000Z" },
			{ ...row("x"), addedAt: "2026-01-01T00:00:00.000Z" },
			{ ...row("facebook"), addedAt: "2026-02-01T00:00:00.000Z" },
			{ slug: "myspace", url: "https://m.test", isActive: true, addedAt: "2025-01-01T00:00:00Z" },
		];
		expect(slugs(toRows(list))).toEqual(["x", "facebook", "github"]);
	});

	it("moves a network one place, or to either end, and not past them", () => {
		expect(slugs(moveRow(SAVED, "github", "up"))).toEqual(["github", "x", "instagram", "tiktok"]);
		expect(slugs(moveRow(SAVED, "github", "down"))).toEqual(["x", "instagram", "github", "tiktok"]);
		expect(slugs(moveRow(SAVED, "tiktok", "top"))).toEqual(["tiktok", "x", "github", "instagram"]);
		expect(slugs(moveRow(SAVED, "x", "bottom"))).toEqual(["github", "instagram", "tiktok", "x"]);
		expect(moveRow(SAVED, "x", "up")).toBe(SAVED);
		expect(moveRow(SAVED, "tiktok", "bottom")).toBe(SAVED);
	});

	it("moves past a removed network, which stays at its number in the list", () => {
		const without = patchRow(SAVED, "github", { isRemoved: true });
		const moved = moveRow(without, "instagram", "up");
		expect(slugs(moved)).toEqual(["instagram", "x", "tiktok"]);
		expect(slugs(patchRow(moved, "github", { isRemoved: false }))).toEqual([
			"instagram",
			"github",
			"x",
			"tiktok",
		]);
		// Moved away and back: nothing has changed, so Undo gives the saved order.
		const back = patchRow(moveRow(moved, "instagram", "down"), "github", { isRemoved: false });
		expect(slugs(back)).toEqual(slugs(SAVED));
		expect(editedFields(back, SAVED)).toEqual([]);
		// The other way, and past more than one row.
		const down = patchRow(moveRow(without, "x", "bottom"), "github", { isRemoved: false });
		expect(slugs(down)).toEqual(["instagram", "github", "tiktok", "x"]);
	});

	it("puts networks back where they were, whichever comes back first", () => {
		let rows: readonly SocialDraft[] = patchRow(SAVED, "github", { isRemoved: true });
		rows = patchRow(rows, "instagram", { isRemoved: true });
		expect(slugs(rows)).toEqual(["x", "tiktok"]);
		for (const order of [["github", "instagram"] as const, ["instagram", "github"] as const]) {
			const back = order.reduce<readonly SocialDraft[]>(
				(all, slug) => patchRow(all, slug, { isRemoved: false }),
				rows,
			);
			expect(slugs(back)).toEqual(slugs(SAVED));
			expect(editedFields(back, SAVED)).toEqual([]);
		}
	});
});

describe("what a save sends", () => {
	it("sends nothing for an untouched list, also after a late or newer load", () => {
		expect(socialUpdate(SAVED, SAVED)).toEqual({ changes: [] });
		const newer = [row("x", "https://x.test/new"), ...SAVED.slice(1)];
		expect(refresh(SAVED, newer)).toEqual(newer);
	});

	it("sends an edit or a removal without the order", () => {
		const rows = patchRow(patchRow(SAVED, "x", { isActive: false }), "github", { isRemoved: true });
		expect(socialUpdate(rows, SAVED)).toEqual({
			changes: [{ slug: "github", url: "", isActive: false }, row("x", undefined, false)],
		});
	});

	it("sends every listed network in order after a move or an add", () => {
		expect(socialUpdate(moveRow(SAVED, "tiktok", "top"), SAVED)).toEqual({
			changes: [],
			order: ["tiktok", "x", "github", "instagram"],
		});
		expect(socialUpdate(addRow(SAVED, "youtube", "https://y.test"), SAVED)).toEqual({
			changes: [row("youtube", "https://y.test")],
			order: ["x", "github", "instagram", "tiktok", "youtube"],
		});
	});

	it("puts a network that was removed and added again last", () => {
		const rows = addRow(patchRow(SAVED, "x", { isRemoved: true }), "x", row("x").url);
		expect(socialUpdate(rows, SAVED)).toEqual({
			changes: [],
			order: ["github", "instagram", "tiktok", "x"],
		});
	});
});

describe("newer values from the server", () => {
	it("keeps the edited field and takes the other one", () => {
		const newer = [row("x", "https://x.test/new", false), ...SAVED.slice(1)];
		expect(refresh(patchRow(SAVED, "x", { url: "https://x.test/mine" }), newer)[0]).toEqual(
			row("x", "https://x.test/mine", false),
		);
		expect(refresh(patchRow(SAVED, "github", { isActive: false }), newer)[0]).toEqual(newer[0]);
	});

	it("counts adding and removing as an edit of the address and the switch", () => {
		expect(editedFields(addRow(SAVED, "youtube", "https://y.test"), SAVED)).toEqual([
			"youtube.url",
			"youtube.isActive",
		]);
		const removed = patchRow(SAVED, "x", { isRemoved: true });
		expect(editedFields(removed, SAVED)).toEqual(["x.url", "x.isActive"]);
		const newer = [row("x", "https://x.test/new"), ...SAVED.slice(1)];
		expect(slugs(refresh(removed, newer))).not.toContain("x");
	});

	it("keeps an edited network that was removed elsewhere, whole", () => {
		const rows = refresh(patchRow(SAVED, "x", { isActive: false }), SAVED.slice(1));
		expect(rows).toContainEqual(row("x", undefined, false));
		expect(slugs(refresh(SAVED, SAVED.slice(1)))).toEqual(["github", "instagram", "tiktok"]);
	});

	it("takes the newer order, unless it was changed here", () => {
		const newer = [...SAVED].reverse();
		expect(slugs(refresh(SAVED, newer))).toEqual(slugs(newer));
		expect(slugs(refresh(moveRow(SAVED, "github", "up"), [...newer, row("etsy")]))).toEqual([
			"github",
			"x",
			"instagram",
			"tiktok",
			"etsy",
		]);
	});
});

it("names the network in the error of an empty field, and lists errors in page order", () => {
	const rows: SocialDraft[] = [
		row("github", "https://github.com/a b"),
		row("mastodon", "not an address"),
		row("x", " "),
		{ ...row("etsy", ""), isRemoved: true },
	];
	expect(Object.entries(rowErrors(rows))).toEqual([
		["github", "Enter a username, like ada, or your GitHub link."],
		["mastodon", "Enter your whole handle, like @ada@mastodon.social, or your Mastodon link."],
		["x", "Add your X link, or remove X."],
	]);
});

it("gives a saved address that the rule refuses no error until it is edited", () => {
	const saved = [row("github", "https://instagram.com/ada")];
	expect(rowErrors(saved, saved)).toEqual({});
	expect(rowErrors(patchRow(saved, "github", { isActive: false }), saved)).toEqual({});
	expect(rowErrors(saved)).toHaveProperty("github");
	const edited = patchRow(saved, "github", { url: "https://instagram.com/grace" });
	expect(rowErrors(edited, saved)).toEqual({
		github: "This link goes to Instagram. Enter a username, like ada, or your GitHub link.",
	});
});

it("keeps the place of a network that was removed here and elsewhere, for Undo", () => {
	const removed = patchRow(SAVED, "github", { isRemoved: true });
	const without = SAVED.filter((r) => r.slug !== "github");
	expect(refresh(removed, without).map((r) => r.slug)).toEqual([
		"x",
		"github",
		"instagram",
		"tiktok",
	]);
	const first = patchRow(SAVED, "x", { isRemoved: true });
	expect(refresh(first, SAVED.slice(1))[0]?.slug).toBe("x");
});
