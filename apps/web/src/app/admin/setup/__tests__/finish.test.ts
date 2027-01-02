import { describe, expect, it } from "vitest";
import { type FinishFacts, finishView } from "../finish";

const LOCAL = { address: "http://localhost:3001", isLocal: true };
const REMOTE = { address: "https://links.example.com", isLocal: false };
const REASON = "No publisher is connected.";

const facts = (
	mode: "direct" | "static",
	hasLink: boolean | null,
	available = true,
): FinishFacts => ({
	publishing: { mode, available, unavailableReason: available ? null : REASON },
	hasLink,
});

describe("the finish screen", () => {
	it.each([
		[
			"loading",
			null,
			REMOTE,
			"Setup is finished",
			"Checking your publishing setup…",
			null,
			"editor",
		],
		[
			"status failed",
			{ publishing: null, hasLink: true },
			REMOTE,
			"Setup is finished",
			"Couldn't check your publishing setup.",
			"retry",
			"editor",
		],
		[
			"direct, local",
			facts("direct", true),
			LOCAL,
			"Your page is ready",
			"It runs on this computer at http://localhost:3001. Other people can't open it yet.",
			"view",
			"add-more",
		],
		[
			"direct",
			facts("direct", true),
			REMOTE,
			"Your page is ready",
			"Open https://links.example.com to see what visitors see.",
			"view",
			"add-more",
		],
		[
			"static, available",
			facts("static", true),
			REMOTE,
			"Setup is finished",
			"Visitors will see your page after you publish it from the editor.",
			"editor",
			null,
		],
		[
			"static, not available",
			facts("static", true, false),
			REMOTE,
			"Setup is finished",
			`Visitors won't see your page yet. ${REASON}`,
			"editor",
			null,
		],
		// Without a published block.
		[
			"direct, no link",
			facts("direct", false),
			REMOTE,
			"Your page is ready",
			"Open https://links.example.com to see what visitors see.",
			"add-first",
			"view",
		],
		[
			"static, available, no link",
			facts("static", false),
			REMOTE,
			"Setup is finished",
			"Add a link, then publish from the editor.",
			"add-first",
			null,
		],
		[
			"static, not available, no link",
			facts("static", false, false),
			REMOTE,
			"Setup is finished",
			`Visitors won't see your page yet. ${REASON}`,
			"add-first",
			null,
		],
		// The blocks could not be read: the table as it is.
		[
			"direct, blocks failed",
			facts("direct", null),
			REMOTE,
			"Your page is ready",
			"Open https://links.example.com to see what visitors see.",
			"view",
			"add-more",
		],
	] as const)("%s", (_case, state, site, title, text, primary, secondary) => {
		const view = finishView(state, site);
		expect(view).toMatchObject({ title, text, primary, secondary });
		expect(view.canCopy).toBe(!site.isLocal && text.includes(site.address));
		expect(`${view.title} ${view.text}`).not.toMatch(/\blive\b/i);
	});
});
