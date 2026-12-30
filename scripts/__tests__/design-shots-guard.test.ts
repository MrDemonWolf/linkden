// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { assertDisposableStack } from "../design-screenshots/lib";

it.each([
	"https://links.example.com",
	"http://links.example.com",
	"https://localhost:3101",
	"http://localhost:3001",
])("refuses to run against %s", (url) => {
	expect(() => assertDisposableStack(url)).toThrow(/Refusing/);
});

it.each(["http://localhost:3101", "http://127.0.0.1:3101"])("runs against %s", (url) => {
	expect(() => assertDisposableStack(url)).not.toThrow();
});

it.each(["capture.ts", "seed.ts"])("%s checks the address before it calls the stack", (file) => {
	const source = readFileSync(new URL(`../design-screenshots/${file}`, import.meta.url), "utf8");
	const main = source.slice(source.indexOf("async function main()"));
	const guard = main.indexOf("assertDisposableStack();");
	expect(guard).toBeGreaterThan(-1);
	expect(guard).toBeLessThan(main.search(/fetch\(|launchBrowser\(/));
});
