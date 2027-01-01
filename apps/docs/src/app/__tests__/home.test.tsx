import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Footer } from "../../components/footer";
import HomePage, { metadata } from "../(home)/page";

vi.mock("../../components/home/captures", async () => {
	const { themePresets } = await import("../../../../../packages/ui/src/themes");
	const image = (name: string) => ({ src: `/${name}.webp`, width: 100, height: 200 });
	const both = (name: string) => ({ light: image(`${name}-light`), dark: image(`${name}-dark`) });
	return {
		captures: {
			heroPage: image("hero"),
			blockEditor: both("editor"),
			previewSheet: both("preview"),
			inbox: both("inbox"),
			walletPass: image("pass"),
		},
		themeCaptures: themePresets.map(({ name }) => ({
			name,
			primary: ["#000000", "#ffffff"],
			page: both(name),
		})),
	};
});
vi.mock("next/link", () => ({
	default: ({ children, ...props }: { children: ReactNode; href: string }) => (
		<a {...props}>{children}</a>
	),
}));

const copied = vi.fn();
beforeEach(() => {
	copied.mockReset().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: copied } });
	render(<HomePage />);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const page = () => document.querySelector(".ld-home")!;

describe("landing page", () => {
	it("keeps its sections in order", () => {
		const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
			"Your link in bio, on your own Cloudflare.",
		);
		expect(headings).toEqual([
			"Why host your own",
			"See it before you save it",
			"Make it yours",
			"Let people reach you",
			"Where everything lives",
			"Is it right for you?",
			"Set it up",
			"Common questions",
			"Ready to move in?",
		]);
	});

	it("puts what you need straight under the two hero actions", () => {
		const actions = document.querySelector(".ld-hero .ld-actions")!;
		expect(
			within(actions as HTMLElement)
				.getAllByRole("link")
				.map((a) => a.textContent),
		).toEqual(["Deploy your page", "Try it on your computer"]);
		expect(actions.nextElementSibling?.textContent).toBe(
			"Both need a terminal. Only deploying needs a Cloudflare account. LinkDen is free; Cloudflare may charge for what you use.",
		);
	});

	it("tells people on Windows what to use", () => {
		expect(page().textContent).toContain("On Windows, use WSL");
	});

	it("promises only what LinkDen does about tracking", () => {
		const words = `${page().textContent} ${JSON.stringify(metadata)}`;
		expect(words).not.toMatch(/track (anyone|your visitors)/i);
		expect(words).toContain("doesn't record visits or clicks");
	});

	it("says that saving messages to the inbox is the default", () => {
		expect(page().textContent).toContain(
			"By default, the contact form saves to an inbox in the editor.",
		);
	});

	it("says who owns the site and what happens to messages", () => {
		const words = page().textContent;
		expect(words).toContain("The first person to create an account owns the site.");
		expect(words).not.toContain("finish setup");
		expect(words).toContain("Emailed copies stay in your mailbox.");
		expect(words).toContain("Nightly copies keep them for about 30 more.");
		expect(words).toContain("Uploaded images, nightly copies");
	});

	it("names its links so they make sense alone", () => {
		for (const name of [
			"Moving from another service? Bring your links",
			"See what an Apple Wallet pass needs",
		]) {
			expect(screen.getByRole("link", { name })).toBeTruthy();
		}
		expect(
			screen
				.getByRole("link", { name: "Moving from another service? Bring your links" })
				.getAttribute("href"),
		).toBe("/docs/guide/export-import#move-from-linktree");
		render(<Footer />);
		expect(screen.getByRole("link", { name: "Add blocks" }).getAttribute("href")).toBe(
			"/docs/guide/blocks",
		);
		// Written like the titles of the two pages.
		expect(screen.getByRole("link", { name: "Privacy Policy" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Terms of Service" })).toBeTruthy();
	});

	it("lists what to install before what only a deploy needs", () => {
		const needs = document.querySelector(".ld-needs")!;
		expect([...needs.querySelectorAll("dt")].map((term) => term.textContent)).toEqual([
			"A terminal, Git and OpenSSL",
			"Bun and Node.js 24",
			"Cloudflare",
			"An Alchemy state store",
		]);
		expect(needs.textContent).toContain("You run a few commands and edit some settings files.");
		expect(needs.textContent).toContain("A folder on your computer is enough.");
		expect(needs.closest("section")?.textContent).toContain(
			"You need these four things to deploy, and only the first two to try it on your computer.",
		);
	});

	it("draws the arch in the hero, the theme picker and the closing band only", () => {
		const places = [...document.querySelectorAll(".ld-door")].map(
			(door) => door.closest(".ld-hero, .ld-picker, .ld-closing")?.className,
		);
		expect(places).toEqual(["ld-hero", "ld-picker", "ld-picker", "ld-closing"]);
		const closing = document.querySelector<HTMLElement>(".ld-closing")!;
		expect(
			within(closing).getByText("The guide takes you from the code to your page."),
		).toBeTruthy();
		expect(
			within(closing).getByRole("link", { name: "Deploy your page" }).getAttribute("href"),
		).toBe("/docs/self-hosting/deploy");
	});
});

describe("setup commands", () => {
	it("gives every terminal its own block and copy button", () => {
		const steps = [...document.querySelectorAll<HTMLElement>(".ld-steps > li")].map((step) =>
			[...step.querySelectorAll("figure")].map((block) => [
				block.querySelector("figcaption")?.textContent,
				within(block).getByRole("button").getAttribute("aria-label"),
			]),
		);
		expect(steps).toEqual([
			[[undefined, "Copy the commands for step 1"]],
			[
				["Prepare the database", "Copy the database command"],
				["Start the API and leave it running", "Copy the API command"],
				["In a second terminal, start the editor", "Copy the editor command"],
			],
			[[undefined, "Copy the command for step 3"]],
			[[undefined, "Copy the command for step 4"]],
		]);
		// A server keeps its terminal, so it can only be alone in a block.
		for (const { textContent } of document.querySelectorAll(".ld-command code")) {
			if (/\bdev\b|dev:/.test(textContent)) expect(textContent.split("\n")).toHaveLength(1);
		}
	});

	it("stops after a failed clone", () => {
		const lines = document.querySelector(".ld-steps .ld-command code")!.textContent.split("\n");
		expect(lines).toHaveLength(3);
		for (const line of lines.slice(0, -1)) expect(line).toMatch(/ &&$/);
	});

	it("lets the repository address break after a slash only", () => {
		const code = document.querySelector(".ld-steps .ld-command code")!;
		expect(code.innerHTML).toContain("https://<wbr>github.com/<wbr>MrDemonWolf/<wbr>linkden.git");
		expect(code.textContent).toContain("git clone https://github.com/MrDemonWolf/linkden.git");
		const paths = [...document.querySelectorAll(".ld-command code")].filter(
			(block) => !block.textContent?.includes("://"),
		);
		expect(paths.some((block) => block.textContent?.includes("packages/infra/.env"))).toBe(true);
		for (const block of paths) expect(block.querySelector("wbr")).toBeNull();
	});

	it("says where to look and how to stop before step 3", () => {
		const step = document.querySelectorAll(".ld-steps > li")[1];
		expect(step?.textContent).toContain("You can skip this step.");
		expect(step?.querySelector(".ld-commands")?.lastElementChild?.textContent).toBe(
			"Open http://localhost:3001 in your browser. You should see setup. When you're done, press Ctrl+C in both terminals.",
		);
	});

	it("never replaces an existing settings file", () => {
		const step = document.querySelectorAll(".ld-steps > li")[2];
		expect(step?.querySelector(".ld-command code")?.textContent).toBe(
			"cp -n .env.example packages/infra/.env",
		);
		expect(step?.textContent).toContain("the command leaves it as it is");
	});

	it("keeps the state store apart from the settings file", () => {
		const step = document.querySelectorAll<HTMLElement>(".ld-steps > li")[2]!;
		expect(step.textContent).toContain("your site address and two secrets.");
		expect(
			within(step).getByRole("link", { name: "set up your state store" }).getAttribute("href"),
		).toBe("/docs/self-hosting/cloudflare#alchemy-state");
	});

	it("warns about what a deploy can take over before its command, and says to claim after it", () => {
		const step = document.querySelectorAll<HTMLElement>(".ld-steps > li")[3]!;
		expect(step.querySelector("h3 + p")?.textContent).toBe(
			"Check your Cloudflare account first. Deploying can take over Workers, a database, storage or a domain that another site already uses.",
		);
		expect(
			within(step)
				.getByRole("link", { name: "Check your Cloudflare account first" })
				.getAttribute("href"),
		).toBe("/docs/self-hosting/deploy#5-deploy");
		expect(step.querySelector(".ld-commands")?.lastElementChild?.textContent).toBe(
			"Open the site right away and create your account. Until you do, anyone who finds the address can claim it.",
		);
	});

	it("copies the commands and says so", async () => {
		const button = screen.getByRole("button", { name: "Copy the API command" });
		await act(async () => void fireEvent.click(button));
		expect(copied).toHaveBeenCalledWith("bun run dev:server");
		expect(within(button.closest("figure")!).getByRole("status").textContent).toBe("Copied");
	});

	it("says what to do when copying fails", async () => {
		copied.mockRejectedValue(new Error("blocked"));
		const button = screen.getByRole("button", { name: "Copy the editor command" });
		await act(async () => void fireEvent.click(button));
		expect(within(button.closest("figure")!).getByRole("status").textContent).toBe(
			"Couldn't copy. Select the text instead.",
		);
	});
});
