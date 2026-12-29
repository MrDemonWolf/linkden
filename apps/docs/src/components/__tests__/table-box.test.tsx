import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TableBox } from "../table-box";
import { tableParts } from "../table-parts";

let measure = () => {};
let width = 0;
beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(run: () => void) {
				measure = run;
			}
			observe() {
				measure();
			}
			disconnect() {}
		},
	);
	vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(() => width);
	vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(300);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("is a named Tab stop only while the table is cut off", () => {
	width = 300;
	render(
		<article>
			<h2>Limits</h2>
			<p>Each one has a reason.</p>
			<TableBox />
		</article>,
	);
	expect(screen.queryByRole("region")).toBeNull();
	expect(screen.getByRole("table").parentElement?.hasAttribute("tabindex")).toBe(false);
	width = 600;
	act(() => measure());
	expect(screen.getByRole("region", { name: "Table: Limits" }).tabIndex).toBe(0);
});

it("writes its roles out, so stacked rows stay a table", () => {
	width = 300;
	const { thead: Head, tbody: Body, tr: Row, th: Heading, td: Cell } = tableParts;
	const { container } = render(
		<TableBox>
			<Head>
				<Row>
					<Heading>Name</Heading>
				</Row>
			</Head>
			<Body>
				<Row>
					<Cell>blocks.create</Cell>
				</Row>
			</Body>
		</TableBox>,
	);
	const roles = [...container.querySelectorAll("table, table *")].map((part) =>
		part.getAttribute("role"),
	);
	expect(roles).toEqual(["table", "rowgroup", "row", "columnheader", "rowgroup", "row", "cell"]);
});
