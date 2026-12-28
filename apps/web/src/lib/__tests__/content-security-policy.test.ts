// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@linkden/env/web", () => ({}));
vi.mock("@opennextjs/cloudflare", () => ({ initOpenNextCloudflareForDev: vi.fn() }));
afterEach(() => {
	vi.unstubAllEnvs();
	vi.resetModules();
});

const SCRIPTS =
	"https://challenges.cloudflare.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://js.hcaptcha.com https://*.hcaptcha.com";

const CONNECT =
	"'self' blob: https://profile.example.test https://challenges.cloudflare.com https://www.google.com/recaptcha/ https://hcaptcha.com https://*.hcaptcha.com";

describe("Next content security policy", () => {
	it.each([
		["production", "", ""],
		["development", " 'unsafe-eval'", " http://localhost:*"],
	])("sends the exact %s policy", async (mode, evalSource, devConnect) => {
		vi.stubEnv("NODE_ENV", mode);
		vi.stubEnv("LINKDEN_SERVING_MODE", "legacy");
		vi.stubEnv("NEXT_PUBLIC_SERVER_URL", "https://profile.example.test/");
		const config = (await import("../../../next.config")).default;
		const rules = await config.headers?.();
		const policies = rules
			?.flatMap((rule) => rule.headers)
			.filter((header) => header.key === "Content-Security-Policy")
			.map((header) => header.value);
		expect(policies).toEqual([
			`default-src 'self'; script-src 'self' 'unsafe-inline'${evalSource} ${SCRIPTS}; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://hcaptcha.com https://*.hcaptcha.com; img-src 'self' data: blob: https:; frame-src https:; connect-src ${CONNECT}${devConnect}; worker-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';`,
		]);
	});

	it("pins HTTPS for this host only, isolates the opener and hides the framework", async () => {
		vi.stubEnv("LINKDEN_SERVING_MODE", "legacy");
		const config = (await import("../../../next.config")).default;
		const all = (await config.headers?.())?.find((rule) => rule.source === "/(.*)");
		expect(all?.headers).toEqual(
			expect.arrayContaining([
				{ key: "Strict-Transport-Security", value: "max-age=31536000" },
				{ key: "Cross-Origin-Opener-Policy", value: "same-origin" },
			]),
		);
		expect(config.poweredByHeader).toBe(false);
	});
});
