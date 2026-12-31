import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "@playwright/test";

const ORIGIN = "https://profile.example.test";
const TYPES: Record<string, string> = {
	html: "text/html",
	js: "text/javascript",
	css: "text/css",
	svg: "image/svg+xml",
	woff2: "font/woff2",
};

/** What each spam check's own script draws: a box of the size its documentation gives. */
const SPAM_CHECKS: Record<string, { global: string; width: number; height: number }> = {
	"challenges.cloudflare.com": { global: "turnstile", width: 300, height: 65 },
	"www.google.com": { global: "grecaptcha", width: 304, height: 78 },
	"js.hcaptcha.com": { global: "hcaptcha", width: 303, height: 78 },
};

/** Builds pages of public-page.build.ts into `folder`. About half a second each. */
export function buildPages(folder: string, names: string[]) {
	execFileSync("bun", [path.join(import.meta.dirname, "public-page.build.ts"), folder, ...names], {
		stdio: ["ignore", "ignore", "inherit"],
	});
}

export interface PublicSite {
	/** Every script the page has asked for, by its text. */
	scripts: string[];
	/** Errors in the console and errors nothing caught. */
	errors: string[];
	/** Hosts the page asked besides its own. */
	outside: Set<string>;
	/** Messages the contact form sent. */
	sent: unknown[];
	/** Holds back every script with this text until the answer is called. */
	hold(marker: string): () => void;
	/** Refuses every script with this text until the answer is called. */
	block(marker: string): () => void;
	/** Holds back the contact form's next send until the answer is called with a status. */
	holdSend(): (status: number) => void;
	goto(): Promise<void>;
}

/**
 * Serves one built page to `page` from the disk. Nothing else is answered, so
 * a test can't reach a real service or send a real message.
 */
export async function servePage(
	context: BrowserContext,
	page: Page,
	folder: string,
	{ textScale = 100, javaScriptEnabled = true } = {},
): Promise<PublicSite> {
	const held = new Map<string, Promise<void>>();
	const blocked = new Set<string>();
	let reply = Promise.resolve(200);
	const site: PublicSite = {
		scripts: [],
		errors: [],
		outside: new Set(),
		sent: [],
		hold(marker) {
			let release = () => {};
			held.set(marker, new Promise((done) => (release = done)));
			return () => {
				held.delete(marker);
				release();
			};
		},
		block(marker) {
			blocked.add(marker);
			return () => blocked.delete(marker);
		},
		holdSend() {
			let answer = (_status: number) => {};
			reply = new Promise((done) => (answer = done));
			return answer;
		},
		async goto() {
			// Firefox's load event can wait for the very script that is held back.
			await page.goto(`${ORIGIN}/`, { waitUntil: held.size ? "domcontentloaded" : "load" });
			// Without JavaScript, Firefox never answers an evaluate that waits.
			if (javaScriptEnabled) await page.evaluate(() => document.fonts.ready);
		},
	};
	page.on("pageerror", (error) => site.errors.push(error.message));
	page.on("console", (message) => message.type() === "error" && site.errors.push(message.text()));
	await context.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.protocol === "blob:" || url.protocol === "data:") return route.fallback();
		if (url.hostname === "api.example.test") {
			site.sent.push(route.request().postDataJSON());
			const status = await reply;
			return route.fulfill({
				status,
				headers: { "access-control-allow-origin": ORIGIN },
				json: { success: status === 200 },
			});
		}
		if (url.origin !== ORIGIN) {
			site.outside.add(url.hostname);
			const check = SPAM_CHECKS[url.hostname];
			if (!check || route.request().resourceType() !== "script") return route.abort();
			const ready = url.searchParams.get("onload");
			return route.fulfill({
				contentType: TYPES.js,
				body: `window.${check.global}={render(box,options){box.innerHTML='<div data-spam-check style="width:${check.width}px;height:${check.height}px;background:#ccc"></div>';setTimeout(()=>options.callback("solved"));return "1"},remove(){}};window[${JSON.stringify(ready)}]?.();`,
			});
		}
		const file = path.join(folder, url.pathname === "/" ? "index.html" : url.pathname);
		if (!existsSync(file)) return route.fulfill({ status: 404, body: "" });
		const contentType = TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream";
		const contents = readFileSync(file);
		if (contentType === TYPES.js) {
			const script = String(contents);
			site.scripts.push(script);
			for (const [marker, wait] of held) if (script.includes(marker)) await wait;
			if ([...blocked].some((marker) => script.includes(marker))) return route.abort();
		}
		if (contentType === TYPES.html && textScale !== 100)
			return route.fulfill({
				contentType,
				body: String(contents).replace(
					"</head>",
					`<style>html{font-size:${textScale}%}</style></head>`,
				),
			});
		return route.fulfill({ contentType, body: contents });
	});
	return site;
}
