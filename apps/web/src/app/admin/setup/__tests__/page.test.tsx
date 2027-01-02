import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	env: { NEXT_PUBLIC_SITE_URL: "https://links.example.com" },
	hasUsers: vi.fn(),
	getSession: vi.fn(),
	signUp: vi.fn(),
	updateBulk: vi.fn(),
	getSetting: vi.fn(),
	listBlocks: vi.fn(),
	createBlock: vi.fn(),
	updateBlock: vi.fn(),
	status: vi.fn(),
	replace: vi.fn(),
	preview: vi.fn(),
}));

vi.mock("@linkden/env/web", () => ({ env: mocks.env }));
vi.mock("next/link", () => ({
	default: (props: ComponentProps<"a">) => <a data-client-link="" {...props} />,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("@/lib/auth-client", () => ({
	authClient: { signUp: { email: mocks.signUp }, getSession: mocks.getSession },
}));
vi.mock("@/components/admin/page-preview", () => ({
	PagePreview: (props: unknown) => {
		mocks.preview(props);
		return <div data-testid="preview" />;
	},
}));
vi.mock("@/utils/trpc", () => {
	const query = (name: string, queryFn: () => unknown) => ({
		queryOptions: () => ({ queryKey: [name], queryFn: () => queryFn() }),
	});
	const mutation = (run: (input: unknown) => unknown) => ({
		mutationOptions: () => ({ mutationFn: async (input: unknown) => run(input) }),
	});
	return {
		trpc: {
			public: {
				hasUsers: query("hasUsers", mocks.hasUsers),
				getSetupStatus: query("setup", async () => ({ branding: { logoUrl: null } })),
			},
			settings: {
				get: query("setting", mocks.getSetting),
				updateBulk: mutation(mocks.updateBulk),
			},
			publication: { status: query("status", mocks.status) },
			blocks: {
				list: query("blocks", mocks.listBlocks),
				create: mutation(mocks.createBlock),
				update: mutation(mocks.updateBlock),
			},
		},
	};
});

import SetupPage from "../page";
import { PROGRESS_KEY, type SetupProgress } from "../progress";
import { READ_TIMEOUT_MS } from "../requests";
import { visibilityHint } from "../steps/page-step";

const NO_ANSWER = new TypeError("Failed to fetch");
const answered = (httpStatus: number) => Object.assign(new Error("x"), { data: { httpStatus } });
const direct = { mode: "direct", available: false, unavailableReason: null };

const stored = (): SetupProgress => JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null");
const store = (values: Partial<SetupProgress>) =>
	localStorage.setItem(PROGRESS_KEY, JSON.stringify(values));

const settle = () =>
	act(async () => {
		for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
	});

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

async function open(client = newClient()) {
	const view = render(
		<QueryClientProvider client={client}>
			<SetupPage />
		</QueryClientProvider>,
	);
	await settle();
	return view;
}

/** An answer that the test gives when it wants to. An error is thrown. */
function later() {
	let answer: (value: unknown) => void = () => {};
	const promise = new Promise((resolve, reject) => {
		answer = (value) => (value instanceof Error ? reject(value) : resolve(value));
	});
	return {
		promise,
		answer: async (value: unknown) => {
			answer(value);
			await settle();
		},
	};
}

const heading = () => screen.getByRole("heading", { level: 1 });
const title = async (text: string) => {
	await waitFor(() => expect(heading().textContent).toBe(text));
};
const field = (label: string) =>
	screen.getByRole<HTMLInputElement>("textbox", { name: new RegExp(`^${label}`) });
const type = (label: string, value: string) =>
	fireEvent.change(field(label), { target: { value } });
async function press(name: string) {
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
	await settle();
}
const alertText = () => screen.getByRole("alert").textContent;
const described = (label: string) =>
	field(label)
		.getAttribute("aria-describedby")
		?.split(" ")
		.map((id) => document.getElementById(id)?.textContent);

const PAGE = "What should your page say?";
const LOOK = "Pick a look";

async function openPageStep(values: Partial<SetupProgress> = {}) {
	store({ step: 2, name: "Ada", displayName: "Ada", ...values });
	const view = await open();
	await title(PAGE);
	return view;
}
async function fillLink() {
	type("Link title", "My shop");
	type("Web address", "example.com/shop");
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.env.NEXT_PUBLIC_SITE_URL = "https://links.example.com";
	mocks.hasUsers.mockResolvedValue({ hasUsers: true });
	mocks.getSession.mockResolvedValue({
		data: { user: { id: "1", email: "auth-setup@example.com" } },
		error: null,
	});
	mocks.signUp.mockResolvedValue({ data: {}, error: null });
	mocks.updateBulk.mockResolvedValue({ success: true });
	mocks.getSetting.mockResolvedValue({ key: "timezone", value: "Europe/London" });
	mocks.listBlocks.mockResolvedValue([]);
	mocks.createBlock.mockResolvedValue({ success: true });
	mocks.updateBlock.mockResolvedValue({ success: true });
	mocks.status.mockResolvedValue(direct);
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllEnvs();
	window.history.replaceState(null, "", "/");
	localStorage.clear();
});

describe("where setup opens", () => {
	it("forgets what an earlier install left in the cache", async () => {
		mocks.hasUsers.mockResolvedValue({ hasUsers: false });
		const client = newClient();
		client.setQueryData(["blocks"], [{ id: "old" }]);
		await open(client);
		await title("Create your account");
		expect(client.getQueryData(["blocks"])).toBeUndefined();
		// Still in use on this page.
		expect(client.getQueryData(["setup"])).toBeDefined();
	});

	it("starts with the account while there is none", async () => {
		mocks.hasUsers.mockResolvedValue({ hasUsers: false });
		// Left over from an earlier database.
		store({ step: 3, name: "Ada", linkId: "old" });
		await open();
		await title("Create your account");
		expect(field("Name").value).toBe("Ada");
		expect(stored()).toMatchObject({ step: null, linkId: null });
	});

	it.each([
		[2, PAGE],
		[3, LOOK],
	] as const)("comes back to step %s after a refresh", async (step, text) => {
		store({
			step,
			name: "Ada",
			displayName: "Ada L",
			bio: "Hello",
			linkTitle: "Shop",
			linkUrl: "https://example.com",
		});
		await open();
		await title(text);
		if (step === 3) await press("Back");
		expect(field("Name on your page").value).toBe("Ada L");
		expect(field("Bio").value).toBe("Hello");
		expect(field("Link title").value).toBe("Shop");
		expect(field("Web address").value).toBe("https://example.com");
	});

	it.each([
		["signed in, nothing stored", true, {}, "/admin/links"],
		["signed out, nothing stored", false, {}, "/admin/login"],
		["signed out on step 2", false, { step: 2 }, "/admin/login?from=/admin/setup"],
		["signed out on step 3", false, { step: 3 }, "/admin/login?from=/admin/setup"],
	] as const)("%s", async (_case, isIn, values, target) => {
		mocks.getSession.mockResolvedValue({ data: isIn ? { user: { id: "1" } } : null, error: null });
		store(values);
		await open();
		await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(target));
		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
	});

	it("says when the server can't be reached, and tries again", async () => {
		mocks.hasUsers.mockRejectedValueOnce(NO_ANSWER).mockResolvedValue({ hasUsers: false });
		await open();
		await title("Can't reach the server");
		expect(
			screen.getByText("Setup needs the server. Check that it's running, then try again."),
		).toBeTruthy();
		await press("Try again");
		await title("Create your account");
	});
});

it("posts every setup form, so nothing typed can reach the address", async () => {
	const method = () => document.querySelector("form")?.getAttribute("method");
	mocks.hasUsers.mockResolvedValue({ hasUsers: false });
	const view = await open();
	await title("Create your account");
	expect(method()).toBe("post");
	view.unmount();
	mocks.hasUsers.mockResolvedValue({ hasUsers: true });
	await openPageStep();
	expect(method()).toBe("post");
	await press("Skip for now");
	await title(LOOK);
	// Look has nothing to type in, and no form that could send it.
	expect(document.querySelector("form")).toBeNull();
	expect(screen.queryByRole("textbox")).toBeNull();
});

it("fills one bar per step reached", async () => {
	await openPageStep();
	const bars = [...(screen.getByText("Step 2 of 3: Your page").nextElementSibling?.children ?? [])];
	const fills = bars.map((bar) => [...bar.classList].find((name) => name.startsWith("bg-")));
	expect(fills).toEqual(["bg-accent-foreground", "bg-accent-foreground", "bg-border"]);
});

describe("step 1: account", () => {
	const password = () => screen.getByLabelText<HTMLInputElement>("Password");
	beforeEach(() => mocks.hasUsers.mockResolvedValue({ hasUsers: false }));

	async function create(email = "auth-setup@example.com") {
		type("Name", " Ada ");
		type("Email", email);
		fireEvent.change(password(), { target: { value: "correct horse" } });
		await press("Create account");
	}

	it("gives password managers the right names, and has no confirm field", async () => {
		await open();
		expect(field("Name").autocomplete).toBe("name");
		expect([field("Email").name, field("Email").autocomplete]).toEqual(["email", "email"]);
		expect([password().name, password().autocomplete]).toEqual(["new-password", "new-password"]);
		expect(document.querySelectorAll("form input")).toHaveLength(3);
	});

	it("says before the account is made that the page shows the name", async () => {
		await open();
		expect(described("Name")).toContain(
			"Your page shows this name. Visitors may see it as soon as you create your account.",
		);
	});

	it("does not speak of visitors on a local site", async () => {
		mocks.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3001";
		await open();
		expect(described("Name")).toContain(
			"Your page shows this name. You can change it in the next step.",
		);
	});

	it("says that the email is the sign-in name and is not checked", async () => {
		await open();
		expect(described("Email")).toContain(
			"You sign in with this. Check the spelling, because LinkDen doesn't send an email to confirm it.",
		);
	});

	it("names each empty field and goes to the first", async () => {
		await open();
		await press("Create account");
		for (const text of ["Enter your name.", "Enter your email.", "Enter a password."]) {
			expect(screen.getByText(text)).toBeTruthy();
		}
		expect(document.activeElement).toBe(field("Name"));
		expect(mocks.signUp).not.toHaveBeenCalled();
	});

	it("goes to step 2 with the name filled in, and stores no email or password", async () => {
		await open();
		await create();
		await title(PAGE);
		expect(field("Name on your page").value).toBe("Ada");
		expect(stored()).toMatchObject({ step: 2, name: "Ada", displayName: "Ada" });
		expect(JSON.stringify(localStorage)).not.toMatch(/auth-setup@example|correct horse/);
		expect(document.activeElement).toBe(heading());
	});

	it("goes on when the account was made but the answer got lost", async () => {
		mocks.signUp.mockRejectedValue(NO_ANSWER);
		await open();
		// The server keeps emails in lower case.
		await create("Auth-Setup@example.com");
		await title(PAGE);
	});

	it("stays when no answer came and nobody is signed in", async () => {
		mocks.signUp.mockRejectedValue(NO_ANSWER);
		mocks.getSession.mockResolvedValue({ data: null, error: null });
		await open();
		await create();
		expect(alertText()).toMatch(/^Couldn't reach the server/);
		expect(heading().textContent).toBe("Create your account");
	});

	it("does not go on with an account that another tab made", async () => {
		mocks.signUp.mockResolvedValue({ data: null, error: { status: 403 } });
		mocks.getSession.mockResolvedValue({
			data: { user: { id: "1", email: "other@example.com" } },
			error: null,
		});
		await open();
		await create();
		expect(alertText()).toBe("This LinkDen already has an account. Sign in to it.");
		expect(heading().textContent).toBe("Create your account");
		expect(stored().step).toBeNull();
	});

	it("locks the fields while the account is created", async () => {
		const request = later();
		mocks.signUp.mockReturnValue(request.promise);
		await open();
		await create();
		const locked = () => [field("Name"), field("Email"), password()].map((box) => box.readOnly);
		expect(locked()).toEqual([true, true, true]);
		await request.answer({ data: null, error: { status: 400 } });
		expect(locked()).toEqual([false, false, false]);
	});

	it("says the new count on each try", async () => {
		await open();
		const status = () => screen.getByRole("status").textContent;
		await press("Create account");
		expect(status()).toBe("3 fields need fixing");
		type("Name", "Ada");
		expect(status()).toBe("3 fields need fixing");
		await press("Create account");
		expect(status()).toBe("2 fields need fixing");
	});

	it.each([
		["development", "?test=true", "dev@linkden.local", "password123"],
		["production", "?test=true", "", ""],
		["development", "", "", ""],
	])(
		"fills in the test account only in local development: %s %s",
		async (mode, query, email, word) => {
			vi.stubEnv("NODE_ENV", mode);
			window.history.replaceState(null, "", `/admin/setup${query}`);
			await open();
			await title("Create your account");
			expect(field("Email").value).toBe(email);
			expect(password().value).toBe(word);
		},
	);

	it("keeps the text when it fails", async () => {
		mocks.signUp.mockResolvedValue({ data: null, error: { status: 400, message: "Library" } });
		await open();
		await create();
		expect(alertText()).toBe(
			"Couldn't create your account. Try again. If it keeps failing, check the server logs.",
		);
		expect(field("Email").value).toBe("auth-setup@example.com");
		expect(password().value).toBe("correct horse");
	});

	it("points to sign-in when there is an account already", async () => {
		mocks.signUp.mockResolvedValue({ data: null, error: { status: 403 } });
		mocks.getSession.mockResolvedValue({ data: null, error: null });
		await open();
		await create();
		expect(alertText()).toBe("This LinkDen already has an account. Sign in to it.");
		const { classList } = screen.getByRole("link", { name: "Sign in to it" });
		expect([...classList]).toEqual(expect.arrayContaining(["min-h-11", "inline-flex"]));
	});
});

describe("step 2: your page", () => {
	it.each([
		[true, "static", "Other people can't open your page yet. You can change what it says later."],
		[false, "static", "Visitors see this after you publish. You can change it later."],
		[false, "direct", "Visitors can see this as soon as you save it. You can change it later."],
		[false, undefined, "Visitors may see this as soon as you save it. You can change it later."],
	] as const)("says who sees it (local: %s, mode: %s)", (isLocal, mode, text) => {
		expect(visibilityHint(isLocal, mode)).toBe(text);
	});

	it("saves the profile and one published link", async () => {
		mocks.getSetting.mockResolvedValue(null);
		await openPageStep();
		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
		type("Bio", "Hello");
		await fillLink();
		await press("Save and continue");
		await title(LOOK);
		const settings = mocks.updateBulk.mock.calls[0]?.[0] as { key: string; value: string }[];
		expect(settings.map(({ key }) => key)).toEqual(["profile_name", "bio", "timezone"]);
		expect(mocks.createBlock).toHaveBeenCalledTimes(1);
		expect(mocks.createBlock.mock.calls[0]?.[0]).toMatchObject({
			type: "link",
			title: "My shop",
			url: "https://example.com/shop",
			status: "published",
		});
		expect(stored().step).toBe(3);
	});

	it("keeps a time zone that is set already", async () => {
		await openPageStep();
		await press("Save and continue");
		await title(LOOK);
		expect(mocks.updateBulk.mock.calls[0]?.[0]).toEqual([
			{ key: "profile_name", value: "Ada" },
			{ key: "bio", value: "" },
		]);
		expect(mocks.createBlock).not.toHaveBeenCalled();
	});

	it.each([
		["Link title", "My shop", "Web address", "Enter a web address, like https://example.com"],
		["Web address", "example.com", "Link title", "Enter a title."],
	])("with only %s, the other one is wrong", async (filled, value, empty, text) => {
		await openPageStep();
		type(filled, value);
		await press("Save and continue");
		expect(screen.getByText(text)).toBeTruthy();
		expect(field(empty).getAttribute("aria-invalid")).toBe("true");
		await waitFor(() => expect(document.activeElement).toBe(field(empty)));
		expect(mocks.updateBulk).not.toHaveBeenCalled();
		expect(mocks.createBlock).not.toHaveBeenCalled();
	});

	it("clears the error of the address at the key that corrects it, also without https://", async () => {
		await openPageStep({ linkTitle: "My shop", linkUrl: "nope" });
		await press("Save and continue");
		expect(field("Web address").getAttribute("aria-invalid")).toBe("true");
		type("Web address", "example.com/a");
		expect(field("Web address").getAttribute("aria-invalid")).toBeNull();
		expect(field("Web address").value).toBe("example.com/a");
	});

	it("describes its heading with the step and who sees the page", async () => {
		await openPageStep();
		expect(document.activeElement).toBe(heading());
		const ids = heading().getAttribute("aria-describedby")?.split(" ") ?? [];
		const text = ids.map((id) => document.getElementById(id)?.textContent).join(" ");
		expect(text).toContain("Step 2 of 3: Your page");
		expect(text).toContain(visibilityHint(false, "direct"));
	});

	it("locks the fields while they are saved, and frees them after a failure", async () => {
		const request = later();
		mocks.updateBulk.mockReturnValue(request.promise);
		await openPageStep();
		await fillLink();
		await press("Save and continue");
		const locked = () =>
			["Name on your page", "Bio", "Link title", "Web address"].map(
				(label) => field(label).readOnly,
			);
		expect(locked()).toEqual([true, true, true, true]);
		await request.answer(answered(500));
		expect(locked()).toEqual([false, false, false, false]);
	});

	it("can be skipped while a save has no answer", async () => {
		mocks.updateBulk.mockReturnValue(later().promise);
		await openPageStep();
		await press("Save and continue");
		await press("Skip for now");
		await title(LOOK);
	});

	it("has a main button as wide as the card on a phone, like step 3", async () => {
		await openPageStep();
		const isWide = (name: string) => {
			const { classList } = screen.getByRole("button", { name });
			return classList.contains("w-full") && classList.contains("sm:w-auto");
		};
		expect(isWide("Save and continue")).toBe(true);
		await press("Skip for now");
		expect(isWide("Finish setup")).toBe(true);
	});

	it("says that a saved link stays when its fields are cleared, also after a refresh", async () => {
		mocks.listBlocks.mockResolvedValue([{ id: "first", status: "published" }]);
		await openPageStep({ linkId: "first", linkTitle: "My shop", linkUrl: "https://example.com" });
		expect(
			await screen.findByText(
				"Your first link is saved. To change it, edit it here and choose Save and continue. You can delete it later in the editor.",
			),
		).toBeTruthy();
		type("Link title", "");
		type("Web address", "");
		const note = screen.getByText(/^Clearing these fields doesn't remove the link you saved\./);
		expect(screen.getByRole("group").getAttribute("aria-describedby")).toBe(note.id);
		await press("Save and continue");
		await title(LOOK);
		expect(mocks.createBlock).not.toHaveBeenCalled();
		expect(mocks.updateBlock).not.toHaveBeenCalled();
	});

	it("does not call an edited link saved", async () => {
		await openPageStep();
		await fillLink();
		await press("Save and continue");
		await title(LOOK);
		await press("Back");
		await title(PAGE);
		type("Web address", "example.com/new-shop");
		expect(
			screen.getByText(/^Your first link is saved\. To change it, edit it here and choose/),
		).toBeTruthy();
		expect(screen.queryAllByText(/\blink is saved/)).toHaveLength(1);
		await press("Skip for now");
		await title(LOOK);
		expect(mocks.updateBlock).not.toHaveBeenCalled();
	});

	it("says what an empty name does", async () => {
		await openPageStep();
		expect(described("Name on your page")).toContain(
			"If you leave this blank, your page shows your account name.",
		);
		expect(screen.getByRole("textbox", { name: "Name on your page (optional)" })).toBeTruthy();
	});

	const note = () => screen.queryByText(/^You skipped saving what you typed for your page\./);

	it("still knows after a refresh whether the text was saved", async () => {
		const refresh = async () => {
			cleanup();
			await open();
		};
		await openPageStep();
		type("Bio", "Hello");
		await press("Skip for now");
		await title(LOOK);
		await refresh();
		await title(LOOK);
		expect(note()).toBeTruthy();

		await press("Back");
		await press("Save and continue");
		await title(LOOK);
		await refresh();
		await title(LOOK);
		expect(note()).toBeNull();

		await press("Back");
		await refresh();
		await title(PAGE);
		await press("Skip for now");
		await title(LOOK);
		expect(note()).toBeNull();
	});

	it("knows that words from an earlier database are not in this one", async () => {
		mocks.hasUsers.mockResolvedValue({ hasUsers: false });
		store({ step: 3, name: "Ada", bio: "Hello" });
		await open();
		await title("Create your account");
		expect(stored().isPageUnsaved).toBe(true);
	});

	it("says on Look that skipped text is not saved", async () => {
		await openPageStep();
		type("Bio", "Hello");
		await press("Skip for now");
		await title(LOOK);
		expect(note()).toBeTruthy();
		await press("Back");
		await title(PAGE);
		await press("Save and continue");
		await title(LOOK);
		expect(note()).toBeNull();
	});

	it("says nothing on Look when nothing was typed", async () => {
		await openPageStep();
		await press("Skip for now");
		await title(LOOK);
		expect(screen.queryByText(/^You skipped saving/)).toBeNull();
	});

	it("skips without a request", async () => {
		await openPageStep({ linkTitle: "My shop", linkUrl: "https://example.com" });
		await press("Skip for now");
		await title(LOOK);
		for (const write of [mocks.updateBulk, mocks.createBlock, mocks.updateBlock]) {
			expect(write).not.toHaveBeenCalled();
		}
		expect(stored().step).toBe(3);
	});

	describe("when a save fails", () => {
		const PROFILE = "Couldn't save your profile. Try again, or skip this for now.";
		const LINK =
			"Couldn't save the link, but your name and bio were saved. Try again, or skip this for now.";
		const UNKNOWN =
			"Your name and bio were saved. Couldn't check whether your link was saved too. Try again, or skip this for now.";

		const staysWithText = () => {
			expect(heading().textContent).toBe(PAGE);
			expect(field("Link title").value).toBe("My shop");
			expect(field("Web address").value).toBe("https://example.com/shop");
			expect(stored()).toMatchObject({ step: 2, linkTitle: "My shop" });
		};

		it.each(["updateBulk", "createBlock"] as const)("%s: the session ended", async (request) => {
			mocks[request].mockRejectedValue(answered(401));
			await openPageStep();
			await fillLink();
			await press("Save and continue");
			expect(alertText()).toContain("You're signed out.");
			expect(
				within(screen.getByRole("alert")).getByRole("link", { name: /^Sign in/ }),
			).toBeTruthy();
			staysWithText();
		});

		it("name and bio: the link is not sent", async () => {
			mocks.updateBulk.mockRejectedValue(answered(500));
			await openPageStep();
			await fillLink();
			await press("Save and continue");
			expect(alertText()).toBe(PROFILE);
			expect(mocks.createBlock).not.toHaveBeenCalled();
			staysWithText();
		});

		it("the server refused the link", async () => {
			mocks.createBlock.mockRejectedValue(answered(400));
			await openPageStep();
			await fillLink();
			await press("Save and continue");
			expect(alertText()).toBe(LINK);
			expect(mocks.listBlocks).not.toHaveBeenCalled();
			staysWithText();
		});

		it("no answer, but the link is there: goes on", async () => {
			mocks.createBlock.mockImplementation((block) => {
				mocks.listBlocks.mockResolvedValue([block]);
				throw NO_ANSWER;
			});
			await openPageStep();
			await fillLink();
			await press("Save and continue");
			await title(LOOK);
			expect(mocks.createBlock).toHaveBeenCalledTimes(1);
		});

		it("no answer and no link: the next Save looks first, then sends the same id", async () => {
			mocks.createBlock.mockRejectedValueOnce(NO_ANSWER);
			await openPageStep();
			await fillLink();
			await press("Save and continue");
			expect(alertText()).toBe(LINK);
			expect(mocks.listBlocks).toHaveBeenCalledTimes(1);
			const [first] = mocks.createBlock.mock.calls[0] as [{ id: string }];
			expect(stored().linkId).toBe(first.id);
			staysWithText();

			await press("Save and continue");
			await title(LOOK);
			expect(mocks.listBlocks).toHaveBeenCalledTimes(2);
			expect(mocks.createBlock.mock.calls[1]?.[0]).toMatchObject({ id: first.id });
		});

		it("no answer to the check either: a link that arrived late is changed, not added", async () => {
			mocks.createBlock.mockRejectedValue(NO_ANSWER);
			mocks.listBlocks.mockRejectedValueOnce(NO_ANSWER);
			const view = await openPageStep();
			await fillLink();
			await press("Save and continue");
			expect(alertText()).toBe(UNKNOWN);
			staysWithText();

			// Also after a refresh: the id was stored before the link was sent.
			view.unmount();
			const id = stored().linkId;
			mocks.listBlocks.mockResolvedValue([{ id, status: "published" }]);
			await open();
			await title(PAGE);
			type("Link title", "New words");
			await press("Save and continue");
			await title(LOOK);
			expect(mocks.createBlock).toHaveBeenCalledTimes(1);
			expect(mocks.updateBlock.mock.calls[0]?.[0]).toEqual({
				id,
				title: "New words",
				url: "https://example.com/shop",
			});
		});
	});

	it("changes a saved link after Back, and never adds a second one", async () => {
		await openPageStep();
		await fillLink();
		await press("Save and continue");
		await title(LOOK);
		await press("Back");
		await title(PAGE);
		expect(stored().step).toBe(2);
		type("Link title", "New words");
		await press("Save and continue");
		await title(LOOK);
		expect(mocks.createBlock).toHaveBeenCalledTimes(1);
		expect(mocks.updateBlock).toHaveBeenCalledTimes(1);
	});
});

describe("step 3: look", () => {
	const openLook = async () => {
		store({ step: 3, name: "Ada" });
		await open();
		await title(LOOK);
	};
	const pick = () => {
		const tile = screen.getAllByRole("radio")[2] as HTMLElement;
		fireEvent.click(tile);
		return tile;
	};

	it("starts with the default theme, and only this step is wide", async () => {
		await openPageStep();
		expect(document.body.innerHTML).not.toContain("lg:max-w-[960px]");
		await press("Skip for now");
		await title(LOOK);
		expect(document.body.innerHTML).toContain("lg:max-w-[960px]");
		expect(screen.getAllByRole("radio")[0]?.getAttribute("aria-checked")).toBe("true");
		await press("Skip for now");
		expect(document.body.innerHTML).not.toContain("lg:max-w-[960px]");
	});

	it.each(["dark", "corporate-classic", "hacker-terminal", "hellfire"])(
		"checks and sends the default when %s, no longer offered, was stored",
		async (themePreset) => {
			store({ step: 3, name: "Ada", displayName: "Ada", themePreset });
			await open();
			await title(LOOK);
			const checked = screen.getAllByRole("radio", { checked: true });
			expect(checked).toEqual([screen.getAllByRole("radio")[0]]);
			await press("Finish setup");
			expect(mocks.updateBulk.mock.calls[0]?.[0]).toEqual([
				{ key: "theme_preset", value: "default" },
			]);
		},
	);

	it("puts three looks in a row beside the preview", async () => {
		await openLook();
		const { classList } = screen.getByRole("radiogroup", { name: "Look" });
		expect(classList.contains("@min-[30rem]/choices:grid-cols-3")).toBe(true);
	});

	it("keeps the preview in view while the looks scroll", async () => {
		await openLook();
		expect(mocks.preview.mock.lastCall?.[0].className).toContain(
			"max-lg:[@media(min-height:40rem)]:sticky",
		);
		// A tile that takes the focus stops below it.
		expect([...screen.getByRole("radiogroup", { name: "Look" }).classList]).toContain(
			"max-lg:[@media(min-height:40rem)]:*:scroll-mt-80",
		);
	});

	it("keeps the buttons of Look in view on a computer", async () => {
		await openLook();
		const row = screen.getByRole("button", { name: "Finish setup" }).closest(".lg\\:sticky");
		expect([...(row?.classList ?? [])]).toEqual(
			expect.arrayContaining(["lg:bottom-0", "lg:bg-card"]),
		);
		// A tile that takes the focus stops above the row, also with an error in it (138px).
		expect([...screen.getByRole("radiogroup", { name: "Look" }).classList]).toContain(
			"lg:*:scroll-mb-40",
		);
	});

	it("has no form around the preview", async () => {
		await openLook();
		expect(screen.getByTestId("preview").closest("form")).toBeNull();
	});

	it("shows the choice in the preview and saves it", async () => {
		await openLook();
		pick();
		const preset = stored().themePreset;
		expect(preset).not.toBe("default");
		expect(mocks.preview.mock.lastCall?.[0]).toMatchObject({
			overrides: { settings: { themePreset: preset } },
		});
		await press("Finish setup");
		expect(mocks.updateBulk.mock.calls[0]?.[0]).toEqual([{ key: "theme_preset", value: preset }]);
		await title("Your page is ready");
		expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
	});

	it("saves nothing when skipped", async () => {
		await openLook();
		pick();
		await press("Skip for now");
		await title("Your page is ready");
		expect(mocks.updateBulk).not.toHaveBeenCalled();
	});

	it("stays with the choice when saving fails", async () => {
		mocks.updateBulk.mockRejectedValue(answered(500));
		await openLook();
		const tile = pick();
		await press("Finish setup");
		expect(alertText()).toBe("Couldn't save the theme. Try again, or skip this for now.");
		expect(heading().textContent).toBe(LOOK);
		expect(tile.getAttribute("aria-checked")).toBe("true");
	});

	it("keeps the look that is being saved", async () => {
		const request = later();
		mocks.updateBulk.mockReturnValue(request.promise);
		await openLook();
		const before = stored().themePreset;
		await press("Finish setup");
		const other = pick();
		expect(screen.getAllByRole("radio")[0]?.getAttribute("aria-checked")).toBe("true");
		expect(stored().themePreset).toBe(before);
		await request.answer(answered(500));
		pick();
		expect(other.getAttribute("aria-checked")).toBe("true");
	});

	it("says when the session ended", async () => {
		mocks.updateBulk.mockRejectedValue(answered(401));
		await openLook();
		await press("Finish setup");
		expect(alertText()).toContain("You're signed out.");
		expect(within(screen.getByRole("alert")).getByRole("link", { name: /^Sign in/ })).toBeTruthy();
	});

	it("goes to step 2 with browser Back", async () => {
		await openPageStep();
		await press("Skip for now");
		await title(LOOK);
		await act(async () => {
			window.history.back();
			await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
		});
		await title(PAGE);
		expect(stored().step).toBe(2);
	});
});

describe("finish", () => {
	const finish = async () => {
		store({ step: 3, name: "Ada" });
		await open();
		await title(LOOK);
		await press("Skip for now");
	};
	const links = () => screen.getAllByRole("link").map((link) => link.textContent);

	it("offers the first link when no block is published", async () => {
		mocks.listBlocks.mockResolvedValue([{ id: "1", status: "draft" }]);
		await finish();
		await title("Your page is ready");
		expect(links()).toEqual(["Add your first link", "View page (opens in new tab)"]);
	});

	it("shows the page and copies its address", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		mocks.listBlocks.mockResolvedValue([{ id: "1", status: "published" }]);
		await finish();
		await title("Your page is ready");
		expect(links()).toEqual(["View page (opens in new tab)", "Add more links"]);
		const view = screen.getByRole("link", { name: /^View page/ });
		expect(view.getAttribute("href")).toBe("https://links.example.com");
		expect(view.getAttribute("target")).toBe("_blank");
		await press("Copy link");
		expect(writeText).toHaveBeenCalledWith("https://links.example.com");
		vi.unstubAllGlobals();
	});

	it("is not disturbed by the first link's late answer", async () => {
		const link = later();
		const blocks = later();
		mocks.createBlock.mockReturnValue(link.promise);
		mocks.listBlocks.mockReturnValue(blocks.promise);
		await openPageStep();
		await fillLink();
		await press("Save and continue");
		expect(mocks.createBlock).toHaveBeenCalledTimes(1);
		await press("Skip for now");
		await title(LOOK);
		await press("Skip for now");
		expect(mocks.listBlocks).toHaveBeenCalledTimes(1);

		await link.answer(NO_ANSWER);
		expect(mocks.listBlocks).toHaveBeenCalledTimes(1);
		await blocks.answer([]);
		await title("Your page is ready");
		expect(links()).toEqual(["Add your first link", "View page (opens in new tab)"]);
	});

	it("puts the focus on the heading after Try again", async () => {
		mocks.status.mockRejectedValue(answered(500));
		await finish();
		for (const isLast of [false, true]) {
			const retry = await screen.findByRole("button", { name: "Try again" });
			retry.focus();
			if (isLast) mocks.status.mockResolvedValue(direct);
			await press("Try again");
			expect(document.activeElement).toBe(heading());
		}
		await title("Your page is ready");
		expect(document.activeElement).toBe(heading());
	});

	it("has a way out while it loads, gives up after 10 seconds, and tries again", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		mocks.status.mockReturnValue(new Promise(() => {}));
		store({ step: 3, name: "Ada" });
		await open();
		await press("Skip for now");
		expect(heading().textContent).toBe("Setup is finished");
		expect(screen.getByText("Checking your publishing setup…")).toBeTruthy();
		const editor = screen.getByRole("link", { name: "Open the editor" });
		expect(editor.getAttribute("href")).toBe("/admin/links");
		// The browser follows it: A client navigation would keep what was read before a reset.
		expect(editor.hasAttribute("data-client-link")).toBe(false);

		act(() => void vi.advanceTimersByTime(READ_TIMEOUT_MS));
		await settle();
		expect(screen.getByText("Couldn't check your publishing setup.")).toBeTruthy();
		// The same link, so focus on it is not lost.
		expect(screen.getByRole("link", { name: "Open the editor" })).toBe(editor);

		mocks.status.mockResolvedValue(direct);
		await press("Try again");
		await act(() => vi.advanceTimersByTimeAsync(50));
		expect(heading().textContent).toBe("Your page is ready");
	});
});
