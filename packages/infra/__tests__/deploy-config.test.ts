// @vitest-environment node
import { describe, expect, it } from "vitest";
// Env-free module: the runtime check the Worker applies to the same secret.
import * as runtimeAuth from "../../auth/src/auth-options";
import { DAILY_JOB_HOUR_UTC } from "../../validators/src/retention";
import {
	BETTER_AUTH_DEFAULT_SECRET,
	deployEnvErrors,
	MIN_AUTH_SECRET_LENGTH,
	resolveResourceNames,
	resolveServingConfiguration,
	stageErrors,
	stageHostErrors,
	usesLocalState,
} from "../deploy-config.ts";

describe("resolveResourceNames", () => {
	it("pins unsuffixed names on prod", () => {
		expect(resolveResourceNames("prod", {})).toEqual({
			db: "linkden-db",
			images: "linkden-images",
			backups: "linkden-backups",
			ignoredOverrides: [],
		});
	});

	it("honours the pre-0.5.0 upgrade overrides on prod", () => {
		const names = resolveResourceNames("prod", {
			LINKDEN_DB_NAME: "linkden-database-runner",
			LINKDEN_IMAGES_BUCKET: "linkden-images-runner",
		});
		expect(names.db).toBe("linkden-database-runner");
		expect(names.images).toBe("linkden-images-runner");
		expect(names.backups).toBe("linkden-backups");
	});

	it("never lets a non-prod stage adopt the production resources", () => {
		// The upgrade docs put these in .env, which every later run loads.
		const names = resolveResourceNames("dev", {
			LINKDEN_DB_NAME: "linkden-database-runner",
			LINKDEN_IMAGES_BUCKET: "linkden-images-runner",
		});
		expect(names).toEqual({
			db: "linkden-db-dev",
			images: "linkden-images-dev",
			backups: "linkden-backups-dev",
			ignoredOverrides: ["LINKDEN_DB_NAME", "LINKDEN_IMAGES_BUCKET"],
		});
	});

	it("treats a blank override (unset GitHub variable) as unset", () => {
		expect(resolveResourceNames("prod", { LINKDEN_DB_NAME: "" }).db).toBe("linkden-db");
		expect(resolveResourceNames("dev", { LINKDEN_DB_NAME: " " }).ignoredOverrides).toEqual([]);
	});
});

describe("stageErrors", () => {
	it.each([
		"api",
		"api-qa",
		"public",
		"public-staging",
		"public-production",
		"Prod",
		"a--b",
		" qa",
		"../x",
	])("refuses %j", (stage) => {
		expect(stageErrors(stage, {})).toHaveLength(1);
	});

	it.each(["prod", "qa", "dev", "pr-12", "apix"])("allows %j", (stage) => {
		expect(stageErrors(stage, {})).toEqual([]);
	});

	it.each([
		[{ LINKDEN_DB_NAME: "linkden-db-qa" }, "database"],
		[{ LINKDEN_IMAGES_BUCKET: "linkden-images-qa" }, "bucket"],
		[{ LINKDEN_IMAGES_BUCKET: "linkden-backups-qa" }, "bucket"],
	])("refuses a stage that would use what prod uses (%j)", (env, word) => {
		expect(stageErrors("qa", env)).toEqual([expect.stringContaining(word)]);
		expect(stageErrors("prod", env)).toEqual([]);
	});

	it("allows a stage beside a production database of another name", () => {
		expect(stageErrors("dev", { LINKDEN_DB_NAME: "linkden-database-runner" })).toEqual([]);
	});
});

describe("stageHostErrors", () => {
	it.each([
		["qa", "links.example.com"],
		["qa", "aqa.example.com"],
		["dev", "links.example.dev"],
		["app", "mylinks.app"],
	])("refuses stage %s on %s", (stage, hostname) => {
		expect(stageHostErrors(stage, hostname)).toHaveLength(1);
	});

	it.each([
		["qa", "qa.example.com"],
		["qa", "links-qa.example.com"],
		["qa", "example-qa.com"],
		["dev", "dev.example.dev"],
		["qa", undefined],
		["prod", "links.example.com"],
	])("allows stage %s on %s", (stage, hostname) => {
		expect(stageHostErrors(stage, hostname)).toEqual([]);
	});
});

describe("usesLocalState", () => {
	it("uses the shared store for a token and the folder only when asked", () => {
		expect(usesLocalState({ ALCHEMY_STATE_TOKEN: "t" })).toBe(false);
		expect(usesLocalState({ LINKDEN_STATE_STORE: "local" })).toBe(true);
	});

	it.each([
		[{}, "Choose where Alchemy keeps its state"],
		[{ ALCHEMY_STATE_TOKEN: "" }, "Choose where Alchemy keeps its state"],
		[{ ALCHEMY_STATE_TOKEN: "t", LINKDEN_STATE_STORE: "local" }, "not both"],
		[{ LINKDEN_STATE_STORE: "local", CI: "true" }, "does not work in CI"],
		[{ LINKDEN_STATE_STORE: "locl" }, "must be local"],
	])("stops on %j", (env, message) => {
		expect(() => usesLocalState(env)).toThrow(message);
	});
});

describe("serving configuration", () => {
	const split = {
		LINKDEN_SERVING_MODE: "split",
		ADMIN_SITE_URL: "https://admin.example.com",
		PUBLIC_SITE_URL: "https://links.example.com",
		BETTER_AUTH_URL: "https://admin.example.com",
		CORS_ORIGIN: "https://admin.example.com",
		NEXT_PUBLIC_SERVER_URL: "https://admin.example.com",
		NEXT_PUBLIC_SITE_URL: "https://links.example.com",
		BETTER_AUTH_SECRET: "x".repeat(44),
	};

	it("keeps existing legacy origins and custom domain ownership by default", () => {
		expect(resolveServingConfiguration({})).toEqual({
			mode: "legacy",
			webDomain: undefined,
			publicOrigin: undefined,
			publicContactUrl: null,
		});
		expect(
			resolveServingConfiguration({
				SITE_DOMAIN: "links.example.com",
				NEXT_PUBLIC_SITE_URL: "https://links.example.com",
			}),
		).toEqual({
			mode: "legacy",
			webDomain: "links.example.com",
			publicOrigin: "https://links.example.com",
			publicContactUrl: null,
		});
	});

	it("selects only the admin custom domain while keeping the public origin separate", () => {
		expect(deployEnvErrors(split)).toEqual([]);
		expect(resolveServingConfiguration(split)).toEqual({
			mode: "split",
			webDomain: "admin.example.com",
			publicOrigin: "https://links.example.com",
			publicContactUrl: null,
		});
		expect(resolveResourceNames("prod", split).db).toBe("linkden-db");
	});

	it("enables only the exact optional public contact endpoint in split mode", () => {
		const PUBLIC_CONTACT_URL = "https://api.example.com/api/contact";
		expect(deployEnvErrors({ ...split, PUBLIC_CONTACT_URL })).toEqual([]);
		expect(resolveServingConfiguration({ ...split, PUBLIC_CONTACT_URL }).publicContactUrl).toBe(
			PUBLIC_CONTACT_URL,
		);
		expect(() => resolveServingConfiguration({ PUBLIC_CONTACT_URL })).toThrow("requires split");
	});

	it.each([
		"https://links.example.com/api/*",
		"https://links.example.com/api/contact?key=value",
		"https://admin.example.com/api/contact",
		"http://links.example.com/api/contact",
	])("rejects unsafe contact ingress %s before deployment", (PUBLIC_CONTACT_URL) => {
		expect(deployEnvErrors({ ...split, PUBLIC_CONTACT_URL }).join("\n")).toContain(
			"PUBLIC_CONTACT_URL must be the exact",
		);
		expect(() => resolveServingConfiguration({ ...split, PUBLIC_CONTACT_URL })).toThrow(
			"PUBLIC_CONTACT_URL",
		);
	});

	it.each([
		undefined,
		"",
		"http://admin.example.com",
		"https://admin.example.com/",
		"https://admin.example.com/path",
		"https://user@admin.example.com",
		"https://admin.example.com#fragment",
		" https://admin.example.com",
		"https://admin.example.com:8443",
	])("rejects a noncanonical split origin %s", (value) => {
		for (const name of ["ADMIN_SITE_URL", "PUBLIC_SITE_URL"] as const) {
			expect(deployEnvErrors({ ...split, [name]: value }).join("\n")).toContain(
				`${name} must be a bare HTTPS origin`,
			);
		}
	});

	it("rejects shared hostnames, workers.dev admin access and mixed legacy ownership", () => {
		expect(
			deployEnvErrors({ ...split, PUBLIC_SITE_URL: split.ADMIN_SITE_URL }).join("\n"),
		).toContain("separate hostnames");
		expect(
			deployEnvErrors({ ...split, ADMIN_SITE_URL: "https://linkden.owner.workers.dev" }).join("\n"),
		).toContain("approved custom hostname");
		expect(deployEnvErrors({ ...split, SITE_DOMAIN: "links.example.com" }).join("\n")).toContain(
			"SITE_DOMAIN must be unset",
		);
		expect(() => resolveServingConfiguration({ LINKDEN_SERVING_MODE: "SPLIT" })).toThrow(
			"exactly legacy or split",
		);
	});

	it("requires auth, browser API and profile metadata origins to match their respective host", () => {
		for (const name of ["BETTER_AUTH_URL", "CORS_ORIGIN", "NEXT_PUBLIC_SERVER_URL"] as const) {
			expect(deployEnvErrors({ ...split, [name]: split.PUBLIC_SITE_URL }).join("\n")).toContain(
				`${name} must equal ADMIN_SITE_URL`,
			);
		}
		expect(
			deployEnvErrors({ ...split, NEXT_PUBLIC_SITE_URL: split.ADMIN_SITE_URL }).join("\n"),
		).toContain("NEXT_PUBLIC_SITE_URL must equal PUBLIC_SITE_URL");
	});
});

describe("deployEnvErrors", () => {
	const valid = {
		BETTER_AUTH_SECRET: "x".repeat(44),
		BETTER_AUTH_URL: "https://linkden.example.workers.dev",
		CORS_ORIGIN: "https://linkden.example.workers.dev",
		NEXT_PUBLIC_SERVER_URL: "https://linkden.example.workers.dev",
		NEXT_PUBLIC_SITE_URL: "https://linkden.example.workers.dev",
	};

	it("accepts a complete workers.dev configuration", () => {
		expect(deployEnvErrors(valid)).toEqual([]);
	});

	it.each(["BETTER_AUTH_URL", "NEXT_PUBLIC_SERVER_URL"])(
		"rejects noncanonical browser origins in %s",
		(name) => {
			for (const value of [
				"https://linkden.example.workers.dev/",
				"https://linkden.example.workers.dev/path",
				"https://user:password@linkden.example.workers.dev",
				"https://linkden.example.workers.dev?key=value",
			])
				expect(deployEnvErrors({ ...valid, [name]: value }).join("\n")).toContain(
					`${name} must be a bare origin`,
				);
		},
	);

	it("requires one browser origin on legacy workers.dev as well as custom domains", () => {
		for (const name of ["BETTER_AUTH_URL", "CORS_ORIGIN", "NEXT_PUBLIC_SERVER_URL"] as const)
			expect(
				deployEnvErrors({ ...valid, [name]: "https://linkden-api.example.workers.dev" }).join("\n"),
			).toContain(`${name} must match NEXT_PUBLIC_SITE_URL in legacy mode`);
	});

	it("names every unset or empty value (GitHub passes unset secrets as '')", () => {
		const errors = deployEnvErrors({ ...valid, BETTER_AUTH_SECRET: "", CORS_ORIGIN: undefined });
		expect(errors).toHaveLength(2);
		expect(errors[0]).toMatch(/^BETTER_AUTH_SECRET is not set/);
		expect(errors[1]).toMatch(/^CORS_ORIGIN is not set/);
	});

	it("rejects a short secret and Better Auth's public default", () => {
		expect(deployEnvErrors({ ...valid, BETTER_AUTH_SECRET: "short" })[0]).toMatch(
			/at least 32 characters/,
		);
		expect(
			deployEnvErrors({ ...valid, BETTER_AUTH_SECRET: BETTER_AUTH_DEFAULT_SECRET })[0],
		).toMatch(/public default secret/);
	});

	it("requires https URLs and a bare CORS origin", () => {
		const errors = deployEnvErrors({
			...valid,
			BETTER_AUTH_URL: "http://linkden.example.workers.dev",
			CORS_ORIGIN: "https://linkden.example.workers.dev/",
			NEXT_PUBLIC_SERVER_URL: "not a url",
		});
		expect(errors).toHaveLength(3);
		expect(errors.join("\n")).toMatch(/BETTER_AUTH_URL must be an https:\/\/ URL/);
		expect(errors.join("\n")).toMatch(/NEXT_PUBLIC_SERVER_URL is not a valid URL/);
		expect(errors.join("\n")).toMatch(/CORS_ORIGIN must be a bare origin/);
	});

	it("requires bare origins for the URLs the client and Better Auth build on", () => {
		const site = valid.NEXT_PUBLIC_SITE_URL;
		const errors = deployEnvErrors({
			...valid,
			NEXT_PUBLIC_SERVER_URL: `${site}/`,
			BETTER_AUTH_URL: `${site}/api`,
		});
		// One error each (not also a same-origin mismatch), without echoing the value.
		expect(errors).toEqual([
			"BETTER_AUTH_URL must be a bare origin (no credentials, path, query or trailing slash).",
			"NEXT_PUBLIC_SERVER_URL must be a bare origin (no credentials, path, query or trailing slash).",
		]);
	});

	it("never echoes URL credentials into deploy errors", () => {
		for (const [value, message] of [
			["https://user:hunter2@linkden.example.workers.dev", "must be a bare origin"],
			["http://user:hunter2@linkden.example.workers.dev", "must be an https:// URL"],
			["https://user:hunter2@bad host", "is not a valid URL"],
		]) {
			const errors = deployEnvErrors({ ...valid, BETTER_AUTH_URL: value }).join("\n");
			expect(errors).toContain(`BETTER_AUTH_URL ${message}`);
			expect(errors).not.toContain("hunter2");
		}
	});

	it("reports a malformed site URL once instead of blaming the other URLs", () => {
		expect(
			deployEnvErrors({ ...valid, NEXT_PUBLIC_SITE_URL: "http://linkden.example.workers.dev" }),
		).toEqual(["NEXT_PUBLIC_SITE_URL must be an https:// URL."]);
	});

	it("reports a site URL with a path or query once, against the site URL itself", () => {
		const site = valid.NEXT_PUBLIC_SITE_URL;
		const message =
			"NEXT_PUBLIC_SITE_URL must be a bare origin (no credentials, path or query; one trailing slash is allowed).";
		for (const value of [
			`${site}/foo`,
			`${site}?ref=x`,
			"https://user:pw@linkden.example.workers.dev",
		]) {
			expect(deployEnvErrors({ ...valid, NEXT_PUBLIC_SITE_URL: value })).toEqual([message]);
			// With SITE_DOMAIN the site URL is still checked, not silently skipped.
			expect(
				deployEnvErrors({
					...valid,
					SITE_DOMAIN: "linkden.example.workers.dev",
					NEXT_PUBLIC_SITE_URL: value,
				}),
			).toEqual([message]);
		}
		expect(deployEnvErrors({ ...valid, NEXT_PUBLIC_SITE_URL: `${site}/` })).toEqual([]);
	});

	it("rejects values with surrounding whitespace", () => {
		expect(deployEnvErrors({ ...valid, BETTER_AUTH_URL: " https://a.example " })[0]).toMatch(
			/whitespace/,
		);
	});

	it("keeps publishing off by default and rejects incomplete or ambiguous opt-ins", () => {
		expect(deployEnvErrors({ ...valid, PUBLICATION_ENABLED: "false" })).toEqual([]);
		for (const name of ["PUBLICATION_ENABLED", "PUBLICATION_SCHEDULER_ENABLED"] as const)
			expect(deployEnvErrors({ ...valid, [name]: "TRUE" }).join("\n")).toContain(
				`${name} must be exactly true or false`,
			);
		expect(deployEnvErrors({ ...valid, PUBLICATION_ENABLED: "true" }).join("\n")).toContain(
			"Publication is not configured",
		);
		expect(
			deployEnvErrors({ ...valid, PUBLICATION_SCHEDULER_ENABLED: "true" }).join("\n"),
		).toContain("Scheduled publication requires");
		expect(
			deployEnvErrors({
				...valid,
				PUBLICATION_ENABLED: "true",
				PUBLICATION_SCHEDULER_ENABLED: "true",
				PUBLICATION_TARGET: "staging",
				PUBLICATION_RENDERER_SOURCE_ID: "a".repeat(40),
				PUBLICATION_GITHUB_TOKEN: "server-only-token",
				PUBLIC_SITE_URL: "https://linkden-public-staging.owner.workers.dev",
			}),
		).toEqual([]);
	});

	it("requires the same-origin URLs to match SITE_DOMAIN", () => {
		const site = "https://links.example.com";
		const sameOrigin = {
			...valid,
			SITE_DOMAIN: "links.example.com",
			BETTER_AUTH_URL: site,
			CORS_ORIGIN: site,
			NEXT_PUBLIC_SERVER_URL: site,
			NEXT_PUBLIC_SITE_URL: `${site}/`,
		};
		expect(deployEnvErrors(sameOrigin)).toEqual([]);
		const errors = deployEnvErrors({ ...sameOrigin, BETTER_AUTH_URL: valid.BETTER_AUTH_URL });
		expect(errors).toEqual([
			`BETTER_AUTH_URL (${valid.BETTER_AUTH_URL}) must be ${site} when SITE_DOMAIN is set.`,
		]);
	});

	it.each([
		"links.example.com ",
		" ",
		"links.example.com:8443",
		"https://links.example.com",
		"links.example.com/x",
		"Links.example.com",
	])("rejects SITE_DOMAIN %j once, before anything is deployed", (SITE_DOMAIN) => {
		const site = "https://links.example.com";
		const env = {
			...valid,
			SITE_DOMAIN,
			BETTER_AUTH_URL: site,
			CORS_ORIGIN: site,
			NEXT_PUBLIC_SERVER_URL: site,
			NEXT_PUBLIC_SITE_URL: site,
		};
		expect(deployEnvErrors(env)).toEqual([
			"SITE_DOMAIN must be a bare hostname such as links.example.com (no scheme, port, path or spaces).",
		]);
		expect(() => resolveServingConfiguration(env)).toThrow("SITE_DOMAIN must be a bare hostname");
	});

	it("treats an empty SITE_DOMAIN (unset GitHub variable) as unset", () => {
		expect(deployEnvErrors({ ...valid, SITE_DOMAIN: "" })).toEqual([]);
		expect(resolveServingConfiguration({ SITE_DOMAIN: "" }).webDomain).toBeUndefined();
	});

	it("requires every URL to be the web worker's origin on workers.dev (API via the web bridge)", () => {
		const api = "https://linkden-api.example.workers.dev";
		const errors = deployEnvErrors({ ...valid, BETTER_AUTH_URL: api, NEXT_PUBLIC_SERVER_URL: api });
		expect(errors).toEqual([
			"BETTER_AUTH_URL must match NEXT_PUBLIC_SITE_URL in legacy mode; browser API calls use the web service binding.",
			"NEXT_PUBLIC_SERVER_URL must match NEXT_PUBLIC_SITE_URL in legacy mode; browser API calls use the web service binding.",
		]);
	});
});

describe("parity with the runtime secret check (packages/auth)", () => {
	it("uses the same default secret and minimum length", () => {
		expect(BETTER_AUTH_DEFAULT_SECRET).toBe(runtimeAuth.BETTER_AUTH_DEFAULT_SECRET);
		expect(MIN_AUTH_SECRET_LENGTH).toBe(runtimeAuth.MIN_AUTH_SECRET_LENGTH);
	});
});

describe("Workers invocation logs stay off (they record full URLs incl. tokens)", () => {
	it("disables them on both the API and the web worker", async () => {
		const { readFileSync } = await import("node:fs");
		const src = readFileSync(new URL("../alchemy.run.ts", import.meta.url), "utf8");
		expect(src.match(/observability: \{ logs: \{ invocationLogs: false \} \}/g)).toHaveLength(2);
	});
});

describe("local wrangler.jsonc matches the production runtime", () => {
	it("pins the same compatibility date as alchemy.run.ts", async () => {
		const { readFileSync } = await import("node:fs");
		const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
		const prod = /const COMPATIBILITY_DATE = "([^"]+)"/.exec(read("../alchemy.run.ts"))?.[1];
		const local = /"compatibility_date":\s*"([^"]+)"/.exec(
			read("../../../apps/server/wrangler.jsonc"),
		)?.[1];
		expect(prod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(local).toBe(prod);
	});
});

describe("bindings of the API Worker", () => {
	const read = async (rel: string) => {
		const { readFileSync } = await import("node:fs");
		return readFileSync(new URL(rel, import.meta.url), "utf8");
	};

	it("gives the backup bucket and Cloudflare email to the API Worker only", async () => {
		const src = await read("../alchemy.run.ts");
		const server = src.indexOf('await Worker("server"');
		const web = src.indexOf("await Nextjs(");
		expect(server).toBeGreaterThan(-1);
		expect(web).toBeGreaterThan(server);
		for (const binding of [
			"BACKUPS_BUCKET: backupsBucket",
			"CF_VERSION_METADATA: VersionMetadata()",
			"EMAIL: EmailSender()",
		]) {
			expect(src.split(binding)).toHaveLength(2);
			expect(src.slice(server, web)).toContain(binding);
		}
		// The handle appears where it is made and in that one binding, nowhere else.
		expect(src.match(/\bbackupsBucket\b/g)).toHaveLength(2);

		const local = await read("../../../apps/server/wrangler.jsonc");
		expect(local).toMatch(/"binding": "BACKUPS_BUCKET",\s*"bucket_name": "linkden-backups"/);
		expect(local).toMatch(/"version_metadata": \{ "binding": "CF_VERSION_METADATA" \}/);
		expect(local).toContain('"send_email": [{ "name": "EMAIL" }]');
		// A remote binding sends real email from a local stack.
		for (const config of [src, local]) expect(config).not.toMatch(/"?remote"?: true/);
	});

	// The GitHub schedule is gone, so without this argument nothing makes a copy.
	it("hands the backup bucket to the daily job", async () => {
		expect(await read("../../../apps/server/src/index.ts")).toMatch(
			/runScheduledMaintenance\([^;]*\benv\.BACKUPS_BUCKET\b/,
		);
	});

	it("runs the daily job at the hour the editor shows", async () => {
		const cron = `0 ${DAILY_JOB_HOUR_UTC} * * *`;
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of alchemy.run.ts
		expect(await read("../alchemy.run.ts")).toContain("crons: [`0 ${DAILY_JOB_HOUR_UTC} * * *`");
		expect(await read("../../../apps/server/wrangler.jsonc")).toContain(`"crons": ["${cron}"]`);
		expect(await read("../../../apps/server/src/index.ts")).toContain(`event.cron === "${cron}"`);
	});
});
