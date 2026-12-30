// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@linkden/env/web", () => ({}));
vi.mock("@opennextjs/cloudflare", () => ({ initOpenNextCloudflareForDev: vi.fn() }));
afterEach(() => {
	vi.unstubAllEnvs();
	vi.resetModules();
});

describe("noindex header", () => {
	it.each([
		["legacy", "/admin/:path*"],
		["split", "/(.*)"],
	])("in %s mode covers exactly %s", async (mode, source) => {
		vi.stubEnv("LINKDEN_SERVING_MODE", mode);
		const config = (await import("../../../next.config")).default;
		const rules = (await config.headers?.()) ?? [];
		const robots = rules.flatMap((rule) =>
			rule.headers
				.filter((header) => header.key === "X-Robots-Tag")
				.map((header) => [rule.source, header.value]),
		);
		expect(robots).toEqual([[source, "noindex, nofollow"]]);
	});
});

it("asks for the color scheme without making a first visit load twice", async () => {
	const config = (await import("../../../next.config")).default;
	const home = ((await config.headers?.()) ?? []).filter((rule) => rule.source === "/");
	expect(home.flatMap((rule) => rule.headers.map((header) => header.key))).toEqual(["Accept-CH"]);
});
