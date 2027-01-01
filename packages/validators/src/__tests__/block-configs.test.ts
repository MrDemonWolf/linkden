import { describe, expect, it } from "vitest";
import {
	blockTypeSchema,
	contactSubmissionImportSchema,
	contactSubmissionSchema,
	createBlockSchema,
	dividerConfigSchema,
	embedTypeSchema,
	headerConfigSchema,
	httpUrlSchema,
	imageConfigSchema,
	importDateSchema,
	linkConfigSchema,
	locationConfigSchema,
	MAX_BLOCK_CONFIG_LENGTH,
	MAX_BLOCKS,
	newAddressProblem,
	normalizeBlockType,
	parseBlockConfig,
	publicBlockConfig,
	reorderBlocksSchema,
	textConfigSchema,
	updateBlockSchema,
	validateBlockImport,
	vcardConfigSchema,
} from "../blocks";
import { createApprovedPublicationSource } from "../publication";
import { vcardDataSchema } from "../vcard";

const baseBlock = { id: "blk_1", type: "link" as const, position: 0 };

describe("blockTypeSchema", () => {
	it("accepts every block type including the new ones", () => {
		for (const type of [
			"link",
			"header",
			"embed",
			"connect",
			"vcard",
			"location",
			"image",
			"text",
			"divider",
		]) {
			expect(blockTypeSchema.parse(type)).toBe(type);
		}
	});

	it("rejects invalid block type", () => {
		expect(() => blockTypeSchema.parse("invalid")).toThrow();
	});
});

describe("httpUrlSchema", () => {
	it("accepts http and https", () => {
		expect(httpUrlSchema.parse("https://a.b/c?d=1")).toBe("https://a.b/c?d=1");
		expect(httpUrlSchema.parse("http://a.b")).toBe("http://a.b");
	});

	it("rejects javascript:, data:, and relative URLs", () => {
		for (const bad of ["javascript:alert(1)", "data:text/html,hi", "/relative", "ftp://x.y", ""]) {
			expect(httpUrlSchema.safeParse(bad).success, bad).toBe(false);
		}
	});

	it("rejects URLs over 2048 chars", () => {
		expect(httpUrlSchema.safeParse(`https://a.b/${"x".repeat(2048)}`).success).toBe(false);
	});
});

describe("linkConfigSchema", () => {
	it("parses the full link config", () => {
		const result = linkConfigSchema.parse({
			variant: "featured",
			thumbnail: "https://cdn.test/thumb.jpg",
			description: "My cool link",
			emoji: "🔗",
			emojiPosition: "left",
			textAlign: "center",
			isHighlighted: true,
			isOutlined: false,
			newTab: true,
			noFollow: true,
			customBgColor: "#112233",
		});
		expect(result.variant).toBe("featured");
		expect(result.thumbnail).toBe("https://cdn.test/thumb.jpg");
		expect(result.newTab).toBe(true);
	});

	it("accepts empty config", () => {
		expect(linkConfigSchema.parse({})).toEqual({});
	});

	it("strips removed legacy keys instead of failing", () => {
		const result = linkConfigSchema.parse({
			animation: "pulse",
			openInNewTab: true,
			iconSlug: "x",
			customBorderColor: "#112233",
		});
		expect(result).toEqual({});
	});

	it("rejects a javascript: thumbnail", () => {
		expect(linkConfigSchema.safeParse({ thumbnail: "javascript:alert(1)" }).success).toBe(false);
	});

	it("rejects non-hex colors", () => {
		expect(linkConfigSchema.safeParse({ customBgColor: "red" }).success).toBe(false);
		expect(linkConfigSchema.safeParse({ customBgColor: "#fff" }).success).toBe(false);
		expect(linkConfigSchema.safeParse({ customBgColor: "#FFFFFF" }).success).toBe(true);
	});

	it("rejects an over-long description and unknown variant", () => {
		expect(linkConfigSchema.safeParse({ description: "x".repeat(201) }).success).toBe(false);
		expect(linkConfigSchema.safeParse({ variant: "hero" }).success).toBe(false);
	});
});

describe("headerConfigSchema", () => {
	it("parses heading level + section layout", () => {
		const result = headerConfigSchema.parse({
			headingLevel: "h2",
			textAlign: "center",
			showDivider: true,
			layout: "grid",
		});
		expect(result.headingLevel).toBe("h2");
		expect(result.layout).toBe("grid");
	});

	it("rejects invalid heading level and layout", () => {
		expect(headerConfigSchema.safeParse({ headingLevel: "h7" }).success).toBe(false);
		expect(headerConfigSchema.safeParse({ layout: "masonry" }).success).toBe(false);
	});
});

describe("embedTypeSchema", () => {
	it("rejects unknown embed types", () => {
		expect(embedTypeSchema.safeParse("vimeo").success).toBe(false);
		expect(embedTypeSchema.parse("youtube")).toBe("youtube");
	});
});

describe("locationConfigSchema", () => {
	it("parses address, linkType, coordinates", () => {
		const result = locationConfigSchema.parse({
			address: "NYC",
			linkType: "google",
			coordinates: { lat: 40.7128, lng: -74.006 },
		});
		expect(result.coordinates?.lat).toBe(40.7128);
		expect(result.linkType).toBe("google");
	});

	it("rejects invalid linkType, out-of-range coordinates, bad custom URL", () => {
		expect(locationConfigSchema.safeParse({ linkType: "bing" }).success).toBe(false);
		expect(locationConfigSchema.safeParse({ coordinates: { lat: 91, lng: 0 } }).success).toBe(
			false,
		);
		expect(locationConfigSchema.safeParse({ customLinkUrl: "javascript:1" }).success).toBe(false);
	});
});

describe("new block configs", () => {
	it("image: accepts src/alt/caption/aspect, blank src, rejects bad aspect", () => {
		const ok = imageConfigSchema.parse({
			src: "https://cdn.test/p.webp",
			alt: "A photo",
			caption: "Caption",
			aspect: "4:5",
			fit: "contain",
		});
		expect(ok.aspect).toBe("4:5");
		expect(ok.fit).toBe("contain");
		expect(imageConfigSchema.parse({ src: "" }).src).toBe("");
		expect(imageConfigSchema.safeParse({ src: "https://x.y", aspect: "3:2" }).success).toBe(false);
		expect(imageConfigSchema.safeParse({ src: "javascript:1" }).success).toBe(false);
	});

	it("image: keeps the uploaded file's pixel size and rejects impossible ones", () => {
		const size = { width: 1600, height: 900 };
		expect(imageConfigSchema.parse({ src: "", ...size })).toEqual({ src: "", ...size });
		for (const width of [0, -1, 1.5, 20_001, "1600"])
			expect(imageConfigSchema.safeParse({ width }).success).toBe(false);
	});

	it("image: retains an explicit crop choice and rejects stretching", () => {
		expect(parseBlockConfig("image", JSON.stringify({ fit: "cover" }))).toEqual({
			ok: true,
			data: { fit: "cover" },
		});
		expect(imageConfigSchema.parse({})).toEqual({});
		expect(imageConfigSchema.safeParse({ fit: "fill" }).success).toBe(false);
	});

	it("text: requires body ≤ 2000", () => {
		expect(textConfigSchema.parse({ body: "hi", textAlign: "left" }).body).toBe("hi");
		expect(textConfigSchema.safeParse({}).success).toBe(false);
		expect(textConfigSchema.safeParse({ body: "x".repeat(2001) }).success).toBe(false);
	});

	it("divider: accepts style/size enums", () => {
		expect(dividerConfigSchema.parse({ style: "dots", size: "lg" })).toEqual({
			style: "dots",
			size: "lg",
		});
		expect(dividerConfigSchema.parse({})).toEqual({});
		expect(dividerConfigSchema.safeParse({ style: "wavy" }).success).toBe(false);
	});
});

describe("parseBlockConfig", () => {
	it("treats empty/undefined JSON as {}", () => {
		expect(parseBlockConfig("link", undefined)).toEqual({ ok: true, data: {} });
		expect(parseBlockConfig("link", "  ")).toEqual({ ok: true, data: {} });
	});

	it("returns path-qualified issues", () => {
		const result = parseBlockConfig("link", JSON.stringify({ thumbnail: "javascript:1" }));
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.issues[0]).toMatch(/^config\.thumbnail: /);
	});

	it("reports invalid JSON", () => {
		expect(parseBlockConfig("text", "{nope")).toEqual({
			ok: false,
			issues: ["config: invalid JSON"],
		});
	});

	it("reports a retired/unknown type as an issue instead of throwing", () => {
		for (const type of ["form", "social_icons", "constructor"]) {
			expect(parseBlockConfig(type as never, "{}")).toEqual({
				ok: false,
				issues: ["type: unsupported block type"],
			});
		}
	});
});

describe("createBlockSchema", () => {
	it("accepts a minimal block and defaults nothing silently", () => {
		const result = createBlockSchema.parse(baseBlock);
		expect(result.type).toBe("link");
		expect(result.isEnabled).toBeUndefined();
	});

	it("rejects a javascript: url and embedUrl", () => {
		expect(createBlockSchema.safeParse({ ...baseBlock, url: "javascript:alert(1)" }).success).toBe(
			false,
		);
		expect(
			createBlockSchema.safeParse({ ...baseBlock, type: "embed", embedUrl: "javascript:1" })
				.success,
		).toBe(false);
	});

	it("parses blank url/icon/embedType/embedUrl (cleared fields) to null", () => {
		const result = createBlockSchema.parse({
			...baseBlock,
			url: "",
			icon: "",
			embedType: "",
			embedUrl: "",
		});
		expect(result.url).toBeNull();
		expect(result.icon).toBeNull();
		expect(result.embedType).toBeNull();
		expect(result.embedUrl).toBeNull();
		// Absent stays absent — only "" means "clear".
		expect(createBlockSchema.parse(baseBlock).url).toBeUndefined();
	});

	it("stores no title, button text or thank-you text of only spaces", () => {
		const type = "connect" as const;
		const title = " \t ";
		const config = JSON.stringify({
			buttonText: "  ",
			successMessage: "\n",
			showWhereMet: true,
		});
		const sent = { ...baseBlock, type, title, config };
		const base = { type, title, config };
		const update = updateBlockSchema.parse({ id: "b", ...base, base });
		for (const row of [
			createBlockSchema.parse(sent),
			update,
			validateBlockImport({ ...sent, isEnabled: true, status: "published" }),
		]) {
			expect(row?.title).toBe("");
			expect(JSON.parse(row?.config ?? "null")).toEqual({ showWhereMet: true });
		}
		// The old values stay as stored, or the check for a change made elsewhere would fail.
		expect(update.base).toEqual(base);
		// Words keep their own spaces, and the text its layout.
		const json = '{\n  "buttonText": " Write "\n}';
		expect(
			createBlockSchema.parse({ ...baseBlock, type, title: " Hi ", config: json }),
		).toMatchObject({ title: " Hi ", config: json });
	});

	it("validates icon format", () => {
		expect(createBlockSchema.safeParse({ ...baseBlock, icon: "lucide:globe" }).success).toBe(true);
		expect(createBlockSchema.safeParse({ ...baseBlock, icon: "brand:github" }).success).toBe(true);
		expect(createBlockSchema.safeParse({ ...baseBlock, icon: "globe" }).success).toBe(true);
		expect(createBlockSchema.safeParse({ ...baseBlock, icon: "<svg>" }).success).toBe(false);
	});

	it("rejects an unknown embedType", () => {
		expect(createBlockSchema.safeParse({ ...baseBlock, embedType: "vimeo" }).success).toBe(false);
	});

	it("parses config against the block type", () => {
		const bad = createBlockSchema.safeParse({
			...baseBlock,
			type: "text",
			config: JSON.stringify({ body: "x".repeat(2001) }),
		});
		expect(bad.success).toBe(false);
		if (!bad.success) expect(bad.error.issues[0]?.path).toEqual(["config"]);
		const good = createBlockSchema.safeParse({
			...baseBlock,
			type: "image",
			config: JSON.stringify({ src: "https://cdn.test/p.webp" }),
		});
		expect(good.success).toBe(true);
	});

	it("rejects oversize config", () => {
		expect(
			createBlockSchema.safeParse({
				...baseBlock,
				config: JSON.stringify({ description: "x".repeat(MAX_BLOCK_CONFIG_LENGTH) }),
			}).success,
		).toBe(false);
	});

	it("accepts ISO strings and Dates for the schedule, coerced to Date", () => {
		const result = createBlockSchema.parse({
			...baseBlock,
			scheduledStart: "2026-01-01T00:00:00.000Z",
			scheduledEnd: new Date("2026-02-01T00:00:00.000Z"),
		});
		expect(result.scheduledStart).toBeInstanceOf(Date);
		expect(result.scheduledEnd?.toISOString()).toBe("2026-02-01T00:00:00.000Z");
	});

	it("rejects a reversed schedule", () => {
		const result = createBlockSchema.safeParse({
			...baseBlock,
			scheduledStart: "2026-02-01T00:00:00.000Z",
			scheduledEnd: "2026-01-01T00:00:00.000Z",
		});
		expect(result.success).toBe(false);
		if (!result.success)
			expect(result.error.issues[0]).toMatchObject({
				path: ["scheduledEnd"],
				message: "Choose an end time after the start time.",
			});
	});

	it("rejects an unparseable schedule string", () => {
		expect(createBlockSchema.safeParse({ ...baseBlock, scheduledStart: "tomorrow" }).success).toBe(
			false,
		);
	});
});

describe("updateBlockSchema", () => {
	it("requires only id", () => {
		expect(updateBlockSchema.parse({ id: "blk_1" })).toEqual({ id: "blk_1" });
	});

	it("skips config validation when type is absent (router checks the row)", () => {
		expect(
			updateBlockSchema.safeParse({ id: "blk_1", config: JSON.stringify({ body: 1 }) }).success,
		).toBe(true);
	});

	it("validates config when type is present", () => {
		expect(
			updateBlockSchema.safeParse({
				id: "blk_1",
				type: "text",
				config: JSON.stringify({ body: 1 }),
			}).success,
		).toBe(false);
	});

	it('clears a column when the admin sends "" (the row update receives null)', () => {
		expect(updateBlockSchema.parse({ id: "blk_1", url: "" })).toEqual({ id: "blk_1", url: null });
		expect(updateBlockSchema.parse({ id: "blk_1", icon: "", embedUrl: "" })).toEqual({
			id: "blk_1",
			icon: null,
			embedUrl: null,
		});
	});

	it("drops a sent position (only reorder moves a block)", () => {
		expect(updateBlockSchema.parse({ id: "blk_1", position: 0 })).toEqual({ id: "blk_1" });
	});

	it("takes a base that holds exactly the fields being changed", () => {
		expect(
			updateBlockSchema.parse({ id: "blk_1", title: "New", base: { title: null } }),
		).toMatchObject({ title: "New", base: { title: null } });
		for (const base of [{}, { url: null }, { title: null, url: null }]) {
			const result = updateBlockSchema.safeParse({ id: "blk_1", title: "New", base });
			expect(result.success, JSON.stringify(base)).toBe(false);
			expect(result.error?.issues[0]?.message).toContain(
				"base must hold exactly the fields being changed",
			);
		}
	});

	it("allows clearing the schedule with null", () => {
		const result = updateBlockSchema.parse({
			id: "blk_1",
			scheduledStart: null,
			scheduledEnd: null,
		});
		expect(result.scheduledStart).toBeNull();
	});

	it("refuses a schedule date that a backup could not bring back", () => {
		const save = (scheduledEnd: string | Date) =>
			updateBlockSchema.safeParse({ id: "blk_1", scheduledStart: null, scheduledEnd }).success;
		expect(save("9999-12-31T23:59:59.000Z")).toBe(true);
		// With their offsets these fall in the years 10000 and -1.
		expect(save("9999-12-31T23:59:59-14:00")).toBe(false);
		expect(save("0000-01-01T00:00:00+14:00")).toBe(false);
		expect(save(new Date(253_402_300_800_000))).toBe(false);
	});
});

describe("reorderBlocksSchema", () => {
	it("accepts a full page of blocks and caps at MAX_BLOCKS", () => {
		expect(reorderBlocksSchema.parse([{ id: "a", position: 0 }])).toHaveLength(1);
		const full = Array.from({ length: MAX_BLOCKS }, (_, i) => ({ id: `b${i}`, position: i }));
		expect(reorderBlocksSchema.safeParse(full).success).toBe(true);
		const tooMany = [...full, { id: "extra", position: MAX_BLOCKS }];
		expect(reorderBlocksSchema.safeParse(tooMany).success).toBe(false);
	});

	it("rejects a repeated id or position, but accepts a partial list", () => {
		const parse = (...rows: [string, number][]) =>
			reorderBlocksSchema.safeParse(rows.map(([id, position]) => ({ id, position })));
		expect(parse(["b", 2], ["c", 1]).success).toBe(true);
		expect(parse(["b", 1], ["b", 2]).success).toBe(false);
		expect(parse(["b", 1], ["c", 1]).error?.issues[0]?.message).toBe(
			"Each block needs its own position",
		);
	});
});

describe("vcardConfigSchema", () => {
	// The download route (GET /api/vcard) parses the stored block
	// config with vcardDataSchema; anything the block schema accepts must pass it.
	const fixtures: Record<string, unknown>[] = [
		{},
		{ fullName: "Ada Lovelace", org: "Analytical Engines", email: "ada@example.com" },
		{ fullName: "x".repeat(100), org: "o".repeat(100), title: "t".repeat(100) },
		{ urls: [{ label: "l".repeat(40), url: "https://ada.dev" }], workEmail: "" },
		{ buttonText: "Save me", buttonEmoji: "📇", isOutlined: true, customBgColor: "#112233" },
	];

	it("every accepted config is accepted by vcardDataSchema", () => {
		for (const fixture of fixtures) {
			const block = vcardConfigSchema.safeParse(fixture);
			expect(block.success, JSON.stringify(fixture)).toBe(true);
			expect(vcardDataSchema.safeParse(fixture).success, JSON.stringify(fixture)).toBe(true);
		}
	});

	it("shares vcardDataSchema's bounds and email checks", () => {
		for (const bad of [
			{ fullName: "x".repeat(101) },
			{ org: "x".repeat(101) },
			{ urls: [{ label: "l".repeat(41), url: "https://x.y" }] },
			{ workEmail: "not-an-email" },
			{ email: "ada@" },
		]) {
			expect(vcardConfigSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
			expect(parseBlockConfig("vcard", JSON.stringify(bad)).ok, JSON.stringify(bad)).toBe(false);
		}
	});
});

describe("validateBlockImport", () => {
	const row = {
		id: "blk_1",
		type: "link" as const,
		position: 0,
		isEnabled: true,
		status: "published" as const,
	};

	it("accepts a clean row, null columns and a blank url", () => {
		expect(
			validateBlockImport({ ...row, url: "https://a.b", icon: null, config: null }),
		).not.toBeNull();
		expect(validateBlockImport({ ...row, url: "" })).not.toBeNull();
	});

	it("rejects the rows blocks.create would reject", () => {
		for (const bad of [
			{ ...row, url: "javascript:fetch('/trpc/danger.resetEverything',{method:'POST'})" },
			{ ...row, url: `https://a.b/${"x".repeat(2048)}` },
			{ ...row, icon: "<svg onload=1>" },
			{ ...row, type: "embed" as const, embedUrl: "javascript:1" },
			{ ...row, type: "header" as const, config: JSON.stringify({ headingLevel: "__proto__" }) },
			{ ...row, type: "image" as const, config: JSON.stringify({ src: "data:text/html,hi" }) },
			{ ...row, title: "x".repeat(201) },
		]) {
			expect(validateBlockImport(bad), JSON.stringify(bad)).toBeNull();
		}
	});
});

describe("stored embeds with no player", () => {
	const urls = [
		["youtube", "https://youtube.com/watch?app=desktop"],
		["custom", "http://example.com/x"],
	] as const;

	it.each(urls)("%s: refuses a new save but keeps the stored row", (embedType, embedUrl) => {
		const row = { id: "e1", type: "embed" as const, position: 0, embedType, embedUrl };
		expect(createBlockSchema.safeParse(row).success).toBe(false);
		expect(updateBlockSchema.safeParse(row).success).toBe(false);
		expect(validateBlockImport({ ...row, isEnabled: true, status: "published" })).toMatchObject({
			embedType,
			embedUrl,
		});
	});

	it.each(urls)("%s: does not block publishing the page", (embedType, embedUrl) => {
		const approved = createApprovedPublicationSource({
			revision: "revision-1",
			publicOrigin: "https://public.example",
			builtAt: "2026-11-05T12:00:00.000Z",
			profile: { name: "Ada", image: null, bio: null, isVerified: false },
			settings: {},
			blocks: [{ id: "e1", type: "embed", position: 0, embedType, embedUrl }],
			socialNetworks: [],
		});
		expect(approved.blocks).toMatchObject([{ id: "e1", embedUrl }]);
	});
});

describe("importDateSchema", () => {
	const iso = "2026-03-01T12:30:00.000Z";

	it("accepts what export emits (ISO), epoch ms and Date — always a Date", () => {
		for (const v of [iso, Date.parse(iso), new Date(iso)]) {
			const d = importDateSchema.parse(v);
			expect(d).toBeInstanceOf(Date);
			expect(d.toISOString()).toBe(iso);
		}
	});

	it("rejects junk rather than coercing it", () => {
		for (const v of ["next friday", "", -1, 1.5, 8.64e15 + 1, true]) {
			expect(importDateSchema.safeParse(v).success, String(v)).toBe(false);
		}
	});

	it("refuses a date its own export could not bring back", () => {
		const last = 253_402_300_799_999; // The last moment of the year 9999.
		expect(importDateSchema.safeParse(last).success).toBe(true);
		for (const v of [
			last + 1,
			new Date(last + 1),
			"9999-12-31T23:59:59-14:00",
			"0000-01-01T00:00:00+14:00",
		])
			expect(importDateSchema.safeParse(v).success, String(v)).toBe(false);
	});
});

const UPLOAD = "/api/images/block_image/3f2b8c1e-aaaa-4bbb-8ccc-123456789abc.webp";

describe("newAddressProblem", () => {
	const login = "https://user:secret@example.com";
	const place = (customLinkUrl: string) => JSON.stringify({ customLinkUrl });
	const card = (...urls: string[]) =>
		JSON.stringify({ urls: urls.map((url) => ({ label: "", url })) });

	it("finds the first new address that breaks the rule", () => {
		expect(newAddressProblem({ url: login })).toBe("login");
		expect(newAddressProblem({ url: "https://example.com", embedUrl: "https://a.b/c d" })).toBe(
			"shape",
		);
		expect(newAddressProblem({ config: place(login) }, { config: place("https://a.b") })).toBe(
			"login",
		);
		expect(newAddressProblem({ config: card("https://a.b", login) }, { config: "{}" })).toBe(
			"login",
		);
	});

	it.each(["src", "thumbnail", "photo"])("looks at an image address too: %s", (key) => {
		const image = (url: string) => ({ config: JSON.stringify({ [key]: url }) });
		expect(newAddressProblem(image(`${login}/x.png`))).toBe("login");
		expect(newAddressProblem(image("https://example.com/a b.png"))).toBe("shape");
		expect(newAddressProblem(image(`${login}/x.png`), image(`${login}/x.png`))).toBeNull();
		for (const good of ["", "https://example.com/x.png", UPLOAD])
			expect(newAddressProblem(image(good)), good).toBeNull();
	});

	it("lets a stored address be only in its own place", () => {
		const photo = { config: JSON.stringify({ photo: login }) };
		expect(newAddressProblem({ config: place(login) }, photo)).toBe("login");
		expect(newAddressProblem(photo, { config: place(login) })).toBe("login");
		expect(newAddressProblem(photo, { config: card(login) })).toBe("login");
		expect(newAddressProblem({ config: card(login) }, photo)).toBe("login");
		expect(newAddressProblem({ embedUrl: login }, { url: login, ...photo })).toBe("login");
	});

	it("skips what is empty, stored already or can't be read", () => {
		expect(newAddressProblem({ url: null, embedUrl: "", config: card("") })).toBeNull();
		expect(
			newAddressProblem({ url: login, embedUrl: login }, { url: login, embedUrl: login }),
		).toBe(null);
		expect(newAddressProblem({ config: place(login) }, { config: place(login) })).toBeNull();
		// The order of a card's links can change.
		expect(
			newAddressProblem(
				{ config: card("https://a.b", login) },
				{ config: card(login, "https://c.d") },
			),
		).toBeNull();
		for (const config of ["{", "null", "[]", '{"urls":[null,"x",{"url":1}],"customLinkUrl":2}'])
			expect(newAddressProblem({ config }, { config: "nope" }), config).toBeNull();
	});
});

describe("publicBlockConfig", () => {
	it("leaves the sign-in part out of a link", () => {
		const login = "https://user:secret@example.com/x";
		expect(publicBlockConfig("location", JSON.stringify({ customLinkUrl: login }))).toBe(
			'{"customLinkUrl":"https://example.com/x"}',
		);
		expect(
			publicBlockConfig("vcard", JSON.stringify({ urls: [{ label: "Site", url: login }] })),
		).toBe('{"urls":[{"label":"Site","url":"https://example.com/x"}]}');
	});

	it.each([
		["image", "src"],
		["link", "thumbnail"],
		["vcard", "photo"],
	])("leaves the sign-in part out of an image address (%s)", (type, key) => {
		const shown = (url: unknown) =>
			JSON.parse(publicBlockConfig(type, JSON.stringify({ [key]: url }))!)[key];
		expect(shown("https://user:secret@example.com/x.png")).toBe("https://example.com/x.png");
		for (const same of [UPLOAD, "", "https://example.com/x.png", 1]) expect(shown(same)).toBe(same);
	});

	it("keeps only the keys of the current type", () => {
		const json = '{"description":"Hi","email":"me@ex.com"}';
		expect(publicBlockConfig("link", json)).toBe('{"description":"Hi"}');
		expect(publicBlockConfig("vcard", json)).toContain('"email":"me@ex.com"');
	});

	it("drops unknown keys inside a known value", () => {
		expect(
			publicBlockConfig(
				"location",
				'{"address":"Oslo","coordinates":{"lat":59.9,"lng":10.7,"email":"me@ex.com"}}',
			),
		).toBe('{"address":"Oslo","coordinates":{"lat":59.9,"lng":10.7}}');
		expect(
			publicBlockConfig("vcard", '{"urls":[{"label":"Site","url":"https://a.b","email":"x"}]}'),
		).toBe('{"urls":[{"label":"Site","url":"https://a.b"}]}');
	});

	it("drops unknown keys next to an older value the schema would refuse", () => {
		expect(publicBlockConfig("location", '{"coordinates":{"lat":59.9,"email":"me@ex.com"}}')).toBe(
			'{"coordinates":{"lat":59.9}}',
		);
		expect(
			publicBlockConfig(
				"vcard",
				'{"urls":[{"label":"Site","url":"https://a.b","email":"x"},{"label":"Old","url":"a.b","email":"x"},"c.d"]}',
			),
		).toBe('{"urls":[{"label":"Site","url":"https://a.b"},{"label":"Old","url":"a.b"},"c.d"]}');
	});

	it("keeps an older value the schema would refuse", () => {
		expect(publicBlockConfig("link", '{"variant":"old"}')).toBe('{"variant":"old"}');
	});

	it("gives null for a retired type, no config, an array and invalid JSON", () => {
		for (const [type, json] of [
			["form", "{}"],
			["constructor", "{}"],
			["link", null],
			["link", ""],
			["link", "null"],
			["link", "[1]"],
			["link", "{nope"],
		] as const)
			expect(publicBlockConfig(type, json), `${type} ${json}`).toBeNull();
	});
});

describe("normalizeBlockType", () => {
	it("passes current types, maps retired ones and rejects the rest", () => {
		expect(normalizeBlockType("link")).toBe("link");
		expect(normalizeBlockType("form")).toBe("connect");
		expect(normalizeBlockType("contact_form")).toBe("connect");
		expect(normalizeBlockType("social_icons")).toBeNull();
		expect(normalizeBlockType("constructor")).toBeNull();
		expect(normalizeBlockType("nope")).toBeNull();
	});
});

describe("validateBlockImport (normalized output)", () => {
	const row = {
		id: "blk_1",
		type: "link",
		position: 0,
		isEnabled: true,
		status: "published" as const,
	};

	it("returns only parsed fields: dates as Dates, blanks as null, no socialIcons", () => {
		const start = new Date("2026-01-01T00:00:00.000Z");
		const out = validateBlockImport({
			...row,
			title: "Hi",
			url: "",
			scheduledStart: start,
			scheduledEnd: null,
			createdAt: null,
			...({ socialIcons: "x".repeat(10_000) } as object),
		});
		expect(out).toMatchObject({ id: "blk_1", type: "link", url: null, scheduledStart: start });
		expect(out).not.toHaveProperty("socialIcons");
		// Null NOT NULL timestamps are omitted so the column default applies.
		expect(out).not.toHaveProperty("createdAt");
	});

	it("maps a legacy form block to connect and drops social_icons rows", () => {
		expect(
			validateBlockImport({ ...row, type: "form", config: '{"preset":"contact"}' }),
		).toMatchObject({ type: "connect" });
		expect(validateBlockImport({ ...row, type: "social_icons" })).toBeNull();
	});

	it("rejects a schedule that ends before it starts", () => {
		expect(
			validateBlockImport({
				...row,
				scheduledStart: new Date("2026-02-01"),
				scheduledEnd: new Date("2026-01-01"),
			}),
		).toBeNull();
	});
});

describe("embed URL must match its provider (create/update)", () => {
	const embed = { ...baseBlock, type: "embed" as const };

	it("rejects a URL from another provider, naming the expected one", () => {
		const res = createBlockSchema.safeParse({
			...embed,
			embedType: "youtube",
			embedUrl: "https://open.spotify.com/track/abc",
		});
		expect(res.success).toBe(false);
		expect(res.error?.issues[0]).toMatchObject({
			path: ["embedUrl"],
			message: "That isn't a YouTube link. Check it, or choose another service.",
		});
	});

	it("tells a custom embed to use https", () => {
		const res = createBlockSchema.safeParse({
			...embed,
			embedType: "custom",
			embedUrl: "http://example.com/x",
		});
		expect(res.error?.issues[0]).toMatchObject({
			path: ["embedUrl"],
			message: "Use an https:// address for a custom embed.",
		});
	});

	it("accepts a matching URL, and a partial update that sends only one of the two", () => {
		expect(
			createBlockSchema.safeParse({
				...embed,
				embedType: "spotify",
				embedUrl: "https://open.spotify.com/track/abc",
			}).success,
		).toBe(true);
		expect(
			updateBlockSchema.safeParse({ id: "blk_1", embedUrl: "https://example.com/x" }).success,
		).toBe(true);
	});
});

describe("contact submission schemas", () => {
	const row = { id: "c1", name: "Ada Lovelace", email: "ada@example.com", message: "Hi" };

	it("backup import rejects an address that would smuggle mailto headers", () => {
		expect(contactSubmissionImportSchema.safeParse(row).success).toBe(true);
		expect(
			contactSubmissionImportSchema.safeParse({
				...row,
				email: "victim@x.com?bcc=attacker@evil.com",
			}).success,
		).toBe(false);
	});

	it("backup import bounds every text field like the live form", () => {
		expect(
			contactSubmissionImportSchema.safeParse({ ...row, message: "x".repeat(5001) }).success,
		).toBe(false);
		expect(
			contactSubmissionImportSchema.safeParse({ ...row, company: "x".repeat(201) }).success,
		).toBe(false);
	});

	it("the live form requires consent", () => {
		const input = { firstName: "Ada", lastName: "L", email: "ada@example.com" };
		expect(contactSubmissionSchema.safeParse({ ...input, consent: true }).success).toBe(true);
		expect(contactSubmissionSchema.safeParse({ ...input, consent: false }).success).toBe(false);
	});
});
