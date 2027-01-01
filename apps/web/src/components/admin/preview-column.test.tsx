import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useContext } from "react";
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
	// These two first: nothing has asked for the page preview yet.
	it("starts hidden when it was hidden before, and downloads no page preview", async () => {
		localStorage.setItem("admin.preview.collapsed", "1");
		mount({});
		expect(screen.getByRole("button", { name: "Show preview" })).toBeTruthy();
		// Long enough for the download to start.
		await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
		expect(loaded.preview).toBe(false);
	});

	it("downloads the page preview only once a page registers one", async () => {
		const register = mount(null);
		expect(screen.queryByRole("complementary")).toBeNull();
		// A download that had started would be done after this.
		await vi.dynamicImportSettled();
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

	it("lets the buttons go under the title together, so large text never breaks it", () => {
		mount({});
		const title = screen.getByRole("heading", { level: 2, name: "Preview" });
		const buttons = screen.getByRole("button", { name: "Hide preview" }).parentElement;
		expect(buttons).toContainElement(
			screen.getByRole("radiogroup", { name: "Preview color mode" }),
		);
		expect(buttons).not.toContainElement(title);
		expect(buttons?.parentElement).toBe(title.parentElement);
		expect(title.parentElement).toHaveClass("flex-wrap");
		// At its full width the title doesn't fit beside them, which is what makes them wrap.
		expect(title).not.toHaveClass("flex-1");
	});

	it("scrolls what is under the title when it is taller than the column, so no words are cut", () => {
		mount({});
		// The wrapped row takes height from the page preview under it, which the column would clip.
		expect(screen.getByRole("heading", { level: 2 }).parentElement?.nextElementSibling).toHaveClass(
			"overflow-y-auto",
			"min-h-0",
		);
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
		expect(screen.getByText("share card").parentElement?.className).toContain("pt-3");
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

	it("stays clear of the header at the end of the page", () => {
		mount({});
		const { classList } = screen.getByRole("complementary");
		expect(classList).toContain("-mb-6");
		expect(classList).toContain("[@media(max-height:639.98px)]:mb-0");
	});
});
