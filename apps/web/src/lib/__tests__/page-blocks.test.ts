import { expect, it } from "vitest";
import { preparePageBlocks } from "../page-blocks";

const link = (id: string, url: string | null, icon: string | null = null) => ({
	id,
	type: "link",
	title: id,
	url,
	icon,
	embedType: null,
	embedUrl: null,
	config: "{}",
	position: 0,
});

it.each(["constructor", "__proto__"])(
	"an embed stored as %s doesn't stop the page",
	async (embedType) => {
		const embed = { ...link("old", null), type: "embed", embedType, embedUrl: "https://a.test/e" };
		const [old, next] = await preparePageBlocks([embed, link("next", "https://example.com/")]);
		expect([old?.missing, next?.missing]).toEqual([null, null]);
	},
);

it("puts each block's drawing and what it still needs on the block", async () => {
	const blocks = [
		link("ready", "https://example.com/", "brand:github"),
		link("empty", " "),
		link("unusable", "javascript:alert(1)", "lucide:link"),
		link("unknown icon", "https://example.com/", "lucide:no-such-icon"),
	];
	const [ready, empty, unusable, unknown] = await preparePageBlocks(blocks);
	expect(ready).toMatchObject({ ...blocks[0], missing: null, iconSvg: { kind: "path" } });
	expect(empty?.missing).toBe("address");
	expect(unusable).toMatchObject({ missing: "address", iconSvg: { kind: "lucide" } });
	expect(unknown).toMatchObject({ missing: null, iconSvg: null });
});
