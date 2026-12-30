import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = [["settings", "getAll"]];
const getAll = vi.fn();
const updateBulk = vi.fn();
const publication = vi.fn();
const context = vi.hoisted(() => ({ current: undefined as { deadline?: number } | undefined }));

vi.mock("@/utils/trpc", () => ({
	trpc: {
		settings: {
			getAll: { queryOptions: () => ({ queryKey: KEY, queryFn: getAll }) },
			updateBulk: {
				mutationOptions: (options?: { trpc?: { context?: { deadline?: number } } }) => {
					context.current = options?.trpc?.context;
					return { mutationFn: (entries: unknown) => updateBulk(entries) };
				},
			},
		},
		publication: {
			status: { queryOptions: () => ({ queryKey: ["publication"], queryFn: publication }) },
		},
	},
}));

const toast = vi.hoisted(() => ({
	success: vi.fn(),
	info: vi.fn(),
	error: vi.fn(),
	dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));

import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { useSettingsForm } from "../use-settings-form";
import { requestDiscard } from "../use-unsaved-changes";

type Form = { text: string; link: string };
const parse = (d: Record<string, string>): Form => ({
	text: d.branding_text ?? "",
	link: d.branding_link ?? "",
});
const serialize = (f: Form) => [
	{ key: "branding_text" as const, value: f.text },
	{ key: "branding_link" as const, value: f.link },
];
type Extra = Partial<Parameters<typeof useSettingsForm<Form>>[0]>;

function setup(extra: Extra = {}) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const hook = renderHook(
		(props: Extra) => useSettingsForm<Form>({ parse, serialize, ...extra, ...props }),
		{
			initialProps: {},
			wrapper: ({ children }) => (
				<QueryClientProvider client={client}>{children}</QueryClientProvider>
			),
		},
	);
	return { client, ...hook };
}

const OLD = { branding_text: "Old", branding_link: "https://a.example" };

/** Loads `OLD`, then edits. */
async function edited(edit: Partial<Form>, extra?: Extra) {
	getAll.mockResolvedValue(OLD);
	const hook = setup(extra);
	await waitFor(() => expect(hook.result.current.state).not.toBeNull());
	await waitFor(() => expect(publication).toHaveBeenCalled());
	const type = (next: Partial<Form>) =>
		act(() => hook.result.current.setState((s) => (s ? { ...s, ...next } : s)));
	type(edit);
	const save = async () => {
		let saved: boolean | undefined;
		await act(async () => {
			saved = await hook.result.current.save();
		});
		return saved;
	};
	return { ...hook, type, save };
}

const OFFLINE = "Couldn't save. Check your connection. Your changes are still here.";
/** Starts a save without waiting for it. */
function press({ current }: { current: { save: () => Promise<boolean> } }) {
	let saved: Promise<boolean> = Promise.resolve(false);
	act(() => {
		saved = current.save();
	});
	return saved;
}
const sent = (call = 0) => updateBulk.mock.calls[call]?.[0];
const words = () => toast.success.mock.calls.map((call) => call[0]);
function deferred<T>() {
	let resolve: (value: T) => void = () => {};
	let reject: (error: unknown) => void = () => {};
	const promise = new Promise<T>((ok, no) => {
		resolve = ok;
		reject = no;
	});
	return { promise, resolve, reject };
}

beforeEach(() => {
	getAll.mockReset();
	updateBulk.mockReset().mockResolvedValue({ success: true });
	publication.mockReset().mockResolvedValue({ mode: "direct", available: false });
	vi.clearAllMocks();
	let id = 0;
	toast.success.mockImplementation((_text, options) => options?.id ?? ++id);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe("useSettingsForm", () => {
	it("keeps unsaved edits when fresh data arrives, and saves only what changed", async () => {
		getAll.mockResolvedValueOnce({
			branding_text: "Old footer",
			branding_link: "https://a.example",
		});
		const { client, result } = setup();
		await waitFor(() => expect(result.current.state).not.toBeNull());

		act(() => result.current.setState((s) => (s ? { ...s, link: "https://mine.example" } : s)));
		// Another tab saved the footer text; this tab refetches.
		const newer = { branding_text: "New footer", branding_link: "https://a.example" };
		getAll.mockResolvedValue(newer);
		act(() => client.setQueryData(KEY, newer));
		await waitFor(() =>
			expect(result.current.state).toEqual({ text: "New footer", link: "https://mine.example" }),
		);
		expect(result.current.isDirty).toBe(true);

		await act(() => result.current.save());
		// The untouched footer isn't written back (no revert of the other tab's save).
		expect(sent()).toEqual([{ key: "branding_link", value: "https://mine.example" }]);
		expect(result.current.isDirty).toBe(false);
	});

	it("refreshes single-key settings readers after a save (the sidebar's site name)", async () => {
		getAll.mockResolvedValue({ branding_text: "Old", branding_link: "" });
		const { client, result } = setup();
		await waitFor(() => expect(result.current.state).not.toBeNull());
		// Key shape of trpc.settings.get.queryOptions({ key }).
		const siteName = [["settings", "get"], { input: { key: "branding_site_name" }, type: "query" }];
		client.setQueryData(siteName, { value: "Old name" });

		act(() => result.current.setState((s) => (s ? { ...s, text: "New" } : s)));
		await act(() => result.current.save());
		expect(client.getQueryState(siteName)?.isInvalidated).toBe(true);
	});

	it("reports a failed load so pages can offer a retry", async () => {
		getAll.mockRejectedValueOnce(new Error("500"));
		const { result } = setup();
		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(result.current.state).toBeNull();

		getAll.mockResolvedValue({ branding_text: "Hi" });
		await act(async () => {
			await result.current.refetch();
		});
		await waitFor(() => expect(result.current.state).toEqual({ text: "Hi", link: "" }));
		expect(result.current.isError).toBe(false);
	});
});

describe("save", () => {
	it("reads the settings afresh, sends one request at a time, and is done when it answers", async () => {
		const { result, save } = await edited({ text: "Mine" });
		getAll.mockClear();
		const answer = deferred<unknown>();
		updateBulk.mockReturnValue(answer.promise);
		let first: Promise<boolean> | undefined;
		act(() => {
			first = result.current.save();
			void result.current.save();
		});
		expect(result.current.isSaving).toBe(true);
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		expect(getAll).toHaveBeenCalledOnce();
		await act(async () => {
			answer.resolve({});
			await first;
		});
		expect(updateBulk).toHaveBeenCalledOnce();
		expect(await first).toBe(true);
		expect(result.current.isSaving).toBe(false);
		// The refetch still gives the old answer; the form already knows better.
		expect(result.current.saved?.text).toBe("Mine");
		expect(await save()).toBe(true);
	});

	it("sends a set of keys whole, each with the value it just read", async () => {
		const together = ["branding_text", "branding_link"] as const;
		const { save } = await edited({ text: "Mine" }, { together });
		getAll.mockResolvedValue({ ...OLD, branding_link: "https://theirs.example" });
		await save();
		expect(sent()).toEqual([
			{ key: "branding_text", value: "Mine", was: "Old" },
			{ key: "branding_link", value: "https://theirs.example", was: "https://theirs.example" },
		]);
	});

	it("sends a secret of a set only when it was typed, without a value it read", async () => {
		const secret: Extra = {
			parse: (d) => ({ text: d.captcha_site_key ?? "", link: d.captcha_secret_key ?? "" }),
			serialize: (f) => [
				{ key: "captcha_site_key", value: f.text },
				{ key: "captcha_secret_key", value: f.link },
			],
			together: ["captcha_site_key", "captcha_secret_key"],
		};
		getAll.mockResolvedValue({ captcha_site_key: "A", captcha_secret_key: SECRET_MASK });
		const { result } = setup(secret);
		await waitFor(() => expect(result.current.state?.text).toBe("A"));
		act(() => result.current.setState((s) => s && { ...s, text: "B" }));
		await act(() => result.current.save());
		expect(sent()).toEqual([{ key: "captcha_site_key", value: "B", was: "A" }]);
		act(() => result.current.setState((s) => s && { ...s, link: "TYPED" }));
		await act(() => result.current.save());
		expect(sent(1)?.at(-1)).toEqual({ key: "captcha_secret_key", value: "TYPED" });
		expect(words().at(-1)).toBe("Changes saved");
	});

	it("says what the keys it sent mean for visitors, whatever the page asks for", async () => {
		publication.mockResolvedValue({ mode: "static", available: true });
		const { save } = await edited({ text: "Mine" });
		await save();
		expect(words()).toEqual(["Changes saved. Publish to update your page."]);
		expect(toast.success.mock.calls[0]?.[1]).toMatchObject({ id: "saved" });
	});

	it("keeps every value and shows the reason when it fails, without a toast", async () => {
		const { result, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValue({ message: "x", data: { httpStatus: 500 } });
		expect(await save()).toBe(false);
		expect(result.current.saveError).toEqual({
			text: "Couldn't save. The server had a problem. Your changes are still here.",
			canRetry: true,
			signIn: false,
		});
		expect(result.current.state?.text).toBe("Mine");
		expect(result.current.isDirty).toBe(true);
		expect(result.current.saved?.text).toBe("Old");
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();

		updateBulk.mockResolvedValue({});
		expect(await save()).toBe(true);
		expect(result.current.saveError).toBeNull();
	});

	it("promises no loss to a person who leaves while it runs, and does again once it failed", async () => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		try {
			const { result } = await edited({ text: "Mine" });
			const answer = deferred<unknown>();
			updateBulk.mockReturnValue(answer.promise);
			const saved = press(result);
			await waitFor(() => expect(updateBulk).toHaveBeenCalled());
			expect(await requestDiscard()).toBe(false);
			expect(confirm).toHaveBeenLastCalledWith(
				"Leave this page now? A save may still finish. Changes it doesn't save will be lost.",
			);
			await act(async () => {
				answer.reject({ message: "x", data: { httpStatus: 500 } });
				await saved;
			});
			expect(await requestDiscard()).toBe(false);
			expect(confirm).toHaveBeenLastCalledWith(
				"Leave without saving? Your changes on this page will be lost.",
			);
		} finally {
			confirm.mockRestore();
		}
	});

	it("counts a failed fresh read as a failed save", async () => {
		const { result, save } = await edited({ text: "Mine" });
		getAll.mockRejectedValue(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.saveError?.text).toContain("Check your connection.");
		expect(result.current.state?.text).toBe("Mine");
	});

	it("shares 30 seconds between the read and the save", async () => {
		const { result } = await edited({ text: "Mine" });
		vi.useFakeTimers();
		const read = deferred<Record<string, string>>();
		getAll.mockReturnValue(read.promise);
		updateBulk.mockReturnValue(new Promise(() => {}));
		const started = Date.now();
		let saved: Promise<boolean> | undefined;
		act(() => {
			saved = result.current.save();
		});
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		read.resolve(OLD);
		await act(() => vi.advanceTimersByTimeAsync(9_000));
		expect(updateBulk).toHaveBeenCalled();
		// The link that aborts the request gets the same deadline.
		expect(context.current?.deadline).toBe(started + 30_000);
		expect(result.current.isSaving).toBe(true);
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(await saved).toBe(false);
		expect(result.current.saveError?.text).toBe(
			"Couldn't save. The server took too long to answer. Your changes are still here.",
		);
		expect(result.current.state?.text).toBe("Mine");
	});

	it("keeps what is typed while it runs, unsaved and with its error", async () => {
		const { result, type } = await edited(
			{ text: "Sent" },
			{
				validate: (s): Record<string, string> => (s.link.includes("bad") ? { link: "Wrong" } : {}),
			},
		);
		const answer = deferred<unknown>();
		updateBulk.mockReturnValue(answer.promise);
		let saved: Promise<boolean> | undefined;
		act(() => {
			saved = result.current.save();
		});
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		type({ link: "bad" });
		act(() => result.current.touch("link", "Link"));
		expect(result.current.blurError).toBe("Link: Wrong");
		await act(async () => {
			answer.resolve({});
			await saved;
		});
		expect(result.current.state).toEqual({ text: "Sent", link: "bad" });
		expect(result.current.saved).toEqual({ text: "Sent", link: "https://a.example" });
		expect(result.current.isDirty).toBe(true);
		expect(result.current.visibleErrors).toEqual({ link: "Wrong" });
	});

	it("keeps the newest baseline when a refresh lands while it runs", async () => {
		const { client, result } = await edited({ link: "https://mine.example" });
		const answer = deferred<unknown>();
		updateBulk.mockReturnValue(answer.promise);
		let saved: Promise<boolean> | undefined;
		act(() => {
			saved = result.current.save();
		});
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		act(() => client.setQueryData(KEY, { ...OLD, branding_text: "From another tab" }));
		getAll.mockRejectedValue(new Error("down"));
		await act(async () => {
			answer.resolve({});
			await saved;
		});
		expect(result.current.state).toEqual({
			text: "From another tab",
			link: "https://mine.example",
		});
		expect(result.current.isDirty).toBe(false);
	});

	it("runs normalize first, and sends and shows the result", async () => {
		const { result, save } = await edited(
			{ link: "b.example" },
			{
				normalize: (s) => ({
					...s,
					link: s.link.startsWith("http") ? s.link : `https://${s.link}`,
				}),
				validate: (s): Record<string, string> =>
					s.link.startsWith("https://") ? {} : { link: "Wrong" },
			},
		);
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_link", value: "https://b.example" }]);
		expect(result.current.state?.link).toBe("https://b.example");
	});

	it("clears an error at the edit whose normalized value is right", async () => {
		const { result, type, save } = await edited(
			{ link: "nope" },
			{
				normalize: (s) => ({ ...s, link: s.link.replace(/^(?=b\.)/, "https://") }),
				validate: (s): Record<string, string> =>
					s.link.startsWith("https://") ? {} : { link: "Wrong" },
			},
		);
		expect(await save()).toBe(false);
		expect(result.current.visibleErrors).toEqual({ link: "Wrong" });
		type({ link: "b.example" });
		expect(result.current.visibleErrors).toEqual({});
		expect(result.current.state?.link).toBe("b.example");
	});

	it("sends nothing while a field is wrong: shows all, reveals and focuses the first", async () => {
		const input = document.createElement("input");
		input.id = "text";
		document.body.appendChild(input);
		const reveal = vi.fn();
		const { result, save } = await edited(
			{ text: "" },
			{ validate: () => ({ text: "Enter a text", link: "Wrong" }), reveal },
		);
		expect(result.current.visibleErrors).toEqual({});
		// A blank field stays quiet when it is only left.
		act(() => result.current.touch("text", "Text"));
		expect(result.current.visibleErrors).toEqual({});
		expect(await save()).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.errorCount).toBe(2);
		expect(reveal).toHaveBeenCalledExactlyOnceWith("text");
		await waitFor(() => expect(document.activeElement).toBe(input));
		input.remove();
	});

	it.each(["works", "fails"])(
		"stays unsaved while a save runs, also when the old value is typed back and it %s",
		async (end) => {
			const { result, type, save } = await edited({ text: "Mine" });
			const answer = deferred<unknown>();
			updateBulk.mockReturnValue(answer.promise);
			const saved = press(result);
			await waitFor(() => expect(updateBulk).toHaveBeenCalled());
			type({ text: "Old" });
			expect(result.current.isDirty).toBe(true);
			if (end === "works") {
				await act(async () => {
					answer.resolve({});
					await saved;
				});
				expect(result.current.saved?.text).toBe("Mine");
				expect(result.current.state?.text).toBe("Old");
				expect(result.current.isDirty).toBe(true);
				return;
			}
			// The request arrived although its answer did not.
			getAll.mockResolvedValue({ ...OLD, branding_text: "Mine" });
			await act(async () => {
				answer.reject(new TypeError("Failed to fetch"));
				await saved;
			});
			expect(result.current.saveError).not.toBeNull();
			updateBulk.mockClear().mockResolvedValue({});
			expect(await save()).toBe(true);
			expect(sent()).toEqual([{ key: "branding_text", value: "Old" }]);
		},
	);

	it("sends nothing when the page closed during the read", async () => {
		const { result, unmount } = await edited({ text: "Mine" });
		const read = deferred<Record<string, string>>();
		getAll.mockReturnValue(read.promise);
		const saved = press(result);
		await act(async () => {});
		unmount();
		await act(async () => {
			read.resolve(OLD);
			await saved;
		});
		expect(await saved).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it("drops a read that takes over 30 seconds", async () => {
		const { client, result } = await edited({ text: "Mine" });
		vi.useFakeTimers();
		const read = deferred<Record<string, string>>();
		getAll.mockReturnValue(read.promise);
		const saved = press(result);
		await act(() => vi.advanceTimersByTimeAsync(30_000));
		expect(await saved).toBe(false);
		expect(client.isFetching({ queryKey: KEY })).toBe(0);
		read.resolve({ ...OLD, branding_link: "https://late.example" });
		await act(() => vi.advanceTimersByTimeAsync(10));
		expect(result.current.saved?.link).toBe(OLD.branding_link);
	});

	it("shows a failure once on the bar and says it once, without a toast", async () => {
		getAll.mockResolvedValue(OLD);
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		function Page() {
			const form = useSettingsForm<Form>({ parse, serialize });
			return (
				<>
					<input
						aria-label="Text"
						value={form.state?.text ?? ""}
						onChange={(e) => form.setState((s) => s && { ...s, text: e.target.value })}
					/>
					<StickySaveBar
						isDirty={form.isDirty}
						isSaving={form.isSaving}
						onSave={form.save}
						onDiscard={form.discard}
						errorCount={form.errorCount}
						saveError={form.saveError}
						changedElsewhere={form.changedElsewhere}
						announce={form.blurError}
					/>
				</>
			);
		}
		render(
			<QueryClientProvider client={client}>
				<Page />
			</QueryClientProvider>,
		);
		const input = screen.getByLabelText("Text") as HTMLInputElement;
		await waitFor(() => expect(input.value).toBe("Old"));
		fireEvent.change(input, { target: { value: "Mine" } });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save changes" })));
		await waitFor(() => expect(screen.getAllByText(OFFLINE)).toHaveLength(2));
		expect(screen.getByRole("status").textContent).toBe(OFFLINE);
		expect(toast.error).not.toHaveBeenCalled();

		// Another tab saved in between, and nobody has been told yet: Try again stops and says so.
		getAll.mockResolvedValue({ ...OLD, branding_text: "Theirs" });
		updateBulk.mockClear();
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
		await waitFor(() =>
			expect(screen.getByRole("status").textContent).toContain("Also changed in another tab"),
		);
		expect(updateBulk).not.toHaveBeenCalled();
	});
});

describe("changed in another tab", () => {
	const THEIRS = { ...OLD, branding_text: "Theirs" };

	it("keeps the old value typed back during the read, sends nothing and says so", async () => {
		const { result, type } = await edited({ text: "Mine" });
		const read = deferred<Record<string, string>>();
		getAll.mockReturnValue(read.promise);
		const saved = press(result);
		type({ text: "Old" });
		await act(async () => {
			read.resolve(THEIRS);
			await saved;
		});
		expect(await saved).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.state?.text).toBe("Old");
		expect(result.current.changedElsewhere).toBe(true);
	});

	it("sends nothing when their value was typed during the read", async () => {
		const { result, type } = await edited({ text: "Mine" });
		const read = deferred<Record<string, string>>();
		getAll.mockReturnValue(read.promise);
		const saved = press(result);
		type({ text: "Theirs" });
		await act(async () => {
			read.resolve(THEIRS);
			await saved;
		});
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.isDirty).toBe(false);
		// That conflict is over, so the next edit starts without its warning.
		type({ text: "Mine again" });
		expect(result.current.changedElsewhere).toBe(false);
	});

	it("ends a conflict for good when their value is typed", async () => {
		const { client, result, type, save } = await edited({ text: "Mine" });
		getAll.mockResolvedValue(THEIRS);
		act(() => void client.setQueryData(KEY, THEIRS));
		await waitFor(() => expect(result.current.changedElsewhere).toBe(true));
		type({ text: "Theirs" });
		type({ text: "Mine again" });
		expect(result.current.changedElsewhere).toBe(false);
		// So the next change over there is new, and Save has to say so first.
		getAll.mockResolvedValue({ ...OLD, branding_text: "Newest" });
		expect(await save()).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.changedElsewhere).toBe(true);
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine again" }]);
	});

	it("ends a conflict for good when a refresh brings the same value", async () => {
		const { client, result, type } = await edited({ text: "Mine" });
		for (const text of ["Theirs", "Mine"]) {
			act(() => void client.setQueryData(KEY, { ...OLD, branding_text: text }));
			await waitFor(() => expect(result.current.saved?.text).toBe(text));
		}
		type({ text: "Mine again" });
		expect(result.current.changedElsewhere).toBe(false);
	});

	it("keeps the old value typed back during a failed save that did arrive", async () => {
		const { client, result, type, save } = await edited({ text: "Mine" });
		const answer = deferred<unknown>();
		updateBulk.mockReturnValueOnce(answer.promise);
		const saved = press(result);
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		type({ text: "Old" });
		await act(async () => {
			answer.reject(new TypeError("Failed to fetch"));
			await saved;
		});
		const arrived = { ...OLD, branding_text: "Mine" };
		getAll.mockResolvedValue(arrived);
		act(() => void client.setQueryData(KEY, arrived));
		await waitFor(() => expect(result.current.saved?.text).toBe("Mine"));
		expect(result.current.state?.text).toBe("Old");
		expect(result.current.isDirty).toBe(true);
		expect(result.current.changedElsewhere).toBe(false);
		expect(await save()).toBe(true);
		expect(sent(1)).toEqual([{ key: "branding_text", value: "Old" }]);
	});

	it("stops the first Try again when the warning came up under the failure", async () => {
		const { client, result, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await save();
		getAll.mockResolvedValue(THEIRS);
		act(() => void client.setQueryData(KEY, THEIRS));
		await waitFor(() => expect(result.current.changedElsewhere).toBe(true));
		expect(result.current.saveError).not.toBeNull();
		updateBulk.mockClear();
		expect(await save()).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.saveError).toBeNull();
		expect(result.current.changedElsewhere).toBe(true);
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("sends with Try again when the warning was there before the save failed", async () => {
		const { result, save } = await edited({ text: "Mine" });
		getAll.mockResolvedValue(THEIRS);
		expect(await save()).toBe(false);
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		expect(result.current.saveError).not.toBeNull();
		expect(await save()).toBe(true);
		expect(sent(1)).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("shows a warning that an error count hid before the save sends", async () => {
		const validate = (s: Form): Record<string, string> => (s.link === "" ? { link: "Wrong" } : {});
		const { client, result, type, save } = await edited({ text: "Mine", link: "" }, { validate });
		expect(await save()).toBe(false);
		expect(result.current.errorCount).toBe(1);
		getAll.mockResolvedValue(THEIRS);
		act(() => void client.setQueryData(KEY, THEIRS));
		await waitFor(() => expect(result.current.changedElsewhere).toBe(true));
		// Fixed and saved in one go, as Enter in the field does.
		let saved: Promise<boolean> | undefined;
		await act(async () => {
			result.current.setState((s) => (s ? { ...s, link: OLD.branding_link } : s));
			saved = result.current.save();
			await saved;
		});
		expect(await saved).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		type({ text: "Mine" });
		expect(await save()).toBe(true);
	});

	it("keeps the warning of a field it did not send", async () => {
		const { client, result, type } = await edited({ text: "Mine" });
		const answer = deferred<unknown>();
		updateBulk.mockReturnValue(answer.promise);
		const saved = press(result);
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		type({ link: "https://mine.example" });
		const theirs = { ...OLD, branding_link: "https://theirs.example" };
		act(() => void client.setQueryData(KEY, theirs));
		getAll.mockResolvedValue({ ...theirs, branding_text: "Mine" });
		await act(async () => {
			answer.resolve({});
			await saved;
		});
		expect(await saved).toBe(true);
		expect(result.current.changedElsewhere).toBe(true);
	});

	it("sees someone else's edit in the first refresh after a save", async () => {
		const { result, type, save } = await edited({ text: "Mine" });
		const refresh = deferred<Record<string, string>>();
		updateBulk.mockImplementation(async () => {
			getAll.mockReturnValue(refresh.promise);
		});
		await save();
		type({ text: "Newer" });
		await act(async () => refresh.resolve(THEIRS));
		await waitFor(() => expect(result.current.saved?.text).toBe("Theirs"));
		expect(result.current.changedElsewhere).toBe(true);
	});

	it("stops the first save, says so, and sends with the next", async () => {
		const { result, save } = await edited({ text: "Mine" });
		getAll.mockResolvedValue(THEIRS);
		expect(await save()).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.changedElsewhere).toBe(true);
		expect(result.current.saveError).toBeNull();
		expect(result.current.state?.text).toBe("Mine");

		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
		expect(result.current.changedElsewhere).toBe(false);
	});

	describe("a newer change while an older warning is on screen", () => {
		const BOTH = [
			{ key: "branding_text", value: "Mine" },
			{ key: "branding_link", value: "https://mine.example" },
		];
		const NEWER = { ...THEIRS, branding_link: "https://theirs.example" };
		/** Both fields edited, and the warning for the text shown. */
		async function warned() {
			const hook = await edited({ text: "Mine", link: "https://mine.example" });
			getAll.mockResolvedValue(THEIRS);
			act(() => void hook.client.setQueryData(KEY, THEIRS));
			await waitFor(() => expect(hook.result.current.changedElsewhere).toBe(true));
			return hook;
		}

		it.each([
			["another field", NEWER],
			["the same field again", { ...THEIRS, branding_text: "Theirs again" }],
		])("stops the first save for %s, then sends both", async (_what, newer) => {
			const { result, save } = await warned();
			getAll.mockResolvedValue(newer);
			expect(await save()).toBe(false);
			expect(updateBulk).not.toHaveBeenCalled();
			expect(result.current).toMatchObject({ changedElsewhere: true, saveError: null });
			expect(await save()).toBe(true);
			expect(sent()).toEqual(BOTH);
		});

		it("stops the first Try again when it came during the save that failed", async () => {
			const { client, result, save } = await warned();
			const answer = deferred<unknown>();
			updateBulk.mockReturnValueOnce(answer.promise);
			const saved = press(result);
			await waitFor(() => expect(updateBulk).toHaveBeenCalled());
			getAll.mockResolvedValue(NEWER);
			act(() => void client.setQueryData(KEY, NEWER));
			await waitFor(() => expect(result.current.saved?.link).toBe(NEWER.branding_link));
			await act(async () => {
				answer.reject(new TypeError("Failed to fetch"));
				await saved;
			});
			expect(result.current.saveError).not.toBeNull();
			expect(await save()).toBe(false);
			expect(updateBulk).toHaveBeenCalledOnce();
			expect(await save()).toBe(true);
			expect(sent(1)).toEqual(BOTH);
		});

		it("does not count its own failed save that did arrive", async () => {
			const { type, save } = await warned();
			updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			expect(await save()).toBe(false);
			type({ text: "Second" });
			getAll.mockResolvedValue({ branding_text: "Mine", branding_link: "https://mine.example" });
			expect(await save()).toBe(true);
			expect(sent(1)).toEqual([{ key: "branding_text", value: "Second" }]);
		});
	});

	it("saves at once when only an untouched field changed there", async () => {
		const { result, save } = await edited({ link: "https://mine.example" });
		getAll.mockResolvedValue(THEIRS);
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_link", value: "https://mine.example" }]);
		expect(result.current.saved?.text).toBe("Theirs");
	});

	it("counts the same value on both sides as saved, with nothing to send", async () => {
		const { result, save } = await edited({ text: "Theirs" });
		getAll.mockResolvedValue(THEIRS);
		expect(await save()).toBe(true);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.isDirty).toBe(false);
	});

	it("says saved on Try again when a load already showed that the failed save arrived", async () => {
		const { client, result, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		await new Promise((resolve) => setTimeout(resolve, 5));
		getAll.mockResolvedValue({ ...OLD, branding_text: "Mine" });
		await act(() => client.refetchQueries({ queryKey: KEY }));
		await waitFor(() => expect(result.current.isDirty).toBe(false));
		expect(result.current.saveError?.text).toBe(OFFLINE);
		expect(await save()).toBe(true);
		expect(updateBulk).toHaveBeenCalledOnce();
		expect(toast.success).toHaveBeenCalledOnce();
		expect(result.current.saveError).toBeNull();
		// With no failure on the bar there is nothing to answer.
		expect(await save()).toBe(true);
		expect(toast.success).toHaveBeenCalledOnce();
	});

	it("does not take its own late-arriving save for someone else's", async () => {
		const { result, type, save } = await edited({ text: "First" });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		type({ text: "Second" });
		getAll.mockResolvedValue({ ...OLD, branding_text: "First" });
		expect(await save()).toBe(true);
		expect(result.current.changedElsewhere).toBe(false);
		expect(sent(1)).toEqual([{ key: "branding_text", value: "Second" }]);
	});

	it("asks about an old value that comes back in a field the failed save did not send", async () => {
		const { client, result, type, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		expect(await save()).toBe(false);
		act(() => void client.setQueryData(KEY, { ...OLD, branding_link: "https://new.example" }));
		await waitFor(() => expect(result.current.saved?.link).toBe("https://new.example"));
		type({ link: "https://mine.example" });
		getAll.mockResolvedValue(OLD);
		updateBulk.mockClear();
		expect(await save()).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.changedElsewhere).toBe(true);
		expect(await save()).toBe(true);
	});

	it("lets a field put back after a failed save follow the server once a load has answered", async () => {
		const { client, result, type, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await save();
		type({ text: "Old" });
		await new Promise((resolve) => setTimeout(resolve, 5));
		// The same answer as before: the failed save did not arrive.
		await act(async () => {
			await client.refetchQueries({ queryKey: KEY });
			await new Promise((resolve) => setTimeout(resolve, 5));
		});
		getAll.mockResolvedValue(THEIRS);
		await act(() => client.refetchQueries({ queryKey: KEY }));
		await waitFor(() => expect(result.current.state?.text).toBe("Theirs"));
		expect(result.current.changedElsewhere).toBe(false);
		expect(result.current.isDirty).toBe(false);
	});

	it("leaves secrets out: nobody can tell from a mask who changed it", async () => {
		const { result, save } = await edited({ text: "new key" });
		getAll.mockResolvedValue({ ...OLD, branding_text: SECRET_MASK });
		expect(await save()).toBe(true);
		expect(result.current.changedElsewhere).toBe(false);
		expect(sent()).toEqual([{ key: "branding_text", value: "new key" }]);
	});
});

describe("a part that is sent first", () => {
	/** Starts a two-part save and waits until its first part is on its way. */
	async function pressTwoPart(edit: Partial<Form>, extra?: Extra) {
		const hook = await edited(edit, extra);
		const answer = deferred<boolean>();
		const first = vi.fn(() => answer.promise);
		let saved: Promise<boolean> = Promise.resolve(false);
		act(() => {
			saved = hook.result.current.save({ first });
		});
		await waitFor(() => expect(first).toHaveBeenCalledOnce());
		/** The answer of the first part, then the result of the whole save. */
		const finish = async (isSaved: boolean) => {
			await act(async () => {
				answer.resolve(isSaved);
				await saved;
			});
			return saved;
		};
		return { ...hook, answer, first, saved, finish };
	}

	it("runs after the read and before the send, which has the values at the press", async () => {
		const { result, type, finish } = await pressTwoPart({ text: "Mine" });
		expect(getAll).toHaveBeenCalledTimes(2);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.isSaving).toBe(true);
		type({ text: "Later", link: "https://later.example" });
		expect(await finish(true)).toBe(true);
		expect(updateBulk).toHaveBeenCalledOnce();
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
		expect(result.current.state).toEqual({ text: "Later", link: "https://later.example" });
		expect(result.current.isDirty).toBe(true);
	});

	it("does not run with an invalid value, or after a failed read", async () => {
		const first = vi.fn(async () => true);
		const validate = (form: Form): Record<string, string> =>
			form.text === "" ? { text: "Enter a text" } : {};
		const { result, type } = await edited({ text: "" }, { validate });
		await act(async () => void (await result.current.save({ first })));
		expect(result.current.errorCount).toBe(1);
		type({ text: "Mine" });
		getAll.mockRejectedValue(new TypeError("Failed to fetch"));
		await act(async () => void (await result.current.save({ first })));
		expect(result.current.saveError?.text).toBe(OFFLINE);
		expect(first).not.toHaveBeenCalled();
		expect(updateBulk).not.toHaveBeenCalled();
	});

	it("does not run when a field also changed elsewhere, until the next save", async () => {
		const { result } = await edited({ text: "Mine" });
		getAll.mockResolvedValue({ ...OLD, branding_text: "Theirs" });
		const first = vi.fn(async () => true);
		const save = () => act(async () => void (await result.current.save({ first })));
		await save();
		expect(first).not.toHaveBeenCalled();
		expect(result.current.changedElsewhere).toBe(true);
		await save();
		expect(first).toHaveBeenCalledOnce();
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("sends nothing after it when it fails, and leaves the reason to its owner", async () => {
		const { result, finish, save } = await pressTwoPart({ text: "Mine" });
		expect(await finish(false)).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(getAll).toHaveBeenCalledTimes(2);
		expect(result.current).toMatchObject({ saveError: null, isSaving: false, isDirty: true });
		expect(result.current.state?.text).toBe("Mine");
		expect(await save()).toBe(true);
	});

	it.each(["a change", "nothing"])(
		"shows a failure when it throws, with %s to send",
		async (what) => {
			const { result } = await edited(what === "nothing" ? {} : { text: "Mine" });
			const first = () => Promise.reject(new TypeError("Failed to fetch"));
			let saved: boolean | undefined;
			await act(async () => {
				saved = await result.current.save({ first });
			});
			expect(saved).toBe(false);
			expect(result.current.saveError?.text).toBe(OFFLINE);
			expect(result.current.isSaving).toBe(false);
			expect(updateBulk).not.toHaveBeenCalled();
		},
	);

	it("stops when a field it would send changed elsewhere meanwhile, then sends", async () => {
		const { result, finish, save } = await pressTwoPart({ text: "Mine" });
		getAll.mockResolvedValue({ ...OLD, branding_text: "Theirs" });
		expect(await finish(true)).toBe(false);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current).toMatchObject({ changedElsewhere: true, saveError: null });
		expect(result.current.state?.text).toBe("Mine");
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("goes on when only a field it does not send changed elsewhere meanwhile", async () => {
		const { result, finish } = await pressTwoPart({ text: "Mine" });
		getAll.mockResolvedValue({ ...OLD, branding_link: "https://theirs.example" });
		expect(await finish(true)).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
		expect(result.current.state?.link).toBe("https://theirs.example");
	});

	it("stops for a change during it, also when an earlier one was already shown", async () => {
		const { client, result, type } = await edited({ text: "Mine", link: "https://mine.example" });
		const theirs = { ...OLD, branding_text: "Theirs" };
		getAll.mockResolvedValue(theirs);
		act(() => void client.setQueryData(KEY, theirs));
		await waitFor(() => expect(result.current.changedElsewhere).toBe(true));
		const save = (first: () => Promise<boolean>) =>
			act(async () => void (await result.current.save({ first })));
		await save(async () => {
			getAll.mockResolvedValue({ ...theirs, branding_link: "https://theirs.example" });
			return true;
		});
		expect(updateBulk).not.toHaveBeenCalled();
		// The change that was shown does not stop it, whatever is typed meanwhile.
		await save(async () => {
			type({ text: "Theirs" });
			return true;
		});
		expect(sent()).toEqual([
			{ key: "branding_text", value: "Mine" },
			{ key: "branding_link", value: "https://mine.example" },
		]);
	});

	it("ignores Discard and a second Save while it runs", async () => {
		const { result, saved, finish } = await pressTwoPart({ text: "Mine" });
		const other = vi.fn(async () => true);
		act(() => {
			result.current.discard();
			result.current.reset();
			expect(result.current.save({ first: other })).toBe(saved);
		});
		expect(result.current.state?.text).toBe("Mine");
		expect(toast.info).not.toHaveBeenCalled();
		expect(await finish(true)).toBe(true);
		expect(other).not.toHaveBeenCalled();
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("sends nothing after it when the page closed meanwhile", async () => {
		const { unmount, finish } = await pressTwoPart({ text: "Mine" });
		unmount();
		expect(await finish(true)).toBe(false);
		expect(getAll).toHaveBeenCalledTimes(2);
		expect(updateBulk).not.toHaveBeenCalled();
	});

	it("keeps what was typed when the settings fail after it, and saves without it next", async () => {
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		const { result, first, finish, save } = await pressTwoPart({ text: "Mine" });
		expect(await finish(true)).toBe(false);
		expect(result.current.saveError?.text).toBe(OFFLINE);
		expect(result.current.state?.text).toBe("Mine");
		expect(await save()).toBe(true);
		expect(first).toHaveBeenCalledOnce();
		expect(sent(1)).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("does not take time from the 30 seconds of the settings", async () => {
		const start = Date.now();
		const { finish } = await pressTwoPart({ text: "Mine" });
		const clock = vi.spyOn(Date, "now").mockReturnValue(start + 60_000);
		expect(await finish(true)).toBe(true);
		expect(context.current?.deadline).toBe(start + 90_000);
		clock.mockRestore();
	});

	it("runs when this form has nothing to send, and counts as saving", async () => {
		const { result, type, finish } = await pressTwoPart({});
		expect(result.current).toMatchObject({ isSaving: true, isDirty: true });
		type({ text: "Later" });
		expect(await finish(true)).toBe(true);
		expect(updateBulk).not.toHaveBeenCalled();
		expect(getAll).toHaveBeenCalledOnce();
		expect(result.current).toMatchObject({ isSaving: false, isDirty: true });
		expect(result.current.state?.text).toBe("Later");
	});
});

describe("discard", () => {
	const undo = () => {
		const options = toast.success.mock.calls.at(-1)?.[1];
		return options?.action as { label: string; onClick: () => void };
	};

	it("goes back to the saved values, and Undo restores them once", async () => {
		const { result, type } = await edited({ text: "Mine" });
		act(() => result.current.discard());
		expect(result.current.state?.text).toBe("Old");
		expect(words()).toEqual(["Changes discarded"]);
		expect(undo().label).toBe("Undo");
		act(() => undo().onClick());
		expect(result.current.state?.text).toBe("Mine");
		type({ text: "Newer" });
		act(() => undo().onClick());
		expect(result.current.state?.text).toBe("Newer");
	});

	it("warns when Undo brings an edit back over someone else's newer value", async () => {
		const THEIRS = { branding_text: "Theirs", branding_link: "https://theirs.example" };
		const { client, result, save } = await edited({ text: "Mine" });
		act(() => result.current.discard());
		getAll.mockResolvedValue(THEIRS);
		act(() => void client.setQueryData(KEY, THEIRS));
		await waitFor(() => expect(result.current.state?.text).toBe("Theirs"));
		act(() => undo().onClick());
		expect(result.current.state).toEqual({ text: "Mine", link: "https://theirs.example" });
		expect(result.current.changedElsewhere).toBe(true);
		// The bar has said so by now, so this is the second press of 4.14.
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
	});

	it("does not take a failed save that did arrive for someone else's after Undo", async () => {
		const { client, result, type, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await save();
		type({ text: "Newer" });
		act(() => result.current.discard());
		act(() => void client.setQueryData(KEY, { ...OLD, branding_text: "Mine" }));
		await waitFor(() => expect(result.current.saved?.text).toBe("Mine"));
		act(() => undo().onClick());
		expect(result.current.state?.text).toBe("Newer");
		expect(result.current.changedElsewhere).toBe(false);
	});

	it("takes the Undo toast away on the next edit, on save and on unmount", async () => {
		const { result, type, unmount, save } = await edited({ text: "Mine" });
		act(() => result.current.discard());
		type({ text: "Newer" });
		expect(toast.dismiss).toHaveBeenCalledTimes(1);
		act(() => result.current.discard());
		await save();
		expect(toast.dismiss).toHaveBeenCalledTimes(2);
		type({ text: "Again" });
		act(() => result.current.discard());
		unmount();
		expect(toast.dismiss).toHaveBeenCalledTimes(3);
	});

	it("clears the failure and the errors", async () => {
		const { result, save } = await edited({ text: "Mine" });
		updateBulk.mockRejectedValue(new Error("x"));
		await save();
		act(() => result.current.discard());
		expect(result.current.saveError).toBeNull();
	});

	it("clears a failure that is all that is left, without a toast", async () => {
		const { result, type } = await edited({ text: "Mine" });
		const answer = deferred<unknown>();
		updateBulk.mockReturnValue(answer.promise);
		const saved = press(result);
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		type({ text: "Old" });
		await act(async () => {
			answer.reject(new Error("x"));
			await saved;
		});
		act(() => result.current.discard());
		expect(result.current.saveError).toBeNull();
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("reset does the same without a word", async () => {
		const { result } = await edited({ text: "Mine" });
		act(() => result.current.reset());
		expect(result.current.isDirty).toBe(false);
		expect(toast.success).not.toHaveBeenCalled();
	});
});

it("reads out no count while typing or on a blur, only after a Save", async () => {
	const said: string[] = [];
	const validate = (s: Form): Record<string, string> => ({
		...(s.text === "bad" && { text: "Wrong text" }),
		...(s.link === "bad" && { link: "Wrong link" }),
	});
	function Page() {
		const form = useSettingsForm<Form>({ parse, serialize, validate });
		const set = (next: Partial<Form>) => form.setState((s) => (s ? { ...s, ...next } : s));
		if (!form.state) return null;
		return (
			<>
				<input aria-label="Text" onChange={(e) => set({ text: e.target.value })} />
				<input
					aria-label="Link"
					onChange={(e) => set({ link: e.target.value })}
					onBlur={() => form.touch("link", "Link")}
				/>
				<StickySaveBar
					isDirty={form.isDirty}
					isSaving={form.isSaving}
					onSave={form.save}
					onDiscard={form.discard}
					errorCount={form.errorCount}
					announce={form.blurError}
				/>
			</>
		);
	}
	getAll.mockResolvedValue(OLD);
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>,
	);
	await screen.findByLabelText("Text");
	const type = (name: string, value: string) =>
		fireEvent.change(screen.getByLabelText(name), { target: { value } });
	type("Text", "bad");
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
	});
	const status = screen.getByRole("status");
	expect(status.textContent).toBe("1 field needs fixing");
	type("Text", "good");
	expect(status.textContent).toBe("");
	type("Text", "bad");
	expect(status.textContent).toBe("");
	type("Text", "good");
	type("Link", "bad");
	// Every text the region held, also one that was replaced at once.
	const watcher = new MutationObserver((records) => {
		for (const { type: kind, oldValue, addedNodes } of records) {
			if (kind === "characterData") said.push(oldValue ?? "");
			for (const node of addedNodes) said.push(node.textContent ?? "");
		}
	});
	watcher.observe(status, {
		childList: true,
		characterData: true,
		characterDataOldValue: true,
		subtree: true,
	});
	await act(async () => {
		fireEvent.blur(screen.getByLabelText("Link"));
	});
	watcher.disconnect();
	expect(said).toEqual(["Link: Wrong link"]);
	expect(screen.queryByRole("button", { name: "1 field needs fixing" })).toBeNull();
});

describe("a secret after a save", () => {
	type Keyed = { apiKey: string; from: string };
	const secretForm = {
		parse: (d: Record<string, string>): Keyed => ({
			apiKey: d.email_api_key ?? "",
			from: d.email_from ?? "",
		}),
		serialize: (f: Keyed) => [
			{ key: "email_api_key" as const, value: f.apiKey },
			{ key: "email_from" as const, value: f.from },
		],
	};
	const masked = async () => ({ email_api_key: SECRET_MASK, email_from: "a@example.com" });
	const load = async () => {
		getAll.mockImplementation(masked);
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const hook = renderHook(() => useSettingsForm<Keyed>(secretForm), {
			wrapper: ({ children }) => (
				<QueryClientProvider client={client}>{children}</QueryClientProvider>
			),
		});
		await waitFor(() => expect(hook.result.current.state).not.toBeNull());
		const type = (next: Partial<Keyed>) =>
			act(() => hook.result.current.setState((s) => (s ? { ...s, ...next } : s)));
		/** What the finished requests still hold. */
		const kept = () =>
			JSON.stringify(
				client
					.getMutationCache()
					.getAll()
					.map((mutation) => mutation.state),
			);
		return { ...hook, client, type, kept };
	};

	it.each(["the same answer", "a failed refresh"])(
		"is the mask again at once (%s)",
		async (kind) => {
			updateBulk.mockImplementation(async () => {
				if (kind === "a failed refresh") getAll.mockRejectedValue(new Error("network"));
			});
			const { result, type, kept } = await load();
			type({ apiKey: "re_new" });
			await act(() => result.current.save());
			expect(result.current.state).toEqual({ apiKey: SECRET_MASK, from: "a@example.com" });
			expect(result.current.saved).toEqual({ apiKey: SECRET_MASK, from: "a@example.com" });
			expect(result.current.isDirty).toBe(false);
			await waitFor(() => expect(kept()).not.toContain("re_new"));
		},
	);

	it("is only in the form after a failed save", async () => {
		updateBulk.mockRejectedValue(new TypeError("Failed to fetch"));
		const { result, type, kept } = await load();
		type({ apiKey: "re_new" });
		await act(() => result.current.save());
		expect(result.current.state?.apiKey).toBe("re_new");
		await waitFor(() => expect(kept()).not.toContain("re_new"));
	});

	it("keeps a newer key that was typed during the save, unsaved", async () => {
		const answer = deferred<unknown>();
		updateBulk.mockReturnValue(answer.promise);
		const { result, type } = await load();
		type({ apiKey: "re_new" });
		let saved: Promise<boolean> | undefined;
		act(() => {
			saved = result.current.save();
		});
		await waitFor(() => expect(updateBulk).toHaveBeenCalled());
		type({ apiKey: "re_newer" });
		await act(async () => {
			answer.resolve({});
			await saved;
		});
		expect(result.current.state?.apiKey).toBe("re_newer");
		expect(result.current.saved?.apiKey).toBe(SECRET_MASK);
		expect(result.current.isDirty).toBe(true);
		expect(result.current.changedElsewhere).toBe(false);
	});

	it.each(["at the save", "at a refresh before it"])(
		"warns when another tab puts back the value that was saved with the key (seen %s)",
		async (seen) => {
			const { client, result, type } = await load();
			const answer = (email_from: string) =>
				getAll.mockImplementation(async () => ({ email_api_key: SECRET_MASK, email_from }));
			const refetch = () => act(() => client.refetchQueries({ queryKey: KEY }));
			const save = async () => {
				let saved: boolean | undefined;
				await act(async () => {
					saved = await result.current.save();
				});
				return saved;
			};
			updateBulk.mockImplementationOnce(async () => {
				answer("b@example.com");
			});
			type({ apiKey: "re_new", from: "b@example.com" });
			expect(await save()).toBe(true);
			await refetch();
			expect(result.current.isDirty).toBe(false);
			updateBulk.mockClear();

			type({ from: "c@example.com" });
			answer("a@example.com");
			if (seen === "at a refresh before it") {
				await refetch();
				await waitFor(() => expect(result.current.changedElsewhere).toBe(true));
			} else {
				expect(await save()).toBe(false);
				expect(result.current.changedElsewhere).toBe(true);
			}
			expect(updateBulk).not.toHaveBeenCalled();
			expect(await save()).toBe(true);
			expect(sent()).toEqual([{ key: "email_from", value: "c@example.com" }]);
		},
	);

	it("still warns after Undo when the refresh of the save came in between", async () => {
		const { result, type } = await load();
		const refresh = deferred<Record<string, string>>();
		updateBulk.mockImplementationOnce(async () => {
			getAll.mockReturnValue(refresh.promise);
		});
		type({ apiKey: "re_new", from: "b@example.com" });
		await act(() => result.current.save());
		type({ from: "c@example.com" });
		act(() => result.current.discard());
		await act(async () =>
			refresh.resolve({ email_api_key: SECRET_MASK, email_from: "b@example.com" }),
		);
		act(() => toast.success.mock.calls.at(-1)?.[1]?.action.onClick());
		expect(result.current.state?.from).toBe("c@example.com");

		// Another tab puts the old value back.
		getAll.mockImplementation(masked);
		updateBulk.mockClear();
		await act(() => result.current.save());
		expect(updateBulk).not.toHaveBeenCalled();
		expect(result.current.changedElsewhere).toBe(true);
	});

	it("does not warn when the refresh after the save still has the old value", async () => {
		const { result, type } = await load();
		const refresh = deferred<Record<string, string>>();
		updateBulk.mockImplementationOnce(async () => {
			getAll.mockReturnValue(refresh.promise);
		});
		type({ apiKey: "re_new", from: "b@example.com" });
		await act(() => result.current.save());
		type({ from: "c@example.com" });
		await act(async () => refresh.resolve(await masked()));
		await waitFor(() => expect(result.current.saved?.from).toBe("a@example.com"));
		expect(result.current.state?.from).toBe("c@example.com");
		expect(result.current.changedElsewhere).toBe(false);
	});
});

describe("heldBack", () => {
	const heldBack = (s: Form): (keyof Form)[] => (s.link.includes("bad") ? ["link"] : []);
	const validate = (s: Form): Record<string, string> =>
		s.link.includes("bad") ? { link: "Wrong" } : {};

	it("sends the rest and keeps the held text unsaved, also after a new load", async () => {
		const { client, result, save } = await edited(
			{ text: "Mine", link: "bad" },
			{ heldBack, validate },
		);
		const after = { ...OLD, branding_text: "Mine" };
		updateBulk.mockImplementation(async () => {
			getAll.mockResolvedValue(after);
		});
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_text", value: "Mine" }]);
		await act(async () => {
			await client.refetchQueries({ queryKey: KEY });
		});
		expect(result.current.state?.link).toBe("bad");
		expect(result.current.isDirty).toBe(true);
		expect(result.current.saved).toEqual({ text: "Mine", link: OLD.branding_link });
		act(() => result.current.discard());
		expect(result.current.state).toEqual({ text: "Mine", link: OLD.branding_link });
	});

	it("sends nothing and says nothing when only held fields changed", async () => {
		const { result, type, save } = await edited({ link: "bad" }, { heldBack, validate });
		getAll.mockClear();
		expect(await save()).toBe(true);
		expect(getAll).not.toHaveBeenCalled();
		expect(updateBulk).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(result.current.isDirty).toBe(true);
		// No longer held: the next save sends it.
		type({ link: "https://good.example" });
		expect(await save()).toBe(true);
		expect(sent()).toEqual([{ key: "branding_link", value: "https://good.example" }]);
	});
});

describe("saved", () => {
	it("moves as soon as a save works, and not when it fails", async () => {
		const { result, save, type } = await edited({ text: "Mine" });
		expect(result.current.saved?.text).toBe("Old");
		updateBulk.mockRejectedValueOnce(new Error("x"));
		await save();
		expect(result.current.saved?.text).toBe("Old");
		await save();
		expect(result.current.saved?.text).toBe("Mine");
		type({ text: "Later" });
		expect(result.current.saved?.text).toBe("Mine");
	});
});

describe("the toast for the legal texts", () => {
	type Legal = { tos: string; pp: string };
	const parseLegal = (d: Record<string, string>): Legal => ({
		tos: d.branding_tos_text ?? "",
		pp: d.branding_pp_text ?? "",
	});
	const serializeLegal = (f: Legal) => [
		{ key: "branding_tos_mode" as const, value: "text" },
		{ key: "branding_tos_text" as const, value: f.tos },
		{ key: "branding_pp_mode" as const, value: "url" },
		{ key: "branding_pp_text" as const, value: f.pp },
	];

	it.each([
		[{ tos: "New terms" }, "Changes saved. The sign-in page is updated."],
		[{ pp: "Not in use" }, "Changes saved"],
	])("after saving %j in static mode", async (edit, text) => {
		publication.mockResolvedValue({ mode: "static", available: true });
		getAll.mockResolvedValue({ branding_tos_mode: "text", branding_pp_mode: "url" });
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const { result } = renderHook(
			() => useSettingsForm<Legal>({ parse: parseLegal, serialize: serializeLegal }),
			{
				wrapper: ({ children }) => (
					<QueryClientProvider client={client}>{children}</QueryClientProvider>
				),
			},
		);
		await waitFor(() => expect(result.current.state).not.toBeNull());
		act(() => result.current.setState((s) => (s ? { ...s, ...edit } : s)));
		await act(() => result.current.save());
		expect(words()).toEqual([text]);
	});
});
