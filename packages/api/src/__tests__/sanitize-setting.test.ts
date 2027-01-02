import { describe, expect, it } from "vitest";
import { sanitizeSetting } from "../utils/sanitize-setting";

describe("sanitizeSetting", () => {
	it("rejects unknown keys", () => {
		expect(() => sanitizeSetting("not_a_key", "x")).toThrow(/Unknown setting/);
	});

	it("enum: accepts listed values and empty, rejects anything else", () => {
		expect(sanitizeSetting("theme_preset", "ocean-blue")).toBe("ocean-blue");
		expect(sanitizeSetting("theme_preset", "")).toBe("");
		expect(() => sanitizeSetting("theme_preset", "neon")).toThrow(/Invalid value for theme_preset/);
		expect(() => sanitizeSetting("social_icon_shape", "hexagon")).toThrow();
		expect(() => sanitizeSetting("default_color_mode", "auto")).toThrow();
		expect(() => sanitizeSetting("captcha_provider", "friendly")).toThrow();
		expect(() => sanitizeSetting("contact_delivery", "webhook")).toThrow();
		expect(sanitizeSetting("seo_og_template", "bold")).toBe("bold");
	});

	it("boolean: only the literal strings true/false", () => {
		expect(sanitizeSetting("banner_enabled", "true")).toBe("true");
		expect(sanitizeSetting("verified_badge", "false")).toBe("false");
		for (const v of ["1", "yes", "TRUE", ""]) {
			expect(() => sanitizeSetting("banner_enabled", v), v).toThrow();
		}
	});

	it("text: strips HTML and clamps to maxLength", () => {
		expect(sanitizeSetting("profile_name", "<b>Ada</b>")).toBe("Ada");
		expect(sanitizeSetting("profile_name", "x".repeat(80))).toHaveLength(50);
		expect(sanitizeSetting("consent_banner_text", "x".repeat(600))).toHaveLength(500);
	});

	it("text: only spaces is saved as empty, other spacing stays", () => {
		expect(sanitizeSetting("profile_name", "  ")).toBe("");
		expect(sanitizeSetting("bio", " \n ")).toBe("");
		expect(sanitizeSetting("seo_title", "<b> </b>")).toBe("");
		expect(sanitizeSetting("branding_tos_text", "  Terms ")).toBe("  Terms ");
	});

	it("url/color: empty allowed, malformed rejected", () => {
		expect(sanitizeSetting("avatar_url", "")).toBe("");
		expect(sanitizeSetting("avatar_url", "https://a.b/c.png")).toBe("https://a.b/c.png");
		expect(() => sanitizeSetting("avatar_url", "javascript:alert(1)")).toThrow(/Invalid URL/);
		expect(() => sanitizeSetting("avatar_url", `https://a.b/${"x".repeat(2048)}`)).toThrow();
		// Uploads are stored as origin-relative paths (what POST /api/upload returns);
		// any other relative or protocol-relative value is still rejected.
		expect(sanitizeSetting("avatar_url", "/api/images/avatar/1730000000000.png")).toBe(
			"/api/images/avatar/1730000000000.png",
		);
		for (const relative of ["/avatar.png", "//evil.example/a.png", "/api/images/../x.png"]) {
			expect(() => sanitizeSetting("avatar_url", relative)).toThrow(/Invalid URL/);
		}
		expect(sanitizeSetting("custom_primary", "#0FACED")).toBe("#0FACED");
		expect(() => sanitizeSetting("custom_primary", "red")).toThrow(/#RRGGBB/);
	});

	it("url: refuses the addresses block links refuse", () => {
		for (const value of [
			"https:other.test/a",
			"https:/api/images/avatar/x.png",
			"https:\\other.test/a",
			"data:text/html,x",
			"file:///etc/passwd",
			"not a url",
		]) {
			expect(() => sanitizeSetting("branding_link", value), value).toThrow(/Invalid URL/);
		}
		for (const value of ["http://localhost:3001", "https://a.test", "http://192.168.1.2:8080/x"]) {
			expect(sanitizeSetting("branding_link", value)).toBe(value);
		}
	});

	it("bounded opaque/css values reject overflow instead of clamping", () => {
		expect(() => sanitizeSetting("custom_css", "a".repeat(20_001))).toThrow(/exceeds/);
		expect(() => sanitizeSetting("wallet_team_id", "A".repeat(21))).toThrow(/exceeds/);
		expect(sanitizeSetting("wallet_team_id", "ABCDE12345")).toBe("ABCDE12345");
	});

	it("css: removes imports, also escaped ones and ones built by another removal", () => {
		for (const css of [
			'@import "https://e.example/x.css";',
			'@\\0import "https://e.example/x.css";',
			'@im\\port "https://e.example/x.css";',
			'@imbehavior:port "https://e.example/x.css";',
		]) {
			const out = sanitizeSetting("custom_css", css);
			expect(out, css).not.toMatch(/@import/i);
			expect(out, css).not.toContain("\\");
		}
		expect(sanitizeSetting("custom_css", "a{b:url(java\\script:x)}")).not.toMatch(/javascript:/i);
		expect(sanitizeSetting("custom_css", "a{b:ex\\pression(x)}")).not.toMatch(/expression/i);
	});

	it("css: leaves ordinary rules and escaped class names unchanged", () => {
		for (const css of [
			".md\\:flex{color:red}",
			"@media (min-width: 40rem) { .card > a { background: url(https://a.b/c.png); } }",
			"@media (width < 600px) { .a > .b { color: red } }",
			'.x::before{content:"<new>"}',
		]) {
			expect(sanitizeSetting("custom_css", css)).toBe(css);
		}
	});

	it("css: keeps an escaped character and still takes out style and script tags", () => {
		for (const [css, stored] of [
			['.x::before{content:"\\201C"}', '.x::before{content:"“"}'],
			// The space only ends the escape; the second one is text.
			['.x::before{content:"\\2192  Go"}', '.x::before{content:"→ Go"}'],
			// An ASCII escape is dropped, but not the space after it: words and selectors stay apart.
			['a{content:"Hello\\A World"}', 'a{content:"Hello World"}'],
			[".a\\20 .b{}", ".a .b{}"],
			["a{}</style><script>x</script>", "a{}"],
			["a{}</sty</style>le>", "a{}"],
			// Not characters: a surrogate half and a number past the last code point.
			['a{content:"\\d800\\110000"}', 'a{content:""}'],
		] as const) {
			expect(sanitizeSetting("custom_css", css), css).toBe(stored);
		}
	});

	it("emailFrom: accepts an address or `Name <address>`, rejects anything else", () => {
		for (const v of ["hi@example.com", "Me <hi@example.com>", ""]) {
			expect(sanitizeSetting("email_from", v)).toBe(v);
		}
		for (const v of ["not-an-email@", "Me <nope@>", "Me\r\nBcc: x <hi@example.com>"]) {
			expect(() => sanitizeSetting("email_from", v), v).toThrow(/Invalid email address/);
		}
	});

	it("apiKey: strips control characters and the spaces around a key, and clamps", () => {
		expect(sanitizeSetting("email_api_key", "re_\x00live\x1f")).toBe("re_live");
		expect(sanitizeSetting("email_api_key", " \u00a0re_live \n")).toBe("re_live");
		expect(sanitizeSetting("email_api_key", "   ")).toBe("");
		// Spaces in front must not push the end of a full-length key over the limit.
		expect(sanitizeSetting("mapkit_token", `  ${"t".repeat(512)}`)).toBe("t".repeat(512));
		expect(sanitizeSetting("mapkit_token", "t".repeat(600))).toHaveLength(512);
	});

	it("throws a BAD_REQUEST TRPCError", () => {
		try {
			sanitizeSetting("theme_preset", "nope");
			expect.unreachable();
		} catch (e) {
			expect((e as { code?: string }).code).toBe("BAD_REQUEST");
		}
	});
});
