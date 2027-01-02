import "@testing-library/jest-dom/vitest";
import { NIGHTLY_COPY_DAYS } from "@linkden/validators/retention";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ status: vi.fn(), zone: vi.fn() }));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		backup: {
			nightlyStatus: {
				queryOptions: (_input: undefined, options: object) => ({
					queryKey: ["nightly"],
					queryFn: api.status,
					...options,
				}),
			},
		},
		settings: {
			get: { queryOptions: () => ({ queryKey: ["timezone"], queryFn: api.zone }) },
		},
	},
}));

import { copySize, copyTime, NightlyCopy } from "../nightly-copy";

const NOW = new Date("2026-12-22T18:00:00Z"); // noon in Chicago
const COPY = {
	at: "2026-12-21T03:00:00Z",
	bytes: 211_600,
	key: "nightly/2026-12-21T03-00-00Z.sql",
};
const BASE = {
	state: "ok",
	lastCopy: null as typeof COPY | null,
	lastRunAt: "2026-12-22T03:00:00Z",
	missedAt: null as string | null,
	nextRunAt: "2026-12-23T03:00:00Z" as string | null,
};
const CHECK = /self-hosting\/troubleshooting#nightly-copy-failed$/;
const LEAVES_OUT =
	"To save part of your site now, choose Download backup. It leaves out your account, saved keys and image files.";
const HELP =
	"A nightly copy has the whole database: your account, blocks, settings, messages and saved keys. Images aren't in it. You restore it from Cloudflare, not from this page.";

let client: QueryClient;
function show() {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={client}>
			<NightlyCopy />
		</QueryClientProvider>,
	);
}
const text = () => document.body.textContent?.replace(/\s+/g, " ") ?? "";
const link = (name: RegExp) => screen.queryByRole("link", { name })?.getAttribute("href") ?? null;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"], now: NOW });
	api.status.mockReset();
	api.zone.mockReset().mockResolvedValue({ value: "America/Chicago" });
});
afterEach(() => {
	cleanup();
	client?.clear();
	vi.useRealTimers();
	focusManager.setFocused(undefined);
});

describe("copyTime", () => {
	const zone = "America/Chicago";
	it.each([
		["2026-12-23T03:00:00Z", "today at 9:00 PM"],
		["2026-12-22T03:00:00Z", "yesterday at 9:00 PM"],
		["2026-12-24T03:00:00Z", "tomorrow at 9:00 PM"],
	])("says %s as %s, inside a sentence too", (iso, words) => {
		expect(copyTime(iso, NOW, zone)).toBe(words);
		expect(copyTime(iso, NOW, zone, { inSentence: true })).toBe(words);
	});

	it("gives other days a date, with 'on' only inside a sentence", () => {
		expect(copyTime("2026-12-21T03:00:00Z", NOW, zone)).toBe("December 20 at 9:00 PM");
		expect(copyTime("2026-12-21T03:00:00Z", NOW, zone, { inSentence: true })).toBe(
			"on December 20 at 9:00 PM",
		);
	});

	it("writes the time in English, whatever language the browser has", () => {
		const write = vi.spyOn(Date.prototype, "toLocaleTimeString");
		copyTime("2026-12-23T03:00:00Z", NOW, zone);
		expect(write.mock.calls.map(([locale]) => locale)).toEqual(["en-US"]);
		write.mockRestore();
	});

	it("counts days in the zone, also on the short day when the clocks change", () => {
		const afterChange = new Date("2026-03-09T05:30:00Z"); // 00:30 on Monday, March 9
		expect(copyTime("2026-03-08T12:00:00Z", afterChange, zone)).toBe("yesterday at 7:00 AM");
	});

	it("still answers for a zone the browser doesn't know", () => {
		expect(copyTime("2026-12-22T18:00:00Z", NOW, "Mars/Base")).toMatch(/^today at /);
	});
});

it.each([
	[1, "1 KB"],
	[211_600, "212 KB"],
	[999_999, "1 MB"],
	[1_400_000, "1.4 MB"],
])("copySize(%i) is %s", (bytes, words) => {
	expect(copySize(bytes)).toBe(words);
});

describe("NightlyCopy", () => {
	it("lets the last copy speak for itself when all is well", async () => {
		api.status.mockResolvedValue({ ...BASE, lastCopy: COPY });
		show();
		await screen.findByText("Last copy: December 20 at 9:00 PM, 212 KB.");
		// The file name keeps the UTC date, a day after the time beside it.
		expect(text()).toContain(`File name: ${COPY.key}`);
		expect(text()).toContain(
			`Cloudflare deletes each copy about ${NIGHTLY_COPY_DAYS} days after it's made.`,
		);
		expect(link(/What to check/)).toBeNull();
		expect(text()).not.toMatch(/failed|due|wasn't/);
	});

	it.each([
		[
			"waiting",
			{ lastRunAt: null },
			"No nightly copy to show yet. The next one is due today at 9:00 PM.",
		],
		["running", {}, "LinkDen is making a copy now."],
		[
			"off",
			{ lastRunAt: null, nextRunAt: null },
			"Nightly copies are off. Deploy LinkDen again to connect the storage.",
		],
	])("says %s in plain text", async (state, extra, words) => {
		api.status.mockResolvedValue({ ...BASE, state, ...extra });
		show();
		await waitFor(() => expect(text()).toContain(words));
		expect(document.querySelector('[data-slot="alert"]')).toBeNull();
		if (state === "off") expect(link(/What to check/)).toMatch(CHECK);
		else expect(link(/What to check/)).toBeNull();
	});

	it("says nothing about the run before while one is running", async () => {
		api.status.mockResolvedValue({ ...BASE, state: "running", lastCopy: COPY });
		show();
		await screen.findByText("Last copy: December 20 at 9:00 PM, 212 KB.");
		expect(text()).toBe(
			`Nightly copyLinkDen is making a copy now.Last copy: December 20 at 9:00 PM, 212 KB.File name: ${COPY.key}${HELP}How to restore a copy (opens in new tab)`,
		);
	});

	const WARNINGS = [
		{
			state: "failed",
			title: "The last nightly copy failed",
			words:
				"LinkDen tried yesterday at 9:00 PM and couldn't finish. The next try is today at 9:00 PM.",
		},
		{
			state: "missed",
			title: "The last nightly copy wasn't made",
			words:
				"It was due yesterday at 9:00 PM, and nothing shows that it started. The next one is due today at 9:00 PM.",
		},
		{
			state: "gone",
			title: "Couldn't find the last nightly copy",
			words:
				"LinkDen made it yesterday at 9:00 PM, but the file is missing or has changed. The next one is due today at 9:00 PM.",
		},
		{
			state: "too-large",
			title: "The database is too large for a nightly copy",
			words:
				"LinkDen didn't make a copy yesterday at 9:00 PM. Messages and saved copies of published versions count toward the limit. The guide shows how to make a full copy yourself and how to get back under the limit.",
		},
	];
	describe.each(WARNINGS)("$state", ({ state, title, words }) => {
		it.each([[COPY], [null]])("warns, with last copy %j", async (lastCopy) => {
			api.status.mockResolvedValue({
				...BASE,
				state,
				lastCopy,
				missedAt: state === "missed" ? "2026-12-22T03:00:00Z" : null,
			});
			show();
			const alert = (await screen.findByText(title)).closest('[data-slot="alert"]');
			await waitFor(() => expect(text()).toContain(words));
			expect(alert).not.toHaveAttribute("role");
			expect(alert?.textContent).toContain(LEAVES_OUT);
			if (lastCopy) {
				expect(alert?.textContent).toContain(
					"Your last copy is still in Cloudflare. Its details are below.",
				);
				expect(text()).toContain("Last copy: December 20 at 9:00 PM, 212 KB.");
				expect(text()).toContain(`File name: ${COPY.key}`);
			} else {
				expect(alert?.textContent).toContain(
					"LinkDen has no record of an earlier copy, but the backup bucket in Cloudflare may still have one.",
				);
				expect(text()).not.toContain("Last copy:");
			}
			if (state === "too-large") {
				expect(link(/Make a full copy yourself/)).toMatch(/nightly-copies#copy-by-hand$/);
				expect(link(/What to check/)).toBeNull();
			} else expect(link(/What to check/)).toMatch(CHECK);
			expect(text()).not.toMatch(/there is no (earlier )?copy|Worker|Cron/i);
		});
	});

	it("always shows the help and the way to restore, also while loading", async () => {
		api.status.mockReturnValue(new Promise(() => {}));
		show();
		expect(text()).toContain(HELP);
		expect(text()).not.toMatch(/every day|daily/i);
		const restore = screen.getByRole("link", { name: /How to restore a copy/ });
		expect(restore).toHaveAttribute(
			"href",
			"https://mrdemonwolf.github.io/linkden/docs/self-hosting/nightly-copies#restore-a-nightly-copy",
		);
		expect(restore).toHaveAttribute("target", "_blank");
	});

	it("tries again after a failed call, keeps the focus and says the answer once", async () => {
		api.status.mockRejectedValue(new Error("bucket"));
		show();
		const again = await screen.findByRole("button", { name: "Try again" });
		expect(text()).toContain("Couldn't check the nightly copy.");
		expect(link(/What to check/)).toMatch(CHECK);
		expect(link(/How to restore a copy/)).toMatch(/#restore-a-nightly-copy$/);

		let answer = (_: unknown) => {};
		api.status.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		again.focus();
		fireEvent.click(again);
		await waitFor(() => expect(again).toHaveAttribute("aria-busy", "true"));
		expect(again).toHaveFocus();
		expect(screen.getByRole("status")).toBeEmptyDOMElement();

		await act(async () => answer({ ...BASE, lastCopy: COPY }));
		expect(await screen.findByRole("status")).toHaveTextContent(
			/^Last copy: December 20 at 9:00 PM, 212 KB\.$/,
		);
		await waitFor(() => expect(screen.getByRole("heading")).toHaveFocus());
		expect(api.status).toHaveBeenCalledTimes(2);
	});

	it("says a second failure too, and leaves the focus on the button", async () => {
		api.status.mockRejectedValue(new Error("bucket"));
		show();
		const again = await screen.findByRole("button", { name: "Try again" });
		again.focus();
		fireEvent.click(again);
		await waitFor(() =>
			expect(screen.getByRole("status")).toHaveTextContent("Couldn't check the nightly copy."),
		);
		expect(again).toHaveFocus();
	});

	it("shows a missed night on a page that stayed open, without announcing it", async () => {
		api.status.mockResolvedValueOnce({ ...BASE, lastCopy: COPY });
		show();
		await screen.findByText(/^Last copy:/);
		api.status.mockResolvedValue({
			...BASE,
			state: "missed",
			lastCopy: COPY,
			missedAt: "2026-12-22T03:00:00Z",
		});
		act(() => focusManager.setFocused(false));
		act(() => focusManager.setFocused(true));
		await screen.findByText("The last nightly copy wasn't made");
		expect(screen.getByRole("status")).toBeEmptyDOMElement();
	});

	it("says when a later check fails, and never passes the old answer off as new", async () => {
		api.status.mockResolvedValueOnce({ ...BASE, state: "running", lastCopy: COPY });
		show();
		await screen.findByText("LinkDen is making a copy now.");
		api.status.mockRejectedValue(new Error("bucket"));
		vi.setSystemTime(new Date("2026-12-23T18:00:00Z"));
		act(() => focusManager.setFocused(false));
		act(() => focusManager.setFocused(true));
		await screen.findByText("Couldn't check the nightly copy. Last checked yesterday at 12:00 PM.");
		expect(text()).toContain("LinkDen was making a copy at the last check.");
		expect(text()).not.toContain("LinkDen is making a copy now.");
		const again = screen.getByRole("button", { name: "Try again" });
		again.focus();
		fireEvent.click(again);
		await waitFor(() =>
			expect(screen.getByRole("status")).toHaveTextContent(/^Couldn't check the nightly copy\.$/),
		);
		expect(again).toHaveFocus();

		api.status.mockResolvedValue({ ...BASE, lastCopy: COPY });
		fireEvent.click(again);
		await waitFor(() => expect(screen.queryByText(/Couldn't check/)).toBeNull());
		await waitFor(() => expect(screen.getByRole("heading")).toHaveFocus());
	});

	it.each([
		["waiting", "No nightly copy to show yet. The next one was due yesterday at 9:00 PM."],
		["failed", "couldn't finish. The next try was due yesterday at 9:00 PM."],
		["missed", "nothing shows that it started. The next one was due yesterday at 9:00 PM."],
		["gone", "has changed. The next one was due yesterday at 9:00 PM."],
		[
			"off",
			"Nightly copies were off at the last check. If they still are, deploy LinkDen again to connect the storage.",
		],
	])("says only what the last check found once checks fail (%s)", async (state, words) => {
		const lastCopy = state === "waiting" || state === "off" ? null : COPY;
		const missedAt = state === "missed" ? "2026-12-22T03:00:00Z" : null;
		api.status.mockResolvedValueOnce({ ...BASE, state, lastCopy, missedAt });
		show();
		const now =
			state === "off"
				? "Nightly copies are off. Deploy LinkDen again to connect the storage."
				: "today at 9:00 PM";
		await waitFor(() => expect(text()).toContain(now));
		api.status.mockRejectedValue(new Error("bucket"));
		vi.setSystemTime(new Date("2026-12-23T18:00:00Z"));
		act(() => focusManager.setFocused(false));
		act(() => focusManager.setFocused(true));
		await waitFor(() => expect(text()).toContain(words));
		expect(text()).not.toContain(now);
		if (!lastCopy) return;
		expect(text()).toContain(
			"Your last copy was still in Cloudflare at the last check. Its details are below.",
		);
		expect(text()).not.toContain("is still in Cloudflare");
	});

	it("asks again every minute while a copy is running, else every 15 minutes", async () => {
		api.status.mockResolvedValue({ ...BASE, state: "running" });
		show();
		await screen.findByText("LinkDen is making a copy now.");
		const query = client.getQueryCache().find({ queryKey: ["nightly"] });
		const options = query?.observers[0]?.options as unknown as {
			refetchInterval: (q: unknown) => number;
		};
		const interval = options.refetchInterval;
		expect(interval(query)).toBe(60_000);
		expect(interval({ state: { data: { state: "ok" } } })).toBe(900_000);
	});
});
