import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type } from "@/components/admin/appearance/design-test-kit";

const api = vi.hoisted(() => ({ getConfig: vi.fn(), updateConfig: vi.fn() }));

vi.mock("@/utils/trpc", () => ({
	trpc: {
		vcard: {
			getConfig: { queryOptions: () => ({ queryKey: ["vcard"], queryFn: api.getConfig }) },
			updateConfig: { mutationOptions: () => ({ mutationFn: api.updateConfig }) },
		},
	},
}));

import { useVCardForm, VCardSection } from "../vcard-section";

let form: ReturnType<typeof useVCardForm>;

function Card() {
	form = useVCardForm({});
	return <VCardSection form={form} />;
}

function renderSection() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	render(
		<QueryClientProvider client={client}>
			<Card />
		</QueryClientProvider>,
	);
	return client;
}

const save = async () => {
	let answer: boolean | undefined;
	await act(async () => {
		answer = await form.save();
	});
	return answer;
};
const toggle = () => screen.getByRole("switch", { name: "Allow contact cards" });
const describedBy = (element: HTMLElement) =>
	document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
/** The answers of another tab, drawn. An answer is drawn a moment after it is there. */
const refresh = (client: QueryClient, config: object) => {
	api.getConfig.mockResolvedValue(config);
	return act(async () => {
		await client.invalidateQueries();
		await new Promise((resolve) => setTimeout(resolve, 20));
	});
};

describe("VCardSection", () => {
	beforeEach(() => {
		api.getConfig.mockResolvedValue({ enabled: true, data: { fullName: "Wolf" } });
		api.updateConfig.mockResolvedValue({ success: true });
	});
	afterEach(() => {
		cleanup();
		vi.resetAllMocks();
	});

	it("shows a retry state, not an editable empty form, when the card fails to load", async () => {
		api.getConfig.mockRejectedValue(new Error("offline"));
		renderSection();
		expect(await screen.findByText("Couldn't load your contact card")).toBeTruthy();
		expect(screen.queryByRole("switch")).toBeNull();
		api.getConfig.mockResolvedValue({ enabled: false, data: {} });
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByRole("switch")).toBeTruthy();
	});

	it("lets the browser fill in the owner's own details", async () => {
		renderSection();
		expect((await screen.findByLabelText("Full name")).getAttribute("autocomplete")).toBe("name");
		expect(field("Work email").getAttribute("autocomplete")).toBe("work email");
		expect(field("Address").getAttribute("autocomplete")).toBe("off");
	});

	it("says that the switch also decides about contact card blocks", async () => {
		renderSection();
		await screen.findByLabelText("Full name");
		expect(describedBy(toggle())).toContain("contact card blocks don't show either");
	});

	it("says what the card needs", async () => {
		renderSection();
		expect(describedBy(await screen.findByLabelText("Photo link"))).toBe(
			"Paste the address of a picture that is already online. You can't upload one here.",
		);
		const needs = /^The button at the bottom needs at least one of these: a name, an organization/;
		expect(screen.getByText(needs)).toBeTruthy();
		fireEvent.click(toggle());
		expect(screen.queryByText(needs)).toBeNull();
	});

	it("turning the card off saves only the flag, even with an invalid hidden field", async () => {
		renderSection();
		type(await screen.findByLabelText("Personal email"), "me@");
		expect(await save()).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
		// The visible label toggles the switch, and the page's save bar is the only save control.
		fireEvent.click(screen.getByText("Allow contact cards"));
		expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({ enabled: false });
	});

	it("brings back what was typed when the card is switched off and on again", async () => {
		renderSection();
		type(await screen.findByLabelText("Nickname"), "Account");
		fireEvent.click(toggle());
		fireEvent.click(toggle());
		expect(field("Nickname").value).toBe("Account");
		expect(form.isDirty).toBe(true);
	});

	it("asks about an old value that comes back in a detail the failed save did not send", async () => {
		const data = { fullName: "Wolf", nickname: "Old" };
		const card = (nickname: string) => ({ enabled: true, data: { ...data, nickname } });
		api.getConfig.mockResolvedValue(card("Old"));
		const client = renderSection();
		type(await screen.findByLabelText("Job title"), "Mine");
		api.updateConfig.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		await refresh(client, card("New"));
		expect(field("Nickname").value).toBe("New");
		type(field("Nickname"), "Mine too");
		api.getConfig.mockResolvedValue(card("Old"));
		api.updateConfig.mockClear();
		expect(await save()).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(form.changedElsewhere).toBe(true);
	});

	it("lets a detail put back after a failed save follow the server once a load has answered", async () => {
		api.getConfig.mockResolvedValue({ enabled: true, data: { fullName: "Old" } });
		const client = renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		api.updateConfig.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		type(field("Full name"), "Old");
		// A load counts only when it answers later than the failure.
		await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
		// The same answer as before: the failed save did not arrive.
		await refresh(client, { enabled: true, data: { fullName: "Old" } });
		await refresh(client, { enabled: true, data: { fullName: "Theirs" } });
		expect(field("Full name").value).toBe("Theirs");
		expect(form.changedElsewhere).toBe(false);
		expect(form.isDirty).toBe(false);
	});

	it("asks again for a second detail that changed elsewhere after the first warning", async () => {
		renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		type(field("Nickname"), "Mine too");
		const serve = (data: object) => api.getConfig.mockResolvedValue({ enabled: true, data });
		serve({ fullName: "Theirs" });
		expect(await save()).toBe(false);
		serve({ fullName: "Theirs", nickname: "Theirs too" });
		expect(await save()).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(await save()).toBe(true);
	});

	it("sends nothing once the page was left during the read", async () => {
		renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		let answer: (value: unknown) => void = () => {};
		api.getConfig.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		const saving = form.save();
		await waitFor(() => expect(api.getConfig).toHaveBeenCalledTimes(2));
		cleanup();
		answer({ enabled: true, data: { fullName: "Wolf" } });
		expect(await saving).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
	});

	const held = () => document.getElementById("s-vc-held")?.textContent;
	/** The server keeps what the save sends: the switch, and the details it already had. */
	const saveSwitchesOff = () =>
		api.updateConfig.mockImplementationOnce(async () => {
			api.getConfig.mockResolvedValue({ enabled: false, data: { fullName: "Wolf" } });
		});

	it("keeps details typed before the card was switched off as unsaved, and says so", async () => {
		renderSection();
		type(await screen.findByLabelText("Nickname"), "Account");
		expect(held()).toBe("");
		fireEvent.click(toggle());
		saveSwitchesOff();
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({ enabled: false });
		expect(form.isDirty).toBe(false);
		expect(form.hasHeld).toBe(true);
		expect(held()).toBe(
			"What you typed isn't saved while the card is off. Turn it on to save it, or choose Discard, which drops every change you haven't saved.",
		);
		fireEvent.click(toggle());
		expect(field("Nickname").value).toBe("Account");
		expect(held()).toBe("");
		expect(form.hasHeld).toBe(false);
		expect(form.isDirty).toBe(true);
	});

	it("brings those details back when the card is switched on elsewhere", async () => {
		const client = renderSection();
		type(await screen.findByLabelText("Nickname"), "Mine");
		fireEvent.click(toggle());
		saveSwitchesOff();
		expect(await save()).toBe(true);
		await refresh(client, { enabled: true, data: { fullName: "Wolf", nickname: "Theirs" } });
		expect(field("Nickname").value).toBe("Mine");
		expect(form.isDirty).toBe(true);
		expect(form.changedElsewhere).toBe(true);
	});

	/** Nickname "Old" is saved, "Mine" is typed, and the card is switched off. */
	const putMineAway = async () => {
		const data = { fullName: "Wolf", nickname: "Old" };
		api.getConfig.mockResolvedValue({ enabled: true, data });
		const client = renderSection();
		type(await screen.findByLabelText("Nickname"), "Mine");
		fireEvent.click(toggle());
		return (nickname: string) => refresh(client, { enabled: true, data: { ...data, nickname } });
	};

	it("says so when such a detail changed elsewhere while the card was off here", async () => {
		const changeElsewhere = await putMineAway();
		await changeElsewhere("Theirs");
		// Out of sight, and a save would not touch it.
		expect(form.changedElsewhere).toBe(false);
		fireEvent.click(toggle());
		expect(field("Nickname").value).toBe("Mine");
		expect(form.changedElsewhere).toBe(true);
	});

	it("still says so after the switch was saved off in between", async () => {
		const changeElsewhere = await putMineAway();
		await changeElsewhere("Theirs");
		api.updateConfig.mockImplementationOnce(async () => {
			api.getConfig.mockResolvedValue({
				enabled: false,
				data: { fullName: "Wolf", nickname: "Theirs" },
			});
		});
		expect(await save()).toBe(true);
		fireEvent.click(toggle());
		expect(field("Nickname").value).toBe("Mine");
		expect(form.changedElsewhere).toBe(true);
	});

	it.each(["before", "after"])(
		"still says so when Undo brings the details back, changed %s Discard",
		async (when) => {
			const changeElsewhere = await putMineAway();
			if (when === "before") await changeElsewhere("Theirs");
			let undo = () => {};
			act(() => {
				undo = form.reset();
			});
			if (when === "after") await changeElsewhere("Theirs");
			act(() => undo());
			if (toggle().getAttribute("aria-checked") !== "true") fireEvent.click(toggle());
			expect(field("Nickname").value).toBe("Mine");
			expect(form.changedElsewhere).toBe(true);
		},
	);

	it("doesn't warn when the other place saved the same value", async () => {
		const changeElsewhere = await putMineAway();
		await changeElsewhere("Mine");
		fireEvent.click(toggle());
		type(field("Nickname"), "Newer");
		expect(form.changedElsewhere).toBe(false);
	});

	it("keeps an edit, and says so, when the card was switched off elsewhere", async () => {
		renderSection();
		type(await screen.findByLabelText("Nickname"), "Wolf");
		api.getConfig.mockResolvedValue({ enabled: false, data: { fullName: "Wolf" } });
		expect(await save()).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(form.changedElsewhere).toBe(true);
		expect(field("Nickname").value).toBe("Wolf");
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toMatchObject({
			enabled: true,
			data: { nickname: "Wolf" },
		});
	});

	it.each(["Photo link", "Link 1 address"])(
		"clears the error of the %s at the key that corrects it, also without https://",
		async (label) => {
			api.getConfig.mockResolvedValue({
				enabled: true,
				data: { fullName: "Wolf", urls: [{ label: "Site", url: "https://old.example" }] },
			});
			renderSection();
			const address = await screen.findByLabelText<HTMLInputElement>(label);
			type(address, "nope", { leave: false });
			expect(await save()).toBe(false);
			expect(address.getAttribute("aria-invalid")).toBe("true");
			type(address, "example.com/a", { leave: false });
			expect(address.getAttribute("aria-invalid")).toBeNull();
			expect(address.value).toBe("example.com/a");
		},
	);

	it("shows an error once the field is left", async () => {
		renderSection();
		const phone = await screen.findByLabelText("Personal phone");
		type(phone, "1".repeat(41), { leave: false });
		expect(phone.getAttribute("aria-invalid")).toBeNull();
		fireEvent.blur(phone);
		expect(await screen.findByText("Shorten this to 40 characters or fewer.")).toBeTruthy();
		expect(phone.getAttribute("aria-invalid")).toBe("true");
	});

	it("refuses a half-typed birthday: the browser reads it as empty, which would erase the saved one", async () => {
		api.getConfig.mockResolvedValue({
			enabled: true,
			data: { fullName: "Wolf", birthday: "1990-05-12" },
		});
		renderSection();
		const birthday = await screen.findByLabelText<HTMLInputElement>("Birthday");
		expect(birthday.value).toBe("1990-05-12");
		// jsdom has no `badInput`.
		Object.defineProperty(birthday, "validity", { configurable: true, value: { badInput: true } });
		fireEvent.change(birthday, { target: { value: "" } });
		expect(await save()).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(await screen.findByText("Enter the whole date, or clear it.")).toBeTruthy();
		expect(birthday.getAttribute("aria-invalid")).toBe("true");

		// Cleared in full, it is saved as none.
		Object.defineProperty(birthday, "validity", { configurable: true, value: { badInput: false } });
		fireEvent.keyUp(birthday);
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({
			enabled: true,
			data: { fullName: "Wolf", urls: undefined },
		});
	});

	it("asks for a year of four digits in the birthday, and leaves the saved one alone", async () => {
		api.getConfig.mockResolvedValue({
			enabled: true,
			data: { fullName: "Wolf", birthday: "0090-05-12" },
		});
		renderSection();
		const birthday = await screen.findByLabelText<HTMLInputElement>("Birthday");
		fireEvent.change(birthday, { target: { value: "0091-05-12" } });
		expect(await save()).toBe(false);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(await screen.findByText("Enter a year with four digits.")).toBeTruthy();
		expect(birthday.getAttribute("aria-invalid")).toBe("true");

		// The stored one is not held against the other fields.
		fireEvent.change(birthday, { target: { value: "0090-05-12" } });
		type(field("Nickname"), "Wolfie");
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toMatchObject({
			data: { nickname: "Wolfie", birthday: "0090-05-12" },
		});
	});

	it("puts the saved birthday back, not half of one, when its field is gone", async () => {
		api.getConfig.mockResolvedValue({
			enabled: true,
			data: { fullName: "Wolf", birthday: "1990-05-12" },
		});
		renderSection();
		const half = () => {
			const birthday = field("Birthday");
			// jsdom has no `badInput`.
			Object.defineProperty(birthday, "validity", {
				configurable: true,
				value: { badInput: true },
			});
			fireEvent.change(birthday, { target: { value: "" } });
			expect(form.card?.birthday).toBe("unfinished");
		};
		await screen.findByLabelText("Birthday");

		// Off and on: a new, blank field. Left as it was, it would save the card without a birthday.
		half();
		fireEvent.click(toggle());
		fireEvent.click(toggle());
		expect(field("Birthday").value).toBe("1990-05-12");
		fireEvent.blur(field("Birthday"));
		expect(form.card?.birthday).toBe("1990-05-12");
		expect(form.isDirty).toBe(false);

		// Discard, then Undo: the field shows the whole saved date, so that is what Undo brings back.
		half();
		type(field("Nickname"), "Account");
		let undo = () => {};
		act(() => {
			undo = form.reset();
		});
		act(() => undo());
		expect(field("Nickname").value).toBe("Account");
		expect(form.card?.birthday).toBe("1990-05-12");
		expect(field("Birthday").value).toBe("1990-05-12");
		expect(screen.queryByText("Enter the whole date, or clear it.")).toBeNull();
	});

	it("sends blanks as nothing and web addresses with https://", async () => {
		renderSection();
		type(await screen.findByLabelText("Photo link"), "example.com/me.jpg", { leave: false });
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toEqual({
			enabled: true,
			data: { fullName: "Wolf", photo: "https://example.com/me.jpg", urls: undefined },
		});
	});

	it("moves focus to a new link, and to a neighbour when one is removed", async () => {
		renderSection();
		await screen.findByLabelText("Full name");
		const add = () => screen.getByRole("button", { name: "Add a link" });
		fireEvent.click(add());
		expect(document.activeElement).toBe(field("Link 1 label"));
		// With very large text the address and the button each have their own row.
		expect(field("Link 1 address").closest("li")?.classList).toContain(
			"@max-[12rem]/admin-fields:grid-cols-1",
		);
		expect(screen.getByRole("button", { name: "Remove link 1" }).classList).toContain(
			"@max-[12rem]/admin-fields:mt-0",
		);
		fireEvent.click(add());
		expect(document.activeElement).toBe(field("Link 2 label"));
		type(field("Link 2 address"), "example.com");
		expect(field("Link 2 address").value).toBe("https://example.com");
		fireEvent.click(screen.getByRole("button", { name: "Remove link 1" }));
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove link 1" }));
		expect(field("Link 1 address").value).toBe("https://example.com");
		fireEvent.click(screen.getByRole("button", { name: "Remove link 1" }));
		expect(document.activeElement).toBe(add());
	});

	it("moves the error of a link up with it when one above it is removed", async () => {
		renderSection();
		await screen.findByLabelText("Full name");
		const add = () => fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
		add();
		add();
		type(field("Link 2 address"), "not a url");
		await save();
		expect(field("Link 2 address")).toHaveAttribute("aria-invalid", "true");
		fireEvent.click(screen.getByRole("button", { name: "Remove link 1" }));
		expect(field("Link 1 address")).toHaveAttribute("aria-invalid", "true");
		expect(form.blurError).toBe("Link 1 address: Enter a web address, like https://example.com");
		add();
		fireEvent.change(field("Link 2 address"), { target: { value: "exa mple" } });
		expect(field("Link 2 address")).not.toHaveAttribute("aria-invalid", "true");
	});

	it("keeps Remove level with the address box: the label's 20px line and the field's own gap", async () => {
		renderSection();
		await screen.findByLabelText("Full name");
		fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
		const box = field("Link 1 address").closest("[data-slot=form-field]");
		const gap = Number(/(?:^| )gap-([\d.]+)/.exec(box?.className ?? "")?.[1]);
		expect(screen.getByRole("button", { name: "Remove link 1" }).classList).toContain(
			`mt-${5 + gap}`,
		);
	});

	it("says so once before it replaces a field that changed elsewhere, and keeps the others", async () => {
		renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		api.getConfig.mockResolvedValue({
			enabled: true,
			data: { fullName: "Theirs", nickname: "New" },
		});
		expect(await save()).toBe(false);
		expect(form.changedElsewhere).toBe(true);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(field("Nickname").value).toBe("New");
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toMatchObject({
			data: { fullName: "Mine", nickname: "New" },
		});
	});

	it("keeps what is typed while a save runs, as unsaved", async () => {
		renderSection();
		type(await screen.findByLabelText("Full name"), "First");
		let answer: (value: unknown) => void = () => {};
		api.updateConfig.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		let saving: Promise<boolean> = Promise.resolve(false);
		act(() => {
			saving = form.save();
		});
		await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
		type(field("Full name"), "Second");
		type(field("Nickname"), "New");
		api.getConfig.mockResolvedValue({ enabled: true, data: { fullName: "First" } });
		await act(async () => {
			answer({ success: true });
			await saving;
		});
		expect(field("Full name").value).toBe("Second");
		expect(form.isDirty).toBe(true);
		expect(form.changedElsewhere).toBe(false);
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[1]?.[0]).toMatchObject({
			data: { fullName: "Second", nickname: "New" },
		});
	});

	it("keeps what was typed when a save fails, and sends it again", async () => {
		renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		api.updateConfig.mockRejectedValueOnce(new Error("offline"));
		expect(await save()).toBe(false);
		expect(form.saveError?.text).toMatch(/^Couldn't save\./);
		expect(field("Full name").value).toBe("Mine");
		expect(await save()).toBe(true);
		await waitFor(() => expect(form.saveError).toBeNull());
	});

	const discard = () => {
		let undo = () => {};
		act(() => {
			undo = form.reset();
		});
		return () => act(() => undo());
	};

	it("keeps an edit that Undo brings back after the card was switched off elsewhere", async () => {
		const client = renderSection();
		type(await screen.findByLabelText("Nickname"), "Mine");
		const undo = discard();
		await refresh(client, { enabled: false, data: { fullName: "Wolf" } });
		expect(toggle().getAttribute("aria-checked")).toBe("false");
		undo();
		expect(field("Nickname").value).toBe("Mine");
		expect(form.changedElsewhere).toBe(true);
		expect(await save()).toBe(true);
		expect(api.updateConfig.mock.calls[0]?.[0]).toMatchObject({
			enabled: true,
			data: { nickname: "Mine" },
		});
	});

	it("shows put-away details that Undo brings back after the card was switched on elsewhere", async () => {
		const client = renderSection();
		type(await screen.findByLabelText("Nickname"), "Mine");
		fireEvent.click(toggle());
		saveSwitchesOff();
		expect(await save()).toBe(true);
		const undo = discard();
		await refresh(client, { enabled: true, data: { fullName: "Wolf" } });
		undo();
		expect(field("Nickname").value).toBe("Mine");
		expect(form.isDirty).toBe(true);
	});

	it("undo after a failed save still compares what that save sent", async () => {
		api.getConfig.mockResolvedValue({ enabled: true, data: { fullName: "Old" } });
		const client = renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		api.updateConfig.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		type(field("Full name"), "Old");
		type(field("Nickname"), "N");
		discard()();
		expect(form.hasWork()).toBe(true);
		// The failed save did arrive; the old name is what the person wants.
		await refresh(client, { enabled: true, data: { fullName: "Mine" } });
		expect(field("Full name").value).toBe("Old");
	});

	it("asks about an old value that comes back after a save whose refresh was equal", async () => {
		api.getConfig.mockResolvedValue({ enabled: true, data: { fullName: "Old" } });
		const client = renderSection();
		type(await screen.findByLabelText("Full name"), "Mine");
		let answer: (value: unknown) => void = () => {};
		api.updateConfig.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		let saving: Promise<boolean> = Promise.resolve(false);
		act(() => {
			saving = form.save();
		});
		await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
		// Stored and drawn before the save itself is answered, so the refresh after it is equal.
		await refresh(client, { enabled: true, data: { fullName: "Mine" } });
		await act(async () => {
			answer({ success: true });
			expect(await saving).toBe(true);
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		type(field("Full name"), "Newer");
		await refresh(client, { enabled: true, data: { fullName: "Old" } });
		expect(form.changedElsewhere).toBe(true);
		expect(field("Full name").value).toBe("Newer");
		expect(api.updateConfig).toHaveBeenCalledTimes(1);
	});

	const LINKS = [
		{ label: "Site", url: "https://site.example" },
		{ label: "Shop", url: "https://shop.example" },
	];
	const withLinks = (urls: object[], enabled = true) => ({
		enabled,
		data: { fullName: "Wolf", urls },
	});
	const sentLinks = () => api.updateConfig.mock.calls.at(-1)?.[0].data.urls;

	it.each([
		["another row", 1, { label: "Shop", url: "https://new.example" }],
		["the same row", 0, { label: "Site", url: "https://new.example" }],
	])(
		"keeps an address changed elsewhere in %s than the label edited here",
		async (_, row, theirs) => {
			for (const how of ["save", "refresh", "undo", "off"]) {
				api.getConfig.mockResolvedValue(withLinks(LINKS));
				const client = renderSection();
				type(await screen.findByLabelText("Link 1 label"), "Mine");
				const newest = LINKS.map((link, i) => (i === row ? theirs : link));
				if (how === "off") fireEvent.click(toggle());
				const undo = how === "undo" ? discard() : undefined;
				if (how === "save") api.getConfig.mockResolvedValue(withLinks(newest));
				else await refresh(client, withLinks(newest));
				undo?.();
				if (how === "off") fireEvent.click(toggle());
				expect(form.changedElsewhere, how).toBe(false);
				expect(await save(), how).toBe(true);
				expect(sentLinks(), how).toEqual(
					newest.map((link, i) => (i === 0 ? { ...link, label: "Mine" } : link)),
				);
				cleanup();
			}
		},
	);

	it("asks when the same label changed in both places, and still keeps the other address", async () => {
		api.getConfig.mockResolvedValue(withLinks(LINKS));
		renderSection();
		type(await screen.findByLabelText("Link 1 label"), "Mine");
		api.getConfig.mockResolvedValue(
			withLinks([
				{ label: "Theirs", url: "https://site.example" },
				{ label: "Shop", url: "https://new.example" },
			]),
		);
		expect(await save()).toBe(false);
		expect(form.changedElsewhere).toBe(true);
		expect(field("Link 2 address").value).toBe("https://new.example");
		expect(await save()).toBe(true);
		expect(sentLinks()).toEqual([
			{ label: "Mine", url: "https://site.example" },
			{ label: "Shop", url: "https://new.example" },
		]);
	});

	it("asks about the whole list when a link was removed elsewhere", async () => {
		api.getConfig.mockResolvedValue(withLinks(LINKS));
		renderSection();
		type(await screen.findByLabelText("Link 1 label"), "Mine");
		api.getConfig.mockResolvedValue(withLinks([LINKS[1] as object]));
		expect(await save()).toBe(false);
		expect(form.changedElsewhere).toBe(true);
		expect(await save()).toBe(true);
		expect(sentLinks()).toEqual([{ ...LINKS[0], label: "Mine" }, LINKS[1]]);
	});

	const BLOG = { label: "Blog", url: "https://blog.example" };
	const NEWS = { label: "News", url: "https://news.example" };
	/** One saved link, and a second one added here with its label half typed. */
	const startLink = async () => {
		api.getConfig.mockResolvedValue(withLinks([LINKS[0] as object]));
		const client = renderSection();
		fireEvent.click(await screen.findByRole("button", { name: "Add a link" }));
		type(field("Link 2 label"), "My sh");
		return client;
	};
	/** Types on in the box that has focus, the way a person does. */
	const typeOn = (more: string) => {
		const box = document.activeElement as HTMLInputElement;
		type(box, box.value + more);
	};

	it("keeps a link that is being typed in its place when others are added elsewhere", async () => {
		const client = await startLink();
		await refresh(client, withLinks([LINKS[0] as object, BLOG]));
		expect(document.activeElement).toBe(field("Link 2 label"));
		expect(field("Link 2 label").value).toBe("My sh");
		typeOn("o");
		// The link from elsewhere is a saved one now, behind the new one here. It still merges.
		const moved = { ...BLOG, url: "https://moved.example" };
		await refresh(client, withLinks([LINKS[0] as object, moved, NEWS]));
		expect(document.activeElement).toBe(field("Link 2 label"));
		typeOn("p");
		type(field("Link 2 address"), "https://mine.example");
		expect(form.changedElsewhere).toBe(false);
		expect(await save()).toBe(true);
		expect(sentLinks()).toEqual([
			LINKS[0],
			{ label: "My shop", url: "https://mine.example" },
			moved,
			NEWS,
		]);
	});

	it("keeps a link that is being typed in its place when a save reads one added elsewhere", async () => {
		await startLink();
		type(field("Link 2 address"), "https://mine.example");
		let answer: (value: unknown) => void = () => {};
		api.getConfig.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		let saving: Promise<boolean> = Promise.resolve(false);
		act(() => {
			saving = form.save();
		});
		await waitFor(() => expect(api.getConfig).toHaveBeenCalledTimes(2));
		const mine = { label: "My sh", url: "https://mine.example" };
		api.getConfig.mockResolvedValue(withLinks([LINKS[0] as object, mine, BLOG]));
		field("Link 2 label").focus();
		await act(async () => {
			answer(withLinks([LINKS[0] as object, BLOG]));
			expect(await saving).toBe(true);
		});
		expect(sentLinks()).toEqual([LINKS[0], mine, BLOG]);
		expect(document.activeElement).toBe(field("Link 2 label"));
		typeOn("op");
		expect(await save()).toBe(true);
		expect(sentLinks()).toEqual([LINKS[0], { ...mine, label: "My shop" }, BLOG]);
	});

	it("still asks when a link from elsewhere, now behind one added here, changed in both places", async () => {
		const client = await startLink();
		type(field("Link 2 address"), "https://mine.example");
		await refresh(client, withLinks([LINKS[0] as object, BLOG]));
		type(field("Link 3 label"), "My blog");
		expect(form.changedElsewhere).toBe(false);
		await refresh(client, withLinks([LINKS[0] as object, { ...BLOG, label: "Their blog" }, NEWS]));
		expect(form.changedElsewhere).toBe(true);
		expect(field("Link 2 label").value).toBe("My sh");
		expect(field("Link 3 label").value).toBe("My blog");
		expect(field("Link 4 label").value).toBe("News");
	});

	it("keeps a link added elsewhere when a label here is now that of another link", async () => {
		const saved = [
			{ label: "Work", url: "https://work.example" },
			{ label: "Shop", url: "https://shop.example" },
		];
		api.getConfig.mockResolvedValue(withLinks(saved));
		renderSection();
		await screen.findByRole("button", { name: "Add a link" });
		type(field("Link 1 label"), "Shop");
		api.getConfig.mockResolvedValue(withLinks([...saved, BLOG]));
		expect(await save()).toBe(true);
		expect(sentLinks()).toEqual([{ ...saved[0], label: "Shop" }, saved[1], BLOG]);
	});

	it("asks when the links added in both places are more than a card holds", async () => {
		const many = (count: number, name: string) =>
			Array.from({ length: count }, (_, i) => ({
				label: `${name} ${i}`,
				url: `https://${name}${i}.example`,
			}));
		const saved = many(19, "old");
		api.getConfig.mockResolvedValue(withLinks(saved));
		renderSection();
		fireEvent.click(await screen.findByRole("button", { name: "Add a link" }));
		type(field("Link 20 label"), "News");
		type(field("Link 20 address"), NEWS.url);
		api.getConfig.mockResolvedValue(withLinks([...saved, BLOG]));
		expect(await save()).toBe(false);
		expect(form.changedElsewhere).toBe(true);
		expect(api.updateConfig).not.toHaveBeenCalled();
		expect(await save()).toBe(true);
		expect(sentLinks()).toEqual([...saved, NEWS]);
	});

	it("keeps a link added elsewhere and an address typed while the save reads", async () => {
		api.getConfig.mockResolvedValue(withLinks(LINKS));
		renderSection();
		type(await screen.findByLabelText("Link 1 label"), "Mine");
		const added = { label: "Blog", url: "https://blog.example" };
		let answer: (value: unknown) => void = () => {};
		api.getConfig.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		let saving: Promise<boolean> = Promise.resolve(false);
		act(() => {
			saving = form.save();
		});
		await waitFor(() => expect(api.getConfig).toHaveBeenCalledTimes(2));
		type(field("Link 2 address"), "https://typed.example");
		api.getConfig.mockResolvedValue(
			withLinks([{ ...LINKS[0], label: "Mine" }, LINKS[1] as object, added]),
		);
		await act(async () => {
			answer(withLinks([...LINKS, added]));
			expect(await saving).toBe(true);
		});
		expect(sentLinks()).toEqual([{ ...LINKS[0], label: "Mine" }, LINKS[1], added]);
		expect(field("Link 2 address").value).toBe("https://typed.example");
		expect(field("Link 3 label").value).toBe("Blog");
		expect(form.isDirty).toBe(true);
	});
});
