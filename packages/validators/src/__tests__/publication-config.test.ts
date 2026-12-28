import { describe, expect, it } from "vitest";
import { publicationMode } from "../publication";
import {
	PUBLISHING_INCOMPLETE,
	PUBLISHING_NOT_SET_UP,
	publicationConfiguration,
} from "../publication-config";

const configured = {
	PUBLICATION_ENABLED: "true",
	PUBLICATION_TARGET: "staging",
	PUBLICATION_RENDERER_SOURCE_ID: "a".repeat(40),
	PUBLIC_SITE_URL: "https://public.example.com",
	PUBLICATION_GITHUB_TOKEN: "private-test-token",
};

describe("publication configuration", () => {
	it.each([undefined, "", "legacy"])(
		"says saved changes are live when publishing is off and serving is %j",
		(LINKDEN_SERVING_MODE) => {
			for (const PUBLICATION_ENABLED of [undefined, "", "false"])
				expect(publicationConfiguration({ LINKDEN_SERVING_MODE, PUBLICATION_ENABLED })).toEqual({
					enabled: false,
					mode: "direct",
					unavailableReason:
						"Your page updates as soon as you save. Drafts stay off your page until you add them.",
				});
		},
	);

	it.each([
		{ LINKDEN_SERVING_MODE: "split" },
		{ LINKDEN_SERVING_MODE: "SPLIT" },
		{ LINKDEN_SERVING_MODE: "something-new" },
		{ PUBLICATION_ENABLED: "TRUE" },
	])("never claims saved changes are live for %j", (bindings) => {
		expect(publicationConfiguration(bindings)).toEqual({
			enabled: false,
			mode: "static",
			unavailableReason: PUBLISHING_NOT_SET_UP,
		});
	});

	it("is static when publishing is on but incomplete", () => {
		expect(publicationConfiguration({ PUBLICATION_ENABLED: "true" })).toEqual({
			enabled: false,
			mode: "static",
			unavailableReason: PUBLISHING_INCOMPLETE,
		});
	});

	it("is static whenever publishing is on, in either serving mode", () => {
		for (const LINKDEN_SERVING_MODE of [undefined, "legacy", "split"]) {
			const configuration = publicationConfiguration({ ...configured, LINKDEN_SERVING_MODE });
			expect(configuration.enabled).toBe(true);
			expect(publicationMode(configuration)).toBe("static");
		}
	});
});

describe("publicationMode", () => {
	const off = { enabled: false as const, unavailableReason: "Off" };

	it("passes a known mode through and treats anything else as static", () => {
		expect(publicationMode({ ...off, mode: "direct" })).toBe("direct");
		expect(publicationMode({ ...off, mode: "static" })).toBe("static");
		expect(publicationMode({ ...off, mode: "later" as never })).toBe("static");
		expect(publicationMode({ ...off } as never)).toBe("static");
	});
});
