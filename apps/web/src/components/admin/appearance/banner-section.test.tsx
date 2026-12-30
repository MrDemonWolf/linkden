import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DesignBannerPage from "@/app/admin/design/banner/page";
import { BannerSection } from "./banner-section";
import { pressSave, renderDesignPage, resetServer, server } from "./design-test-kit";

vi.mock("@/utils/trpc", async () => (await import("./design-test-kit")).trpcMock());
// jsdom has no WebGL.
vi.mock("@/components/public/shader-banner", () => ({ ShaderBanner: () => null }));

afterEach(cleanup);

const banner = (over: object) => (
	<BannerSection
		bannerEnabled
		bannerMode="preset"
		bannerPreset=""
		bannerCustomUrl=""
		mode="light"
		patterns={{ light: { presets: [], bg: "#FFFFFF" }, dark: { presets: [], bg: "#000000" } }}
		onBannerEnabledChange={vi.fn()}
		onBannerModeChange={vi.fn()}
		onBannerPresetChange={vi.fn()}
		onBannerCustomUrlChange={vi.fn()}
		{...over}
	/>
);

it("says so when the banner is on but there is nothing to show", () => {
	const { rerender } = render(banner({}));
	expect(screen.getByText("Nothing picked yet")).toBeTruthy();
	expect(screen.getByText("Pick a pattern below, then save.")).toBeTruthy();
	// It comes with the page, so it must not interrupt.
	expect(screen.queryByRole("alert")).toBeNull();
	rerender(banner({ bannerMode: "custom", bannerPreset: "midnight" }));
	expect(screen.getByText("Upload an image below, then save.")).toBeTruthy();

	for (const shown of [
		{ bannerPreset: "midnight" },
		{ bannerMode: "custom", bannerCustomUrl: "/api/images/x" },
		{ bannerEnabled: false },
	]) {
		rerender(banner(shown));
		expect(screen.queryByText("Nothing picked yet")).toBeNull();
	}
});

it("keeps its fields closer than two cards", () => {
	render(banner({}));
	const fields = screen
		.getByRole("switch", { name: "Show banner" })
		.closest("[data-slot=form-field]")?.parentElement;
	expect(fields?.querySelectorAll(":scope > [data-slot=form-field]")).toHaveLength(3);
	expect(fields?.classList).toContain("space-y-4");
});

describe("the Banner page", () => {
	beforeEach(() => resetServer());
	const shown = () => screen.getByRole("switch", { name: "Show banner" });
	const pattern = (checked: boolean) =>
		within(screen.getByRole("radiogroup", { name: "Pattern" })).getAllByRole("radio", { checked });

	it("shows only the switch while it is off, and picks a pattern when it is turned on", async () => {
		const { preview } = renderDesignPage(<DesignBannerPage />);
		await waitFor(() => expect(shown()).toBeTruthy());
		expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
			"Banner",
		]);
		expect(screen.queryByRole("radiogroup")).toBeNull();

		fireEvent.click(shown());
		expect(pattern(true)).toHaveLength(1);
		expect(preview.current?.overrides?.settings).toMatchObject({
			bannerEnabled: true,
			bannerPreset: "theme-gradient",
		});
		expect(server.calls).toEqual([]);
		pressSave();
		await waitFor(() =>
			expect(server.calls[0]?.sent).toEqual({
				banner_enabled: "true",
				banner_preset: "theme-gradient",
			}),
		);
	});

	it("keeps both choices when the type changes, and saves with no picture yet", async () => {
		resetServer({ banner_enabled: "true", banner_preset: "midnight" });
		renderDesignPage(<DesignBannerPage />);
		fireEvent.click(await screen.findByRole("radio", { name: "Your image" }));
		expect(screen.getByText("Upload an image below, then save.")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Upload Banner image" })).toBeTruthy();
		expect(
			screen.getByText(/^A wide image works best\. Your page shows a strip from the middle\. PNG/),
		).toBeTruthy();
		fireEvent.click(screen.getByRole("radio", { name: "Patterns" }));
		expect(pattern(true)).toHaveLength(1);

		fireEvent.click(screen.getByRole("radio", { name: "Your image" }));
		pressSave();
		await waitFor(() => expect(server.calls[0]?.sent).toEqual({ banner_mode: "custom" }));
	});

	it("draws the theme patterns in both modes", async () => {
		resetServer({ banner_enabled: "true", banner_preset: "midnight" });
		renderDesignPage(<DesignBannerPage />);
		await screen.findByRole("radiogroup", { name: "Pattern" });
		// In rem: with large text there are fewer columns, so a name never breaks inside a word.
		expect([...screen.getByRole("radiogroup", { name: "Pattern" }).classList]).toEqual(
			expect.arrayContaining([
				"@min-[22.5rem]/choices:grid-cols-3",
				"@min-[38.75rem]/choices:grid-cols-5",
			]),
		);
		const halves = (name: string) => {
			const media = screen.getByRole("radio", { name }).querySelector("[aria-hidden=true]");
			return [...(media?.firstElementChild?.children ?? [])].map(
				(half) => (half.firstElementChild as HTMLElement).style.backgroundImage,
			);
		};
		const gradient = halves("Theme Gradient");
		const mesh = halves("Theme Mesh");
		expect(gradient).toHaveLength(2);
		expect(mesh).toHaveLength(2);
		// In dark the default theme has one color for both, so only the light half tells them apart.
		expect(gradient[0]).toContain("gradient");
		expect(gradient[0]).not.toBe(mesh[0]);
		expect(halves("Midnight")).toHaveLength(1);
		expect(
			screen.getByText("Theme patterns show light mode on the left and dark mode on the right."),
		).toBeTruthy();
	});

	it("shows a failed save on the bar", async () => {
		renderDesignPage(<DesignBannerPage />);
		await waitFor(() => expect(shown()).toBeTruthy());
		fireEvent.click(shown());
		server.failNext.settings = new TypeError("Failed to fetch");
		pressSave();
		expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
	});
});
