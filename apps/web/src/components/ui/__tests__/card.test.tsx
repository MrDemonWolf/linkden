import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Alert } from "../alert";
import { Card, CardContent, CardHeader, CardTitle } from "../card";

afterEach(cleanup);

it("uses 16px on phones and 24px from sm, with 16px between its heading and its content", () => {
	render(
		<Card>
			<CardHeader>
				<CardTitle>Branding</CardTitle>
			</CardHeader>
			<CardContent>Fields</CardContent>
		</Card>,
	);
	const classes = (part: string) =>
		document.querySelector(`[data-slot="${part}"]`)?.className.split(/\s+/) ?? [];
	expect(classes("card")).toEqual(expect.arrayContaining(["py-4", "sm:py-6", "gap-4"]));
	expect(classes("card").filter((name) => /^sm:gap-/.test(name))).toEqual([]);
	for (const part of ["card-header", "card-content"]) {
		expect(classes(part), part).toEqual(expect.arrayContaining(["px-4", "sm:px-6"]));
	}
	for (const part of ["card", "card-header", "card-content"]) {
		expect(
			classes(part).filter((name) => /-5$/.test(name)),
			part,
		).toEqual([]);
	}
});

describe("card headings", () => {
	it("exposes a native section heading without an extra wrapper", () => {
		render(<CardTitle>Branding</CardTitle>);
		expect(screen.getByRole("heading", { level: 2, name: "Branding" }).tagName).toBe("H2");
	});

	it("supports a native subsection heading beneath a section", () => {
		render(
			<section>
				<CardTitle>Historical reports</CardTitle>
				<CardTitle as="h3">Countries</CardTitle>
			</section>,
		);
		expect(screen.getByRole("heading", { level: 3, name: "Countries" }).tagName).toBe("H3");
		expect(document.querySelector("h2 h3, h3 h2")).toBeNull();
	});
});

describe("Alert", () => {
	it("keeps its padding and gap in px, so large text gets the room", () => {
		render(<Alert>The last nightly copy failed</Alert>);
		const alert = screen.getByText("The last nightly copy failed");
		expect(alert.classList).toContain("p-[12px]");
		expect(alert.classList).toContain("has-[>svg]:gap-x-[8px]");
	});
});
