import { describe, expect, it } from "vitest";
import { PUBLICATION_CONTENT_FAILURES } from "../publication";

describe("publication content failures", () => {
	it.each(Object.entries(PUBLICATION_CONTENT_FAILURES))(
		"%s uses the words and page names the admin shows",
		(_code, message) => {
			expect(message).not.toMatch(/vCard|CAPTCHA|SEO|Integrations|\u203a/);
		},
	);
});
