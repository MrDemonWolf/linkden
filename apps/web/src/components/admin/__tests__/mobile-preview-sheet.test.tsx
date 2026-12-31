import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useContext } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { MobilePreviewSheet } from "../mobile-preview-sheet";
import { PreviewFrameContext } from "../page-preview-viewport";
import { type PreviewRegistration, PreviewSlotState } from "../preview-slot";

function Page() {
	const frame = useContext(PreviewFrameContext);
	return (
		<p>
			page in {frame?.place}, {frame?.mode}
		</p>
	);
}
vi.mock("../page-preview", () => ({ PagePreview: () => <Page /> }));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		public: {
			getPage: {
				queryOptions: () => ({
					queryKey: ["page"],
					queryFn: async () => ({ settings: { defaultColorMode: "light" } }),
				}),
			},
		},
	},
}));

const UNSAVED = "Includes changes you haven't saved.";

function Form({ isDirty }: { isDirty: boolean }) {
	useUnsavedChanges(isDirty);
	return null;
}

function mount(
	reg: PreviewRegistration,
	props: Partial<ComponentProps<typeof MobilePreviewSheet>> = {},
	isDirty = false,
) {
	const onOpenChange = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<PreviewSlotState value={reg}>
				<Form isDirty={isDirty} />
				<MobilePreviewSheet open onOpenChange={onOpenChange} {...props} />
			</PreviewSlotState>
		</QueryClientProvider>,
	);
	return onOpenChange;
}

beforeEach(() => {
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("has one header with the title, the light and dark control and Close, and no Share", async () => {
	const onOpenChange = mount({});
	expect(screen.getByRole("dialog", { name: "Preview" })).toBeTruthy();
	const title = screen.getByRole("heading", { level: 2, name: "Preview" });
	// With large text the buttons go under it, or the title breaks after every letter.
	expect(title.classList).not.toContain("min-w-0");
	expect(title.parentElement?.classList).toContain("flex-wrap");
	expect(await screen.findByText("page in sheet, light")).toBeTruthy();
	fireEvent.click(screen.getByRole("radio", { name: "Preview in dark mode" }));
	expect(await screen.findByText("page in sheet, dark")).toBeTruthy();
	expect(screen.queryByRole("button", { name: /share/i })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("starts on the sheet, so one Escape closes it", async () => {
	const onOpenChange = mount({});
	await waitFor(() =>
		expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Preview" })),
	);
	expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
	fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	expect(onOpenChange).toHaveBeenCalledWith(false, "escape-key");
});

it("still draws children it is given", () => {
	mount({}, { children: <Page /> });
	expect(screen.getByText(/page in sheet/)).toBeTruthy();
});

it("offers both views of a page with an alternate one", async () => {
	mount({ altView: { label: "Sharing", node: <p>share card</p> }, altDefault: true });
	expect(screen.getByText("share card")).toBeTruthy();
	expect(screen.queryByRole("radiogroup", { name: "Preview color mode" })).toBeNull();
	fireEvent.click(screen.getByRole("radio", { name: "Page" }));
	expect(await screen.findByText(/page in sheet/)).toBeTruthy();
	// With large text it takes a row of its own, or the light and dark control lies on top of it.
	const box = screen.getByRole("radio", { name: "Page" }).closest(".min-w-0.grow");
	expect(box?.classList).toContain("basis-32");
	expect(box?.classList).not.toContain("flex-1");
	expect(box?.parentElement?.classList).toContain("flex-wrap");
});

it("says only that changes are unsaved beside another kind of preview", () => {
	mount({ preview: <p>wallet pass</p> }, {}, true);
	expect(screen.getByText("wallet pass")).toBeTruthy();
	expect(screen.getByText(UNSAVED)).toBeTruthy();
	cleanup();
	mount({ preview: <p>wallet pass</p> });
	expect(screen.queryByText(UNSAVED)).toBeNull();
});
