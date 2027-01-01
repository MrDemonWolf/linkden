import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getConfig: vi.fn(), updateConfig: vi.fn() }));
const toast = vi.hoisted(() => ({
	success: vi.fn(
		(_text: string, _options: { action?: { onClick: () => void }; onDismiss?: () => void }) =>
			"toast-id",
	),
	error: vi.fn(),
	dismiss: vi.fn(),
}));

vi.mock("@/utils/trpc", () => ({
	trpc: {
		wallet: {
			getConfig: { queryOptions: () => ({ queryKey: ["getConfig"], queryFn: api.getConfig }) },
			generatePreview: { queryOptions: () => ({ queryKey: ["generatePreview"] }) },
			updateConfig: { mutationOptions: () => ({ mutationFn: api.updateConfig }) },
		},
	},
}));
vi.mock("sonner", () => ({ toast }));
// The real slots pull in the upload and crop stack. Each one on the page has a number of its own.
vi.mock("../pass-image-slots", async () => {
	const { useState } = await import("react");
	let count = 0;
	return {
		PassImageSlots: () => {
			const [id] = useState(() => ++count);
			return <i data-testid="slot">{id}</i>;
		},
	};
});

import { WalletBuilderSection } from "../wallet-builder-section";
import { useWalletDesign } from "../wallet-design";

/** The page's part: it holds the form and its one Save button. */
function Harness() {
	const root = useRef<HTMLFormElement>(null);
	const design = useWalletDesign({ root });
	return (
		<form ref={root}>
			{design.form && <WalletBuilderSection design={{ ...design, form: design.form }} />}
			<button type="button" onClick={() => void design.save()}>
				Save changes
			</button>
			<button type="button" onClick={() => design.reset()}>
				Discard
			</button>
			<p data-testid="edited">{String(design.isEdited)}</p>
			<p data-testid="elsewhere">{String(design.changedElsewhere)}</p>
		</form>
	);
}

function renderBuilder(config?: Record<string, string>) {
	if (config) api.getConfig.mockResolvedValue(config);
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	render(
		<QueryClientProvider client={client}>
			<Harness />
		</QueryClientProvider>,
	);
	/** The server's answer changed, and the page asks again. */
	const refresh = (next: Record<string, string>) => {
		api.getConfig.mockResolvedValue(next);
		return act(async () => {
			await client.invalidateQueries({ queryKey: ["getConfig"] });
			// The query tells the page a moment later.
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
	};
	return { refresh };
}

const save = () =>
	act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
	});
const fields = (...rows: [string, string, string][]) =>
	JSON.stringify(rows.map(([key, label, value]) => ({ key, label, value })));
const texts = () =>
	screen.getAllByLabelText("Text").map((input) => (input as HTMLInputElement).value);
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

describe("WalletBuilderSection", () => {
	beforeEach(() => {
		api.getConfig.mockReset();
		api.updateConfig.mockReset().mockResolvedValue({ success: true });
	});
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	it("doesn't crash on stored field/location JSON that isn't an array", async () => {
		renderBuilder({
			wallet_header_fields: "{}",
			wallet_back_fields: "null",
			wallet_locations: '{"latitude":1}',
		});
		expect(await screen.findByRole("group", { name: "Header fields" })).toBeTruthy();
		expect(screen.getAllByText(/No fields yet/).length).toBeGreaterThan(0);
	});

	it("never saves an empty design when the config fails to load", async () => {
		api.getConfig.mockRejectedValue(new Error("offline"));
		renderBuilder();
		await save();
		expect(api.updateConfig).not.toHaveBeenCalled();
	});

	it("opens the tab of a wrong field, focuses it and marks the other tabs", async () => {
		renderBuilder({
			wallet_locations: JSON.stringify([{ latitude: 10, longitude: 10, relevantText: "" }]),
		});
		const longitude = await screen.findByLabelText("Longitude");
		type(longitude, "200");
		type(screen.getByLabelText("Label color"), "teal");
		const tab = (name: string) => screen.getByRole("tab", { name });
		expect(tab("Details")).toHaveAttribute("aria-selected", "true");

		await save();
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(tab("When to show")).toHaveAttribute("aria-selected", "true");
		await waitFor(() => expect(document.activeElement).toBe(longitude));
		expect(longitude).toHaveAccessibleDescription(/ Enter a longitude from -180 to 180\.$/);
		expect(tab("Colors has errors")).toBeTruthy();

		type(longitude, "-122.4");
		type(screen.getByLabelText("Label color"), "abc");
		expect(tab("Colors")).toBeTruthy();
		await save();
		await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
		expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({
			labelColor: "#AABBCC",
			locations: [{ latitude: 10, longitude: -122.4, relevantText: "" }],
		});
	});

	it("says what a blank Organization does", async () => {
		renderBuilder({});
		expect(await screen.findByLabelText("Organization")).toHaveAccessibleDescription(
			/Leave it blank for no name on the pass\./,
		);
	});

	it("lets the visible QR label toggle the draft", async () => {
		renderBuilder({ wallet_show_qr_code: "true" });
		const qr = await screen.findByRole("switch", { name: "Show QR code on the pass" });
		expect(qr).toHaveAttribute("aria-checked", "true");
		fireEvent.click(screen.getByText("Show QR code on the pass"));
		expect(qr).toHaveAttribute("aria-checked", "false");
		await save();
		await waitFor(() => expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({ showQrCode: false }));
	});

	describe("templates", () => {
		const config = {
			wallet_template_preset: "contact-card",
			wallet_back_fields: fields(["about", "About", "Mine"], ["x", "Extra", "Also mine"]),
			wallet_label_color: "#112233",
			wallet_organization_name: "Studio",
		};
		const tile = (name: string) => screen.getByRole("radio", { name });

		it("undoes a choice exactly, however many templates were tried", async () => {
			renderBuilder(config);
			await screen.findByRole("radio", { name: "Business card" });
			fireEvent.click(tile("Member card"));
			fireEvent.click(tile("Access pass"));
			expect(texts()).not.toContain("Mine");
			expect(toast.success).toHaveBeenLastCalledWith(
				"Template fields replaced yours",
				expect.objectContaining({ duration: Number.POSITIVE_INFINITY }),
			);
			act(() => toast.success.mock.lastCall?.[1].action?.onClick());
			expect(tile("Business card")).toHaveAttribute("aria-checked", "true");
			expect(texts()).toEqual(["Mine", "Also mine"]);
			expect(screen.getByTestId("edited").textContent).toBe("false");
		});

		it("gives the template words the whole row in a narrow card", async () => {
			renderBuilder(config);
			expect(await screen.findByRole("radiogroup", { name: "Template" })).toHaveClass(
				"@max-[24rem]/choices:grid-cols-1",
			);
		});

		it("goes back to the fields at the last Dismiss, not to those before it", async () => {
			renderBuilder(config);
			await screen.findByRole("radio", { name: "Business card" });
			fireEvent.click(tile("Member card"));
			const member = texts();
			// Sonner calls this for its Close button.
			act(() => toast.success.mock.lastCall?.[1].onDismiss?.());
			fireEvent.click(tile("Access pass"));
			fireEvent.click(tile("Custom"));
			act(() => toast.success.mock.lastCall?.[1].action?.onClick());
			expect(tile("Member card")).toHaveAttribute("aria-checked", "true");
			expect(texts()).toEqual(member);
		});

		it("leaves colors and names alone, with the choice and with its Undo", async () => {
			renderBuilder(config);
			await screen.findByRole("radio", { name: "Business card" });
			fireEvent.click(tile("Member card"));
			type(screen.getByLabelText("Organization"), "New name");
			expect(screen.getByLabelText("Label color")).toHaveValue("#112233");
			expect(toast.dismiss).not.toHaveBeenCalled();
			act(() => toast.success.mock.lastCall?.[1].action?.onClick());
			expect(texts()).toEqual(["Mine", "Also mine"]);
			expect(screen.getByLabelText("Organization")).toHaveValue("New name");
		});

		it("ends the Undo with the next edit of a pass field", async () => {
			renderBuilder(config);
			await screen.findByRole("radio", { name: "Business card" });
			fireEvent.click(tile("Member card"));
			const [first] = screen.getAllByLabelText("Text");
			if (first) type(first, "Edited");
			expect(toast.dismiss).toHaveBeenCalledWith("toast-id");
		});

		it("does nothing when the selected template is chosen again", async () => {
			renderBuilder(config);
			fireEvent.click(await screen.findByRole("radio", { name: "Business card" }));
			expect(texts()).toEqual(["Mine", "Also mine"]);
			expect(toast.success).not.toHaveBeenCalled();
		});
	});

	describe("changes from elsewhere", () => {
		const config = {
			wallet_organization_name: "Studio",
			wallet_label_color: "#112233",
			wallet_back_fields: fields(["a", "A", "1"], ["b", "B", "2"]),
		};

		it("takes a field nobody edited here, and saves without a word", async () => {
			renderBuilder(config);
			const [, second] = await screen.findAllByLabelText("Text");
			if (second) type(second, "mine");
			api.getConfig.mockResolvedValue({
				...config,
				wallet_organization_name: "Theirs",
				wallet_back_fields: fields(["a", "A", "theirs"], ["b", "B", "2"]),
			});
			await save();
			await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
			expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({
				backFields: [
					{ key: "a", label: "A", value: "theirs" },
					{ key: "b", label: "B", value: "mine" },
				],
			});
			expect(screen.getByLabelText("Organization")).toHaveValue("Theirs");
		});

		it.each([
			["a pass field", "Text", { wallet_back_fields: fields(["a", "A", "theirs"]) }],
			["a text", "Organization", { wallet_organization_name: "Theirs" }],
			["a color", "Label color", { wallet_label_color: "#445566" }],
		])("stops once when %s edited here also changed", async (_what, label, theirs) => {
			renderBuilder(config);
			const [input] = await screen.findAllByLabelText(label);
			if (!input) throw new Error("no field");
			type(input, label === "Label color" ? "#ABCDEF" : "mine");
			api.getConfig.mockResolvedValue({ ...config, ...theirs });
			await save();
			await waitFor(() => expect(screen.getByTestId("elsewhere").textContent).toBe("true"));
			expect(api.updateConfig).not.toHaveBeenCalled();
			await save();
			await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
		});

		it("ends a conflict for good once both sides hold the same value", async () => {
			const { refresh } = renderBuilder(config);
			const input = await screen.findByLabelText("Organization");
			type(input, "mine");
			await refresh({ ...config, wallet_organization_name: "Theirs" });
			expect(screen.getByTestId("elsewhere").textContent).toBe("true");
			type(input, "Theirs");
			expect(screen.getByTestId("elsewhere").textContent).toBe("false");
			type(input, "mine again");
			expect(screen.getByTestId("elsewhere").textContent).toBe("false");
			await save();
			await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
		});

		it("doesn't call the server's own removal of markup someone else's change", async () => {
			const { refresh } = renderBuilder(config);
			const input = await screen.findByLabelText("Organization");
			type(input, "<b>Acme</b>");
			await save();
			await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
			expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({ organizationName: "Acme" });
			type(input, "Acme Ltd");
			await refresh({ ...config, wallet_organization_name: "Acme" });
			expect(screen.getByTestId("elsewhere").textContent).toBe("false");
		});

		const place = (latitude: number, relevantText = "") => ({
			latitude,
			longitude: 5,
			relevantText,
		});
		const places = (...list: object[]) => ({ ...config, wallet_locations: JSON.stringify(list) });

		it("joins edits to two different places", async () => {
			renderBuilder(places(place(1), place(2)));
			const [first] = await screen.findAllByLabelText(/^Lock Screen text/);
			if (first) type(first, "mine");
			api.getConfig.mockResolvedValue(places(place(1), place(2, "theirs")));
			await save();
			await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
			expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({
				locations: [place(1, "mine"), place(2, "theirs")],
			});
		});

		it.each([
			["the same place", [place(1, "theirs"), place(2)]],
			["the number of places", [place(1)]],
		])("stops once when %s also changed", async (_what, theirs) => {
			renderBuilder(places(place(1), place(2)));
			const [first] = await screen.findAllByLabelText(/^Lock Screen text/);
			if (first) type(first, "mine");
			api.getConfig.mockResolvedValue(places(...theirs));
			await save();
			await waitFor(() => expect(screen.getByTestId("elsewhere").textContent).toBe("true"));
			expect(api.updateConfig).not.toHaveBeenCalled();
		});
	});

	describe("When to show", () => {
		it("waits for Save with a blank coordinate, and starts a new place without the errors of a removed one", async () => {
			renderBuilder({});
			const add = await screen.findByRole("button", { name: "Add a place", hidden: true });
			fireEvent.click(add);
			fireEvent.blur(screen.getByLabelText("Latitude"));
			expect(screen.queryByText("Enter a latitude.")).toBeNull();
			type(screen.getByLabelText("Latitude"), "200");
			expect(screen.getByText("Enter a latitude from -90 to 90.")).toBeTruthy();
			type(screen.getByLabelText("Latitude"), "");
			await save();
			expect(screen.getByText("Enter a latitude.")).toBeTruthy();
			fireEvent.click(screen.getByRole("button", { name: "Remove place 1" }));
			expect(document.activeElement).toBe(add);
			fireEvent.click(add);
			expect(document.activeElement).toBe(screen.getByLabelText("Latitude"));
			expect(screen.queryByText("Enter a latitude.")).toBeNull();
		});

		it("stops at ten places", async () => {
			const ten = Array.from({ length: 10 }, (_, i) => ({ latitude: i, longitude: i }));
			renderBuilder({ wallet_locations: JSON.stringify(ten) });
			const add = await screen.findByRole("button", { name: "Add a place", hidden: true });
			expect(add).toHaveAccessibleDescription("10 of 10, full");
			fireEvent.click(add);
			expect(screen.getAllByLabelText("Latitude")).toHaveLength(10);
		});
	});

	describe("a date with a part missing", () => {
		/** The browser gives "" for it, and only `badInput` tells it from a cleared field. */
		const leave = (input: HTMLElement, isUnfinished: boolean, value = "") => {
			Object.defineProperty(input, "validity", {
				configurable: true,
				value: { badInput: isUnfinished },
			});
			if (value !== (input as HTMLInputElement).value) type(input, value);
			fireEvent.keyUp(input);
		};
		const stored = { wallet_relevant_date: new Date("2027-05-06T10:20").toISOString() };

		it("is an error at the field and never clears the saved date", async () => {
			renderBuilder(stored);
			const input = await screen.findByLabelText(/^Date and time/);
			expect(input).toHaveValue("2027-05-06T10:20");
			leave(input, true);
			await save();
			expect(input).toHaveAttribute("aria-invalid", "true");
			expect(input).toHaveAccessibleDescription(/Enter the whole date and time, or clear it\.$/);
			await waitFor(() => expect(document.activeElement).toBe(input));
			expect(api.updateConfig).not.toHaveBeenCalled();

			fireEvent.click(screen.getByRole("button", { name: "Clear the date" }));
			Object.defineProperty(input, "validity", { configurable: true, value: { badInput: false } });
			await save();
			expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({ relevantDate: "" });
		});

		it("counts as an edit when nothing was saved, until every part is gone again", async () => {
			renderBuilder({});
			const input = await screen.findByLabelText(/^Date and time/);
			leave(input, true);
			expect(screen.getByTestId("edited").textContent).toBe("true");
			leave(input, false);
			expect(screen.getByTestId("edited").textContent).toBe("false");
		});

		it("goes from the field with Discard, also when there was no date", async () => {
			renderBuilder({});
			const input = (await screen.findByLabelText(/^Date and time/)) as HTMLInputElement;
			leave(input, true);
			const set = vi.spyOn(input, "value", "set");
			fireEvent.click(screen.getByRole("button", { name: "Discard" }));
			expect(set).toHaveBeenCalledWith("");
			expect(screen.getByTestId("edited").textContent).toBe("false");
		});
	});

	it("says on the Background tab when text or labels are hard to read, and leads to that color", async () => {
		renderBuilder({
			wallet_background_color: "#F4EFE6",
			wallet_foreground_color: "#241F1A",
			wallet_label_color: "#B56A2E",
		});
		const tab = await screen.findByRole("tab", { name: "Background" });
		fireEvent.click(tab);
		expect(
			screen.getByRole("button", { name: "Reset Background color to the pass default" }),
		).toBeTruthy();
		expect(screen.getByText("Text is easy to read on this background.")).toBeTruthy();
		expect(screen.getByText(/^Labels are hard to read on this background \(3\.6:1/)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Go to Text color" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Go to Label color" }));
		expect(screen.getByRole("tab", { name: "Colors" })).toHaveAttribute("aria-selected", "true");
		await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Label color")));
	});

	it("starts the picture slots anew after Discard, so an upload on its way is dropped", async () => {
		renderBuilder({ wallet_organization_name: "Studio" });
		type(await screen.findByLabelText("Organization"), "mine");
		const ids = () => screen.getAllByTestId("slot").map((slot) => slot.textContent);
		const before = ids();
		fireEvent.click(screen.getByRole("button", { name: "Discard" }));
		expect(ids()).not.toEqual(before);
	});
});
