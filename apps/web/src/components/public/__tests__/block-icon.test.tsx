import { cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockIcon } from "../block-icon";
import { EditorBlockIcon } from "../editor-block-icon";

vi.mock("../block-icon-dynamic", () => ({
	default: ({ icon }: { icon: string }) => <span data-editor-icon={icon} />,
}));

afterEach(cleanup);

describe("BlockIcon with a server-resolved glyph", () => {
	it("draws a brand path as a static svg", () => {
		const { container } = render(<BlockIcon icon="brand:x" svg={{ kind: "path", d: "M0 0h24" }} />);
		expect(container.querySelector("svg path")?.getAttribute("d")).toBe("M0 0h24");
	});

	it("draws lucide elements, including nested children", () => {
		const { container } = render(
			<BlockIcon
				icon="lucide:demo"
				svg={{
					kind: "lucide",
					node: [
						["circle", { cx: 12, cy: 12, r: 10, key: "c" }],
						["g", { key: "g" }, [["path", { d: "M1 1", key: "p" }]]],
					],
				}}
			/>,
		);
		expect(container.querySelector("svg circle")?.getAttribute("r")).toBe("10");
		expect(container.querySelector("svg g path")?.getAttribute("d")).toBe("M1 1");
	});

	it("renders nothing when the server found no such icon, or never looked", () => {
		const { container, rerender } = render(<BlockIcon icon="lucide:nope" svg={null} />);
		expect(container.innerHTML).toBe("");
		rerender(<BlockIcon icon="lucide:nope" />);
		expect(container.innerHTML).toBe("");
	});
});

describe("EditorBlockIcon", () => {
	it("looks an unresolved name up in the browser, in a box of its size", async () => {
		const { container } = render(<EditorBlockIcon icon="lucide:demo" />);
		expect(container.querySelector("span")).toHaveClass("h-5", "w-5");
		await vi.waitFor(() =>
			expect(container.querySelector('[data-editor-icon="lucide:demo"]')).not.toBeNull(),
		);
	});

	it("draws a glyph it was given, and nothing without a name", () => {
		const { container, rerender } = render(
			<EditorBlockIcon icon="brand:x" svg={{ kind: "path", d: "M0 0h24" }} />,
		);
		expect(container.querySelector("path")).not.toBeNull();
		rerender(<EditorBlockIcon icon={null} />);
		expect(container.innerHTML).toBe("");
	});

	it("keeps only the box on the server, which leaves the icon map out", async () => {
		vi.resetModules();
		vi.stubGlobal("window", undefined);
		try {
			const { EditorBlockIcon: OnServer } = await import("../editor-block-icon");
			expect(renderToString(<OnServer icon="lucide:demo" />)).toMatch(
				/^<span class="[^"]*h-5 w-5[^"]*" aria-hidden="true"><\/span>$/,
			);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
