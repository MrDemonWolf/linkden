import { describe, expect, it } from "vitest";
import { countLiveLinks, deleteLink } from "../live-links";
import { verification } from "../schema";
import { createTestDb } from "../testing";

describe("countLiveLinks", () => {
	it("counts only the links of the asked kind that still work", async () => {
		const { db } = await createTestDb();
		const inAnHour = new Date(Date.now() + 60 * 60 * 1000);
		const aMinuteAgo = new Date(Date.now() - 60 * 1000);
		const magicLink = '{"type":"magic-link","email":"a@b.co"}';

		await db.insert(verification).values([
			{ id: "reset", identifier: "kX3hashed", value: "u1", expiresAt: inAnHour },
			{ id: "reset_ended", identifier: "pQ7hashed", value: "u1", expiresAt: aMinuteAgo },
			{ id: "two_factor", identifier: "2fa-abc", value: "u1", expiresAt: inAnHour },
			{ id: "trusted", identifier: "trust-device-abc", value: "u1", expiresAt: inAnHour },
			{ id: "other_user", identifier: "zR9hashed", value: "u2", expiresAt: inAnHour },
			{ id: "magic", identifier: "mL2hashed", value: magicLink, expiresAt: inAnHour },
			{ id: "magic_ended", identifier: "nB4hashed", value: magicLink, expiresAt: aMinuteAgo },
		]);

		expect(await countLiveLinks(db, { resetFor: "u1" })).toBe(1);
		expect(await countLiveLinks(db, "magic-link")).toBe(1);
		expect(await countLiveLinks(db, { resetFor: "nobody" })).toBe(0);

		await deleteLink(db, "kX3hashed");
		expect(await countLiveLinks(db, { resetFor: "u1" })).toBe(0);
		expect(await countLiveLinks(db, { resetFor: "u2" })).toBe(1);
	});
});
