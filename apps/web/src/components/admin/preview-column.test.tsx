import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useContext, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_QUERY } from "@/hooks/use-media-query";
import { PreviewFrameContext } from "./page-preview-viewport";
import { PreviewColumn } from "./preview-column";
import { type PreviewRegistration, PreviewSlotState } from "./preview-slot";

const loaded = vi.hoisted(() => ({ preview: false }));
vi.mock("./page-preview", () => {
	loaded.preview = true;
	return {
		PagePreview: ({ focusBlockId }: { focusBlockId?: string }) => {
			const frame = useContext(PreviewFrameContext);
			return (
				<p>
					page in {frame?.place}, {frame?.mode}, open: {focusBlockId ?? "none"}
				</p>
			);
		},
	};
});
vi.mock("@/utils/trpc", () => ({
	trpc: {
		public: {
			getPage: {
				queryOptions: () => ({
					queryKey: ["page"],
					queryFn: async () => ({ settings: { defaultColorMode: "dark" } }),
				}),
			},
		},
	},
}));
vi.mock("@/components/ui/tooltip", () => ({
	TooltipHint: ({ children }: { children: ReactNode }) => children,
}));

function mount(first: PreviewRegistration | null) {
	const client = new QueryClient();
	const tree = (reg: PreviewRegistration | null) => (
		<QueryClientProvider client={client}>
			<PreviewSlotState value={reg}>
				<PreviewColumn />
			</PreviewSlotState>
		</QueryClientProvider>
	);
	const { rerender } = render(tree(first));
	return (next: PreviewRegistration | null) => rerender(tree(next));
}

beforeEach(() => {
	localStorage.clear();
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query === LG_QUERY,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("PreviewColumn", () => {
	// First: nothing has asked for the page preview yet.
	it("downloads the page preview only once a page registers one", async () => {
		const register = mount(null);
		expect(screen.queryByRole("complementary")).toBeNull();
		expect(loaded.preview).toBe(false);
		register({ focusBlockId: "b" });
		expect(await screen.findByText("page in rail, dark, open: b")).toBeTruthy();
	});

	it("has one row with the title, the light and dark control and the hide button", async () => {
		mount({});
		expect(screen.getByRole("heading", { level: 2, name: "Preview" })).toBeTruthy();
		await screen.findByText(/page in rail, dark/);
		fireEvent.click(screen.getByRole("radio", { name: "Preview in light mode" }));
		expect(screen.getByRole("radiogroup", { name: "Preview color mode" })).toBeTruthy();
		expect(await screen.findByText(/page in rail, light/)).toBeTruthy();
	});

	it("hides and shows, and keeps the focus on the button that does it", async () => {
		mount({});
		fireEvent.click(screen.getByRole("button", { name: "Hide preview" }));
		const show = screen.getByRole("button", { name: "Show preview" });
		await waitFor(() => expect(document.activeElement).toBe(show));
		// One action, one icon.
		expect(show.querySelectorAll("svg")).toHaveLength(1);
		expect(show.className).toContain("pointer-coarse:h-11");
		expect(localStorage.getItem("admin.preview.collapsed")).toBe("1");
		fireEvent.click(show);
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hide preview" })),
		);
	});

	it("starts on the alternate view when asked, and switches with a control in place of the title", async () => {
		const register = mount({
			altView: { label: "Sharing", node: <p>share card</p> },
			altDefault: true,
		});
		expect(screen.getByText("share card")).toBeTruthy();
		expect(screen.queryByRole("radiogroup", { name: "Preview color mode" })).toBeNull();
		expect(screen.getByRole("heading", { level: 2, name: "Preview" }).className).toContain(
			"sr-only",
		);
		fireEvent.click(screen.getByRole("radio", { name: "Page" }));
		expect(await screen.findByText(/page in rail/)).toBeTruthy();
		expect(screen.queryByText("share card")).toBeNull();

		// The next screen starts on its own default.
		register({});
		register({ altView: { label: "Sharing", node: <p>share card</p> }, altDefault: true });
		expect(screen.getByText("share card")).toBeTruthy();
	});

	it("shows a page's own preview without the light and dark control", () => {
		mount({ preview: <p>wallet pass</p>, size: "wide" });
		expect(screen.getByText("wallet pass")).toBeTruthy();
		expect(screen.queryByRole("radiogroup")).toBeNull();
	});
});

/** Stands in for BlockEditPanel: local, unsaved field state. */
function Editor({ label }: { label: string }) {
	const [title, setTitle] = useState("");
	return <input aria-label={label} value={title} onChange={(e) => setTitle(e.target.value)} />;
}

const withPanel = (id: string): PreviewRegistration => ({
	panel: <Editor key={id} label={`Title ${id}`} />,
});

// The old place of the block editor, until the closing pass takes `panel` out.
describe("PreviewColumn with a panel", () => {
	it("keeps the editor's unsaved fields across Show preview / Back to editor", async () => {
		mount(withPanel("a"));
		fireEvent.change(screen.getByLabelText("Title a"), { target: { value: "Draft title" } });

		act(() => fireEvent.click(screen.getByRole("button", { name: "Show preview" })));
		expect(await screen.findByText(/page in rail/)).toBeTruthy();
		act(() => fireEvent.click(screen.getByRole("button", { name: "Back to editor" })));

		expect((screen.getByLabelText("Title a") as HTMLInputElement).value).toBe("Draft title");
	});

	it("opens the next edited block in the editor, not the preview", () => {
		const register = mount(withPanel("a"));
		act(() => fireEvent.click(screen.getByRole("button", { name: "Show preview" })));
		register(withPanel("b"));
		expect(screen.getByRole("button", { name: "Show preview" })).toBeTruthy();
		expect(screen.queryByText(/page in rail/)).toBeNull();
	});

	it("reopens the same block in the editor after the editor was closed mid-peek", () => {
		const register = mount(withPanel("a"));
		act(() => fireEvent.click(screen.getByRole("button", { name: "Show preview" })));
		register({});
		register(withPanel("a"));
		expect(screen.getByRole("button", { name: "Show preview" })).toBeTruthy();
		expect(screen.queryByText(/page in rail/)).toBeNull();
	});
});
