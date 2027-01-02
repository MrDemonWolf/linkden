import { db } from "@linkden/db";
import { socialNetwork } from "@linkden/db/schema/index";
import { socialBrandMap } from "@linkden/ui/social-brands";
import { socialAddressProblem, updateSocialSchema } from "@linkden/validators/social";
import { TRPCError } from "@trpc/server";
import { asc, eq, inArray } from "drizzle-orm";
import { protectedProcedure, router } from "../index";
import { runBatch } from "../utils/settings";

export const socialRouter = router({
	list: protectedProcedure.query(async () => {
		return db.select().from(socialNetwork).orderBy(asc(socialNetwork.slug));
	}),

	updateBulk: protectedProcedure.input(updateSocialSchema).mutation(async ({ input }) => {
		// Slug + http(s) URL are enforced by the schema. An empty URL clears the
		// network; otherwise upsert so an inactive row keeps its URL. All writes
		// land in one atomic batch.
		const { changes, order } = input;
		const wrong = changes.filter(({ slug, url }) => url && socialAddressProblem(slug, url));
		if (wrong.length > 0) {
			// An address saved before the rule may stay: a move or a switch sends it again.
			const slugs = wrong.map(({ slug }) => slug);
			const rows = await db
				.select({ slug: socialNetwork.slug, url: socialNetwork.url })
				.from(socialNetwork)
				.where(inArray(socialNetwork.slug, slugs));
			const saved = new Map(rows.map(({ slug, url }) => [slug, url]));
			const refused = wrong.find(({ slug, url }) => saved.get(slug) !== url);
			if (refused)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: `Check your ${socialBrandMap.get(refused.slug)?.name} link.`,
				});
		}
		await runBatch([
			...changes.map(({ slug, url, isActive }) =>
				url
					? db
							.insert(socialNetwork)
							.values({ slug, url, isActive })
							.onConflictDoUpdate({ target: socialNetwork.slug, set: { url, isActive } })
					: db.delete(socialNetwork).where(eq(socialNetwork.slug, slug)),
			),
			// The page sorts by addedAt. Places 1, 2, 3 as milliseconds stay ahead of
			// the current time a network added later gets, so that one lands last.
			...(order ?? []).map((slug, index) =>
				db
					.update(socialNetwork)
					.set({ addedAt: new Date(index + 1) })
					.where(eq(socialNetwork.slug, slug)),
			),
		]);
		return { success: true };
	}),
});
