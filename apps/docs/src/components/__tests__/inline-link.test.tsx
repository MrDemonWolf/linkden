import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { InlineLink } from "../inline-link";

afterEach(cleanup);

it("marks a link of a few letters, so it gets room at its sides", () => {
	render(
		<>
			<InlineLink href="/a">D1</InlineLink>
			<InlineLink href="/b">Inbox</InlineLink>
			<InlineLink href="/c">Themes and design</InlineLink>
		</>,
	);
	const short = (name: string) => screen.getByRole("link", { name }).hasAttribute("data-short");
	expect(["D1", "Inbox", "Themes and design"].map(short)).toEqual([true, true, false]);
});

it("says when a link opens a new tab", () => {
	render(
		<>
			<InlineLink href="https://git-scm.com">Git</InlineLink>
			<InlineLink href="/b">Inbox</InlineLink>
		</>,
	);
	const git = screen.getByRole("link", { name: /^Git ?\(opens in new tab\)$/ });
	expect(git.getAttribute("target")).toBe("_blank");
	expect(git.hasAttribute("data-short")).toBe(true);
	expect(screen.getByRole("link", { name: "Inbox" }).hasAttribute("target")).toBe(false);
});
