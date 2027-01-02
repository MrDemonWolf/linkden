import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	pressSave,
	renderDesignPage,
	resetServer,
	server,
	type,
} from "@/components/admin/appearance/design-test-kit";

vi.mock("@/utils/trpc", async () =>
	(await import("@/components/admin/appearance/design-test-kit")).trpcMock(),
);
vi.mock("sonner", () => ({
	toast: { success: vi.fn(() => "id"), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/components/admin/image-upload-field", () => ({
	ImageUploadField: ({
		label,
		onUploadComplete,
	}: {
		label: string;
		onUploadComplete: (url: string) => void;
	}) => (
		<button type="button" onClick={() => onUploadComplete("/api/images/new.webp")}>
			Upload {label}
		</button>
	),
}));

import { notify } from "@/lib/notify";
import DesignBrandingPage from "../page";

beforeEach(() => {
	resetServer({});
	vi.clearAllMocks();
});
afterEach(() => {
	cleanup();
	// The countdown of a toast outlives its page, and would close it in whichever test runs by then.
	notify.dismiss("id");
});

const LONG = "a".repeat(20_001);
const field = <T extends HTMLElement = HTMLInputElement>(label: string) =>
	screen.getByLabelText<T>(label);
const choose = (document: string, option: string) =>
	fireEvent.click(
		within(screen.getByRole("radiogroup", { name: document })).getByRole("radio", { name: option }),
	);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.queryByRole("alertdialog");
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const sent = (name: "settings" | "vcard") =>
	server.calls.filter((call) => call.name === name).map((call) => call.sent);
const lastToast = () => vi.mocked(toast.success).mock.calls.at(-1)?.[0];
const undo = () => {
	const options = vi.mocked(toast.success).mock.calls.at(-1)?.[1] as unknown as {
		action: { onClick: () => void };
	};
	act(() => options.action.onClick());
};

async function open() {
	const view = renderDesignPage(<DesignBrandingPage />);
	await screen.findByLabelText("Site name");
	await screen.findByRole("switch", { name: "Allow contact cards" });
	// The publishing mode decides some of the sentences.
	await settle();
	return view;
}

describe("the page", () => {
	it("has five cards in order, each with an id", async () => {
		const { container } = await open();
		expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
			"Site name and logo",
			"Footer",
			"Privacy policy and terms",
			"Privacy banner",
			"Contact card",
		]);
		for (const id of [
			"site-name-and-logo",
			"footer",
			"privacy-policy-and-terms",
			"privacy-banner",
			"contact-card",
		]) {
			expect(container.querySelector(`#${id} h2`)).toBeTruthy();
		}
		expect(screen.getByText("Upload Browser tab icon")).toBeTruthy();
		expect(container.textContent).not.toContain("avicon");
		expect(screen.getByText("Your own name and logo in place of LinkDen's.")).toBeTruthy();
	});

	it("goes to the card its address names once the cards are drawn", async () => {
		const into = vi.fn(function (this: Element) {
			return this.id;
		});
		vi.stubGlobal("location", { ...window.location, hash: "#privacy-policy-and-terms" });
		Element.prototype.scrollIntoView = into;
		try {
			await open();
			expect(into.mock.results.map(({ value }) => value)).toEqual(["privacy-policy-and-terms"]);
		} finally {
			vi.unstubAllGlobals();
			Reflect.deleteProperty(Element.prototype, "scrollIntoView");
		}
	});

	it("shows unsaved edits in the preview, the contact card button too", async () => {
		server.vcard = { enabled: false, data: { fullName: "Account" } };
		const { preview } = await open();
		type(field("Footer text"), "Hello");
		fireEvent.click(screen.getByRole("switch", { name: "Allow contact cards" }));
		await waitFor(() =>
			expect(preview.current?.overrides?.settings).toMatchObject({
				brandingText: "Hello",
				vcardEnabled: true,
				vcardDownloadAvailable: true,
			}),
		);
	});

	it.each(["", "  "])(
		"shows the account's name in the footer when the page name is '%s'",
		async (name) => {
			server.settings = { profile_name: name, branding_text: "By {{name}}" };
			await open();
			expect(await screen.findByText("By Account")).toBeTruthy();
		},
	);

	it("shows an error and a retry when the settings don't load", async () => {
		server.failNext.load = new Error("offline");
		renderDesignPage(<DesignBrandingPage />);
		expect(await screen.findByText("Couldn't load your branding")).toBeTruthy();
		click("Try again");
		expect(await screen.findByLabelText("Site name")).toBeTruthy();
	});

	it("keeps a wrong hidden link out of the save and brings it back with the switch", async () => {
		server.settings = { branding_link: "https://example.com" };
		await open();
		const footer = () => fireEvent.click(screen.getByRole("switch", { name: "Show footer" }));
		const banner = () =>
			fireEvent.click(screen.getByRole("switch", { name: "Show privacy banner" }));
		const line = (id: string) => document.getElementById(id)?.textContent;
		type(field("Footer link"), "not a link");
		footer();
		type(field("Privacy policy link"), "not a link");
		banner();
		expect(line("branding-footer-held")).toBe(
			"The footer link isn't saved, because it can't be used as a link. Turn the footer on to fix this.",
		);
		expect(line("consent-held")).toBe(
			"The privacy policy link isn't saved, because it can't be used as a link. Turn the privacy banner on to fix this.",
		);
		pressSave();
		await waitFor(() =>
			expect(sent("settings")).toEqual([
				{ branding_enabled: "false", consent_banner_enabled: "false" },
			]),
		);
		await settle();
		// A value nobody can see doesn't hold the bar open.
		expect(screen.queryByText("Unsaved changes")).toBeNull();

		footer();
		banner();
		expect(field("Footer link").value).toBe("not a link");
		expect(field("Privacy policy link").value).toBe("not a link");
		expect([line("branding-footer-held"), line("consent-held")]).toEqual(["", ""]);

		footer();
		click("Discard");
		footer();
		expect(field("Footer link").value).toBe("https://example.com");
	});
});

describe("the contact card and the rest in one save", () => {
	beforeEach(() => {
		server.vcard = { enabled: true, data: { fullName: "Account" } };
	});

	it("the contact card and the terms in one save end with the sentence for visitors", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		choose("Terms of service", "Your own text");
		type(field("Terms text"), "Be kind.");
		pressSave();
		await waitFor(() =>
			expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]),
		);
		await waitFor(() => expect(lastToast()).toBe("Changes saved. Your page is updated."));
		await waitFor(() => expect(screen.queryByText("Unsaved changes")).toBeNull());
	});

	it("counts the errors of both, sends nothing and focuses the first on the page", async () => {
		await open();
		type(field("Footer link"), "not a link");
		type(field("Work email"), "me@");
		pressSave();
		expect(await screen.findAllByText("2 fields need fixing")).toBeTruthy();
		await waitFor(() => expect(document.activeElement).toBe(field("Footer link")));
		type(field("Footer link"), "example.com");
		pressSaveCount();
		await waitFor(() => expect(document.activeElement).toBe(field("Work email")));
		expect(server.calls).toEqual([]);
	});

	it("doesn't send the rest when the contact card fails", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		type(field("Site name"), "Den");
		server.failNext.vcard = new Error("offline");
		pressSave();
		expect(
			(await screen.findAllByText(/^Couldn't save\. Check your connection\./))[0],
		).toBeTruthy();
		expect(server.calls).toEqual([]);
		pressSave();
		await waitFor(() =>
			expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]),
		);
	});

	it("sends what was on screen at the press, and keeps what is typed meanwhile unsaved", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		type(field("Site name"), "Den");
		let release = () => {};
		server.hold = new Promise<void>((resolve) => {
			release = resolve;
		});
		pressSave();
		await settle();
		type(field("Site name"), "Den 2");
		choose("Privacy policy", "Your own text");
		type(field("Privacy policy text"), "By [Add your name]");
		type(field("Job title"), "Late job");
		release();
		await settle();
		expect(server.calls).toEqual([
			{
				name: "vcard",
				sent: { enabled: true, data: { fullName: "Account", nickname: "Wolf", urls: undefined } },
			},
			{ name: "settings", sent: { branding_site_name: "Den" } },
		]);
		expect([field("Site name").value, field("Job title").value]).toEqual(["Den 2", "Late job"]);
		expect(screen.getAllByText("Unsaved changes")[0]).toBeTruthy();
		// Nobody was asked about the brackets yet.
		pressSave();
		expect(await screen.findByRole("alertdialog")).toBeTruthy();
	});

	it.each([
		[
			"a setting",
			() => {
				server.settings = { branding_text: "Theirs" };
			},
		],
		[
			"the contact card",
			() => {
				server.vcard = { enabled: true, data: { fullName: "Account", nickname: "Theirs" } };
			},
		],
	])("sends neither part when %s also changed elsewhere", async (_name, changeElsewhere) => {
		await open();
		type(field("Nickname"), "Wolf");
		type(field("Footer text"), "Mine");
		changeElsewhere();
		pressSave();
		await settle();
		expect(server.calls).toEqual([]);
		expect(
			screen.getAllByText(
				"Also changed in another tab or on another device. Saving keeps what you see here.",
			)[0],
		).toBeTruthy();
		pressSave();
		await settle();
		expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]);
	});

	it("says that the card is saved when a setting changed elsewhere after it", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		type(field("Site name"), "Den");
		let release = () => {};
		server.hold = new Promise<void>((resolve) => {
			release = resolve;
		});
		pressSave();
		await settle();
		server.settings = { branding_site_name: "Theirs" };
		release();
		await settle();
		expect(server.calls.map((call) => call.name)).toEqual(["vcard"]);
		expect(vi.mocked(toast.success).mock.calls.map(([text]) => text)).toEqual([
			"Contact card saved",
		]);
		expect(screen.getAllByText(/^Also changed in another tab/)[0]).toBeTruthy();
		pressSave();
		await waitFor(() => expect(sent("settings")).toEqual([{ branding_site_name: "Den" }]));
		expect(sent("vcard")).toHaveLength(1);
		await waitFor(() => expect(lastToast()).toBe("Changes saved. Your page is updated."));
	});

	it("stops for a card that changed elsewhere while the settings were read", async () => {
		const { client } = await open();
		type(field("Nickname"), "Wolf");
		type(field("Site name"), "Den");
		let release = () => {};
		server.holdLoad = new Promise<void>((resolve) => {
			release = resolve;
		});
		pressSave();
		await settle();
		// A refresh brings the newer value while the bar says Saving, and the field is put back.
		server.vcard = { enabled: true, data: { fullName: "Account", nickname: "Theirs" } };
		await act(() => client.invalidateQueries({ queryKey: ["vcard"] }));
		await settle();
		type(field("Nickname"), "");
		release();
		await settle();
		expect(server.calls).toEqual([]);
		expect(screen.getAllByText(/^Also changed in another tab/)[0]).toBeTruthy();
		type(field("Nickname"), "Wolf");
		pressSave();
		await waitFor(() =>
			expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]),
		);
	});

	it("Try again does not replace a card detail that changed elsewhere under the failure", async () => {
		const { client } = await open();
		type(field("Site name"), "Den");
		server.failNext.settings = new Error("offline");
		pressSave();
		await screen.findByRole("button", { name: "Try again" });
		type(field("Nickname"), "Wolf");
		server.vcard = { enabled: true, data: { fullName: "Account", nickname: "Theirs" } };
		await act(() => client.invalidateQueries({ queryKey: ["vcard"] }));
		await settle();
		pressSave();
		await settle();
		expect(server.calls).toEqual([]);
		expect(screen.getAllByText(/^Also changed in another tab/)[0]).toBeTruthy();
		pressSave();
		await waitFor(() =>
			expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]),
		);
	});

	it("Try again does not replace a setting that changed elsewhere under the card's failure", async () => {
		const { client } = await open();
		type(field("Nickname"), "Wolf");
		server.failNext.vcard = new Error("offline");
		pressSave();
		await screen.findByRole("button", { name: "Try again" });
		type(field("Footer text"), "Mine");
		server.settings = { branding_text: "Theirs" };
		await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
		await settle();
		pressSave();
		await settle();
		expect(server.calls).toEqual([]);
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		expect(screen.getAllByText(/^Also changed in another tab/)[0]).toBeTruthy();
		pressSave();
		await waitFor(() =>
			expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]),
		);
		expect(sent("settings")).toEqual([{ branding_text: "Mine" }]);
	});

	it("Try again says that it is saved when a load has shown that the failed card arrived", async () => {
		const { client } = await open();
		type(field("Nickname"), "Wolf");
		let lose = (_: Error) => {};
		server.hold = new Promise((_, reject) => {
			lose = reject;
		});
		pressSave();
		await waitFor(() => expect(server.hold).toBeNull());
		// The request arrives, and its answer is lost.
		server.vcard = { enabled: true, data: { fullName: "Account", nickname: "Wolf" } };
		lose(new Error("offline"));
		await screen.findByRole("button", { name: "Try again" });
		await settle();
		await act(() => client.refetchQueries());
		await settle();
		expect(toast.success).not.toHaveBeenCalled();
		pressSave();
		await waitFor(() => expect(lastToast()).toBe("Changes saved. Your page is updated."));
		expect(server.calls).toEqual([]);
	});

	it("sends the card again after a lost answer, also when the next press stopped at the question", async () => {
		server.vcard = { enabled: true, data: { fullName: "Account", nickname: "Old" } };
		await open();
		choose("Privacy policy", "Your own text");
		type(field("Privacy policy text"), "By [Add your name]");
		type(field("Nickname"), "Wolf");
		let lose = (_: Error) => {};
		server.hold = new Promise((_, reject) => {
			lose = reject;
		});
		pressSave();
		fireEvent.click(await screen.findByRole("button", { name: "Save with brackets" }));
		await waitFor(() => expect(server.hold).toBeNull());
		// The request arrives, and its answer is lost.
		server.vcard = { enabled: true, data: { fullName: "Account", nickname: "Wolf" } };
		lose(new Error("offline"));
		await screen.findByRole("button", { name: "Try again" });
		type(field("Nickname"), "Old");
		// Another text, so the question comes again.
		type(field("Privacy policy text"), "By [Add your town]");
		pressSave();
		fireEvent.click(await screen.findByRole("button", { name: "Save with brackets" }));
		await waitFor(() =>
			expect(server.calls.map((call) => call.name)).toEqual(["vcard", "settings"]),
		);
		expect(sent("vcard")[0]).toMatchObject({ data: { nickname: "Old" } });
	});

	it("never sends brackets typed while the card is on its way without asking", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		let release = () => {};
		server.hold = new Promise<void>((resolve) => {
			release = resolve;
		});
		pressSave();
		await settle();
		choose("Privacy policy", "Your own text");
		type(field("Privacy policy text"), "By [Add your name]");
		release();
		await settle();
		expect(server.calls.map((call) => call.name)).toEqual(["vcard"]);
		if (!dialog()) pressSave();
		expect(await screen.findByRole("alertdialog")).toBeTruthy();
		expect(sent("settings")).toEqual([]);
	});

	it("says so when only the contact card got through", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		type(field("Site name"), "Den");
		// Every try that fails says it, not only the first.
		for (let attempt = 0; attempt < 2; attempt++) {
			server.failNext.settings = new Error("offline");
			pressSave();
			await settle();
			expect(
				screen.getAllByText(
					"Contact card saved. Couldn't save branding. Check your connection.",
				)[0],
			).toBeTruthy();
		}
		expect(toast.success).not.toHaveBeenCalled();
		pressSave();
		await waitFor(() => expect(sent("settings")).toEqual([{ branding_site_name: "Den" }]));
		expect(sent("vcard")).toHaveLength(1);
		await settle();

		// It ends with a save that got everything through.
		type(field("Site name"), "Den 3");
		server.failNext.settings = new Error("offline");
		pressSave();
		expect((await screen.findAllByText(/^Couldn't save\. Check/))[0]).toBeTruthy();
	});

	it("contact details typed before the card was switched off stay unsaved", async () => {
		server.vcard = { enabled: false, data: {} };
		await open();
		const card = () => fireEvent.click(screen.getByRole("switch", { name: "Allow contact cards" }));
		card();
		type(field("Nickname"), "Wolf");
		card();
		expect(screen.getAllByText("Unsaved changes")[0]).toBeTruthy();
		pressSave();
		await settle();
		expect(server.calls).toEqual([]);
		expect(document.activeElement?.id).toBe("s-vc-held");

		click("Discard");
		card();
		expect(field("Nickname").value).toBe("");
		card();
		expect(screen.queryByText("Unsaved changes")).toBeNull();
	});

	it("Undo after that Discard brings the details back", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		fireEvent.click(screen.getByRole("switch", { name: "Allow contact cards" }));
		click("Discard");
		expect(field("Nickname").value).toBe("");
		undo();
		expect(screen.queryByLabelText("Nickname")).toBeNull();
		fireEvent.click(screen.getByRole("switch", { name: "Allow contact cards" }));
		expect(field("Nickname").value).toBe("Wolf");
	});

	it("Discard drops both, and one Undo brings both back", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		type(field("Site name"), "Den");
		click("Discard");
		expect(field("Nickname").value).toBe("");
		expect(field("Site name").value).toBe("");
		expect(toast.success).toHaveBeenCalledTimes(1);
		expect(lastToast()).toBe("Changes discarded");
		undo();
		expect(field("Nickname").value).toBe("Wolf");
		expect(field("Site name").value).toBe("Den");
	});

	it.each(["before", "after"])(
		"Undo still says that a setting changed elsewhere %s the Discard",
		async (moment) => {
			const { client } = await open();
			const changeElsewhere = async () => {
				server.settings = { branding_text: "Theirs" };
				await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
				await settle();
			};
			const warning = () => screen.queryAllByText(/^Also changed in another tab/)[0];
			type(field("Nickname"), "Wolf");
			type(field("Footer text"), "Mine");
			if (moment === "before") await changeElsewhere();
			click("Discard");
			if (moment === "after") await changeElsewhere();
			expect(field("Footer text").value).toBe("Theirs");
			expect(warning()).toBeUndefined();
			undo();
			expect(field("Footer text").value).toBe("Mine");
			expect(warning()).toBeTruthy();

			// Also after a second Discard and Undo, without the card this time.
			type(field("Nickname"), "");
			click("Discard");
			undo();
			expect(warning()).toBeTruthy();

			// The save ends it for good.
			pressSave();
			await waitFor(() => expect(sent("settings")).toEqual([{ branding_text: "Mine" }]));
			await settle();
			type(field("Footer text"), "Mine 2");
			expect(warning()).toBeUndefined();
		},
	);

	it("an edit after Discard ends the Undo", async () => {
		await open();
		type(field("Nickname"), "Wolf");
		click("Discard");
		type(field("Site name"), "Den");
		undo();
		expect(field("Nickname").value).toBe("");
	});
});

/** The bar offers the count as a button once a save has found errors. */
const pressSaveCount = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

describe("a text with parts still to finish", () => {
	const useTemplate = async () => {
		choose("Privacy policy", "Your own text");
		click("Use the privacy policy template");
		await waitFor(() => expect(field("Privacy policy text").value).toContain("[Add"));
	};
	const agree = async () => {
		fireEvent.click(await screen.findByRole("button", { name: "Save with brackets" }));
		await waitFor(() => expect(dialog()).toBeNull());
	};

	it("asks before it saves unfinished parts", async () => {
		server.vcard = { enabled: true, data: { fullName: "Account" } };
		await open();
		type(field("Nickname"), "Wolf");
		await useTemplate();
		pressSave();
		const question = await screen.findByRole("alertdialog", {
			name: "Save with parts still in square brackets?",
		});
		expect(question.textContent).toContain(
			"Your privacy policy has 16 parts left to finish. If you save now, people see the brackets on your page and on the sign-in page.",
		);
		click("Keep editing");
		await waitFor(() => expect(document.activeElement).toBe(field("Privacy policy text")));
		expect(server.calls).toEqual([]);

		pressSave();
		await agree();
		await waitFor(() => expect(sent("settings")[0]).toHaveProperty("branding_pp_text"));
		expect(sent("vcard")).toHaveLength(1);
	});

	it("asks when only the choice changes to an unfinished text", async () => {
		server.settings = { branding_pp_text: "By [Add your name]", branding_pp_mode: "url" };
		await open();
		choose("Privacy policy", "Your own text");
		pressSave();
		expect((await screen.findByRole("alertdialog")).textContent).toContain(
			"Your privacy policy has 1 part left to finish.",
		);
	});

	it("does not ask for a text that was already saved", async () => {
		server.settings = { branding_pp_text: "By [Add your name]", branding_pp_mode: "text" };
		await open();
		type(field("Site name"), "Den");
		pressSave();
		await waitFor(() => expect(sent("settings")).toEqual([{ branding_site_name: "Den" }]));
		expect(dialog()).toBeNull();
	});

	it("Try again after a failed save does not ask twice", async () => {
		await open();
		await useTemplate();
		server.failNext.settings = new Error("offline");
		pressSave();
		await agree();
		expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
		await settle();
		pressSave();
		await waitFor(() => expect(sent("settings")).toHaveLength(1));
		expect(dialog()).toBeNull();
	});

	it("the same template put back after a failed save and Discard asks again", async () => {
		await open();
		await useTemplate();
		server.failNext.settings = new Error("offline");
		pressSave();
		await agree();
		await screen.findByRole("button", { name: "Try again" });
		click("Discard");
		await useTemplate();
		pressSave();
		expect(await screen.findByRole("alertdialog")).toBeTruthy();
	});

	it("a policy switched to Link, saved, and switched back to the unfinished text asks again", async () => {
		await open();
		await useTemplate();
		pressSave();
		await agree();
		await waitFor(() => expect(sent("settings")).toHaveLength(1));
		await settle();
		choose("Privacy policy", "Link");
		pressSave();
		await waitFor(() => expect(sent("settings")).toHaveLength(2));
		await settle();
		choose("Privacy policy", "Your own text");
		pressSave();
		expect(await screen.findByRole("alertdialog")).toBeTruthy();
	});

	it("a second save before the settings load again does not ask", async () => {
		const { client } = await open();
		await useTemplate();
		// The refresh after the save never comes.
		const refresh = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
		pressSave();
		await agree();
		await waitFor(() => expect(sent("settings")).toHaveLength(1));
		await settle();
		click("Upload Logo");
		pressSave();
		await waitFor(() =>
			expect(sent("settings")[1]).toEqual({ branding_logo_url: "/api/images/new.webp" }),
		);
		expect(dialog()).toBeNull();
		refresh.mockRestore();
	});

	it("asks once about other brackets", async () => {
		await open();
		choose("Privacy policy", "Your own text");
		type(field("Privacy policy text"), "By [Your name]");
		pressSave();
		expect((await screen.findByRole("alertdialog")).textContent).toContain(
			"Your privacy policy still has square brackets.",
		);
		await agree();
		await waitFor(() => expect(sent("settings")).toHaveLength(1));
		await settle();
		click("Upload Logo");
		pressSave();
		await waitFor(() => expect(sent("settings")).toHaveLength(2));
		expect(dialog()).toBeNull();
	});

	it("Discard brings back the saved text after the template was used", async () => {
		server.settings = { branding_pp_text: "My words", branding_pp_mode: "text" };
		await open();
		click("Use the privacy policy template");
		fireEvent.click(await screen.findByRole("button", { name: "Replace text" }));
		await waitFor(() => expect(field("Privacy policy text").value).toContain("[Add"));
		await waitFor(() => expect(dialog()).toBeNull());
		click("Discard");
		expect(field("Privacy policy text").value).toBe("My words");
	});
});

it("refuses a new address with a login in it at its field, and leaves a saved one alone", async () => {
	const login = "https://ada:secret@example.com/p";
	const text = "Take out the part before the @ in this link.";
	server.settings = { branding_pp_url: login, consent_privacy_url: login };
	await open();
	type(field("Footer link"), login);
	expect(screen.getByText(text)).toBeTruthy();
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(field("Footer link")));
	expect(server.calls).toEqual([]);

	type(field("Footer link"), "");
	expect(screen.queryByText(text)).toBeNull();
	type(field("Footer text"), "Made by me");
	pressSave();
	await waitFor(() => expect(sent("settings")).toEqual([{ branding_text: "Made by me" }]));
});

it("refuses a login address that was replaced by a save, before the settings load again", async () => {
	const login = "https://ada:secret@example.com/p";
	const text = "Take out the part before the @ in this link.";
	server.settings = { branding_pp_url: login, consent_privacy_url: login, branding_link: login };
	const { client } = await open();
	// The refresh after the save never comes.
	const refresh = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
	const labels = ["Footer link", "Link to your privacy policy", "Privacy policy link"];
	for (const label of labels) type(field(label), "https://example.com/new");
	pressSave();
	await waitFor(() => expect(sent("settings")).toHaveLength(1));
	await settle();
	for (const label of labels) {
		type(field(label), login);
		expect(field(label).getAttribute("aria-invalid"), label).toBe("true");
	}
	expect(screen.getAllByText(text)).toHaveLength(3);
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(field("Footer link")));
	await settle();
	expect(sent("settings")).toHaveLength(1);

	// With the footer off, what goes out of sight is the wrong address and not the saved one.
	fireEvent.click(screen.getByRole("switch", { name: "Show footer" }));
	expect(document.getElementById("branding-footer-held")?.textContent).toBe(
		"The footer link isn't saved, because it can't be used as a link. Turn the footer on to fix this.",
	);
	refresh.mockRestore();
});

it("a text of 20,001 characters blocks Save and takes focus", async () => {
	await open();
	choose("Privacy policy", "Your own text");
	type(field("Privacy policy text"), LONG);
	expect(screen.getByText("Shorten this to 20,000 characters or fewer.")).toBeTruthy();
	pressSave();
	await waitFor(() => expect(document.activeElement).toBe(field("Privacy policy text")));
	expect(server.calls).toEqual([]);
});

describe.each([
	{
		name: "Privacy policy",
		link: "Link to your privacy policy",
		text: "Privacy policy text",
		key: "branding_pp",
		held: "branding-pp-held",
	},
	{
		name: "Terms of service",
		link: "Link to your terms",
		text: "Terms text",
		key: "branding_tos",
		held: "branding-tos-held",
	},
])("$name: a choice not in use that can't be saved", ({ name, link, text, key, held }) => {
	const line = () => document.getElementById(held)?.textContent ?? "";

	it("a bad link left behind does not stop saving your own text", async () => {
		await open();
		expect(line()).toBe("");
		type(field(link), "not a link");
		choose(name, "Your own text");
		type(field(text), "My words");
		expect(line()).toMatch(/^The address under Link isn't saved/);
		pressSave();
		await waitFor(() =>
			expect(sent("settings")).toEqual([{ [`${key}_text`]: "My words", [`${key}_mode`]: "text" }]),
		);
		await settle();
		expect(line()).toMatch(/^The address under Link isn't saved/);
		choose(name, "Link");
		expect(field(link).value).toBe("not a link");
		expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
	});

	it("a text over the limit left behind is kept", async () => {
		server.settings = { [`${key}_mode`]: "text", [`${key}_text`]: "Saved words" };
		const { client } = await open();
		type(field(text), LONG);
		choose(name, "Link");
		type(field(link), "https://example.com/legal");
		click("Upload Logo");
		expect(line()).toBe(
			"Your own text isn't saved, because it's over 20,000 characters. Shorten it there, or choose Discard, which drops every change you haven't saved.",
		);
		pressSave();
		await waitFor(() =>
			expect(sent("settings")).toEqual([
				{
					branding_logo_url: "/api/images/new.webp",
					[`${key}_url`]: "https://example.com/legal",
					[`${key}_mode`]: "url",
				},
			]),
		);
		await act(() => client.invalidateQueries());
		await settle();
		choose(name, "Your own text");
		expect(field(text).value).toBe(LONG);
		click("Discard");
		choose(name, "Your own text");
		expect(field(text).value).toBe("Saved words");
	});

	it("with nothing else to save, Save sends nothing and focuses the line", async () => {
		server.settings = { [`${key}_mode`]: "text" };
		await open();
		choose(name, "Link");
		type(field(link), "not a link");
		choose(name, "Your own text");
		pressSave();
		await waitFor(() => expect(document.activeElement?.id).toBe(held));
		await settle();
		expect(server.calls).toEqual([]);
	});

	it("a good link left behind is kept", async () => {
		await open();
		type(field(link), "https://example.com/legal");
		choose(name, "Your own text");
		type(field(text), "My words");
		pressSave();
		await waitFor(() =>
			expect(sent("settings")).toEqual([
				{
					[`${key}_url`]: "https://example.com/legal",
					[`${key}_text`]: "My words",
					[`${key}_mode`]: "text",
				},
			]),
		);
	});
});

it("with both documents held back, focus goes to the first line", async () => {
	server.settings = { branding_pp_mode: "text", branding_tos_mode: "text" };
	await open();
	for (const [name, link] of [
		["Terms of service", "Link to your terms"],
		["Privacy policy", "Link to your privacy policy"],
	] as const) {
		choose(name, "Link");
		type(field(link), "not a link");
		choose(name, "Your own text");
	}
	pressSave();
	await waitFor(() => expect(document.activeElement?.id).toBe("branding-pp-held"));
	expect(server.calls).toEqual([]);
});
