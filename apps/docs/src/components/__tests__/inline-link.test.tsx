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
