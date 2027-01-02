import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const route = vi.hoisted(() => ({ pathname: "/admin/design" }));
const auth = vi.hoisted(() => ({ useSession: vi.fn(), signOut: vi.fn(), getSession: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
const api = vi.hoisted(() => ({ settings: vi.fn(), unread: 0 }));
const tooltips = vi.hoisted(() => ({ providers: [] as unknown[] }));
const keyboard = vi.hoisted(() => ({ hook: vi.fn() }));

vi.mock("next/navigation", () => ({
	usePathname: () => route.pathname,
	useRouter: () => router,
}));
vi.mock("@/lib/auth-client", () => ({ authClient: auth }));
vi.mock("@/hooks/use-keyboard-inset", () => ({ useKeyboardInset: keyboard.hook }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@linkden/env/web", () => ({
	env: {
		NEXT_PUBLIC_SERVER_URL: "http://localhost:3000",
		NEXT_PUBLIC_SITE_URL: "http://localhost:3001",
	},
}));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		forms: {
			unreadCount: {
				queryOptions: () => ({
					queryKey: ["unread"],
					queryFn: async () => ({ count: api.unread }),
				}),
			},
		},
		public: {
			getPage: { queryOptions: () => ({ queryKey: ["page"], queryFn: async () => null }) },
		},
		settings: {
			getAll: { queryOptions: () => ({ queryKey: ["settings"], queryFn: api.settings }) },
		},
	},
}));
vi.mock("@/components/ui/tooltip", async (original) => {
	const actual = await original<typeof import("@/components/ui/tooltip")>();
	return {
		...actual,
		TooltipProvider: (props: React.ComponentProps<typeof actual.TooltipProvider>) => {
			tooltips.providers.push([props.delay, props.closeDelay]);
			return <div data-testid="tooltip-provider">{actual.TooltipProvider(props)}</div>;
		},
	};
});
vi.mock("@/components/admin/state-pill", () => ({ StatePill: () => <i data-testid="pill" /> }));
vi.mock("@/components/admin/preview-column", () => ({ PreviewColumn: () => null }));
vi.mock("@/components/admin/page-preview", () => ({ PagePreview: () => <p>the page</p> }));

import { usePreviewSlot } from "@/components/admin/preview-slot";
import { reportSignedOut, SESSION_RETRY_DELAYS_MS } from "@/hooks/use-admin-session";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { AdminShell } from "../admin-shell";

const USER = { name: "Rowan Ellis", email: "rowan@example.com" };
type User = typeof USER & { image?: string };
type Answer = { data?: { user: User } | null; error?: { status?: number } | null };
const SIGNED_IN: Answer = { data: { user: USER } };

/** Mirrors Better Auth's session store: `data` and `error` settle together, a failure keeps `data`. */
function mockSession(answers: Answer[]) {
	const next = () => answers.shift() ?? { error: { status: 503 } };
	const settle = ({ data = null, error = null }: Answer) => ({ data, error, isPending: false });
	let session = settle(next());
	const listeners = new Set<() => void>();
	const set = (value: typeof session) => {
		session = value;
		for (const listener of listeners) listener();
	};
	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	};
	const refetch = vi.fn(async () => {
		set({ ...session, isPending: true, error: null });
		await Promise.resolve();
		set(settle(next()));
	});
	auth.useSession.mockImplementation(() => ({
		...useSyncExternalStore(subscribe, () => session),
		refetch,
	}));
	auth.getSession.mockImplementation(async () => ({ data: session.data, error: null }));
	return Object.assign(refetch, { end: () => set(settle({ data: null })) });
}

function setWidth(width: number) {
	vi.stubGlobal("matchMedia", (query: string) => {
		const min = /min-width: (\d+)px/.exec(query);
		const max = /max-width: (\d+)px/.exec(query);
		return {
			matches: min ? width >= Number(min[1]) : max ? width <= Number(max[1]) : false,
			media: query,
			addEventListener: () => {},
			removeEventListener: () => {},
		};
	});
}

let setDirty: (dirty: boolean) => void = () => {};
function Page({ dirty = false }: { dirty?: boolean }) {
	const [isDirty, set] = useState(dirty);
	setDirty = set;
	useUnsavedChanges(isDirty);
	return (
		<>
			<h1>Theme</h1>
			<input aria-label="Name" />
		</>
	);
}
function PageWithPreview({ size }: { size?: "wide" }) {
	usePreviewSlot({ preview: <p>a pass</p>, size });
	return <h1>Wallet pass</h1>;
}

const newClient = () =>
	new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
function renderShell({
	dirty = false,
	client = newClient(),
	page = <Page dirty={dirty} />,
}: {
	dirty?: boolean;
	client?: QueryClient;
	page?: React.ReactNode;
} = {}) {
	const ui = () => (
		<QueryClientProvider client={client}>
			<AdminShell>{page}</AdminShell>
		</QueryClientProvider>
	);
	const view = render(ui());
	return { ...view, again: () => view.rerender(ui()) };
}
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const settled = () => act(async () => {});
const accountButtons = () => screen.getAllByRole("button", { name: /account menu$/ });
const sidebar = () => document.querySelector<HTMLElement>('[data-slot="sidebar-inner"]')!;
const headerBar = () => document.querySelector<HTMLElement>("header.sticky")!;

beforeEach(() => {
	vi.clearAllMocks();
	route.pathname = "/admin/design";
	api.settings.mockReset().mockResolvedValue({});
	api.unread = 0;
	tooltips.providers.length = 0;
	setWidth(1440);
	window.history.replaceState(null, "", "/admin/design");
});
afterEach(async () => {
	cleanup();
	route.pathname = "/admin/design";
	// The hook keeps "the session ended" for the whole tab: sign in again for the next test.
	mockSession([SIGNED_IN, SIGNED_IN]);
	vi.useRealTimers();
	const { unmount } = renderShell();
	await waitFor(() => expect(screen.queryByText(/signed out/)).toBeNull());
	await waitFor(() => expect(accountButtons().length).toBeGreaterThan(0));
	unmount();
	vi.unstubAllGlobals();
	// biome-ignore lint/suspicious/noDocumentCookie: test fixture reset
	document.cookie = "sidebar_state=; path=/; max-age=0";
});

describe("admin session gate", () => {
	it.each([{ status: 429 }, { status: 503 }, {}])(
		"retries a failed session request (%o) and keeps the admin on the page",
		async (error) => {
			vi.useFakeTimers();
			mockSession([{ error }, SIGNED_IN]);
			renderShell();
			await advance(150);
			expect(screen.getByText("Loading the editor…").getAttribute("role")).toBe("status");
			// With large text the placeholder is wider than a phone, so it is capped.
			expect(document.querySelector("main .w-64")?.classList).toContain("max-w-full");
			await advance(SESSION_RETRY_DELAYS_MS[0] - 150);
			expect(screen.getByRole("heading", { name: "Theme" })).toBeTruthy();
			expect(router.replace).not.toHaveBeenCalled();
		},
	);

	it("shows nothing private while the session is checked", async () => {
		mockSession([{ error: { status: 503 } }]);
		const client = newClient();
		client.setQueryData(["settings"], {
			branding_site_name: "Den of Rowan",
			avatar_url: "/me.png",
		});
		renderShell({ client });
		// Only the way past the header, which is the first thing that takes focus.
		const [skip, ...otherLinks] = screen.queryAllByRole("link");
		expect(otherLinks).toEqual([]);
		expect(skip?.textContent).toBe("Skip to main content");
		expect(skip?.getAttribute("href")).toBe("#main-content");
		// 20px of text and 24px of padding: 44px for a thumb.
		expect(skip?.className).toContain("focus:py-3");
		expect(document.getElementById("main-content")).toBeTruthy();
		expect(screen.queryAllByRole("button")).toEqual([]);
		expect(screen.queryByRole("navigation")).toBeNull();
		expect(document.body.textContent).not.toMatch(/Rowan|rowan@example\.com/);
		// jsdom loads no photo, so its disc stands in for it.
		expect(document.querySelector('img, [data-slot="avatar"]')).toBeNull();
		// The frame is there: the rail or sidebar and the header.
		expect(sidebar()).toBeTruthy();
		// On a phone the header holds the place of the picture.
		const [place, ...rest] = headerBar().querySelectorAll('[data-slot="skeleton"]');
		expect(rest).toEqual([]);
		expect([...(place?.classList ?? [])]).toEqual(
			expect.arrayContaining(["rounded-full", "size-[32px]", "md:hidden"]),
		);
	});

	it("offers Try again after repeated failures, still without redirecting", async () => {
		vi.useFakeTimers();
		const answers: Answer[] = Array.from({ length: 4 }, () => ({ error: { status: 503 } }));
		const refetch = mockSession(answers);
		renderShell();
		for (const delay of SESSION_RETRY_DELAYS_MS) await advance(delay);
		expect(refetch).toHaveBeenCalledTimes(SESSION_RETRY_DELAYS_MS.length);
		const heading = screen.getByRole("heading", { level: 1, name: "Can't check your sign-in" });
		expect(document.activeElement).toBe(heading);
		expect(screen.getByText("Try again in a moment. You may still be signed in.")).toBeTruthy();
		await advance(60_000);
		expect(refetch).toHaveBeenCalledTimes(SESSION_RETRY_DELAYS_MS.length);

		answers.push(SIGNED_IN);
		const button = screen.getByRole("button", { name: "Try again" });
		// Its words wrap with enlarged text.
		expect([...button.classList]).toEqual(expect.arrayContaining(["whitespace-normal", "h-auto"]));
		button.focus();
		fireEvent.click(button);
		await advance(0);
		expect(screen.getByRole("heading", { name: "Theme" })).toBeTruthy();
		expect(document.activeElement?.id).toBe("main-content");
		expect(router.replace).not.toHaveBeenCalled();
	});

	it.each([{ data: null }, { error: { status: 401 } }])(
		"sends a signed-out visitor to login with the page they asked for",
		(answer) => {
			mockSession([answer]);
			renderShell();
			expect(router.replace).toHaveBeenCalledWith("/admin/login?from=%2Fadmin%2Fdesign");
			expect(screen.queryByRole("heading", { name: "Theme" })).toBeNull();
		},
	);

	it("keeps the Inbox message a link named, and no other query", () => {
		route.pathname = "/admin/inbox";
		window.history.replaceState(null, "", "/admin/inbox?filter=read&message=abc-123");
		mockSession([{ data: null }]);
		renderShell();
		expect(router.replace).toHaveBeenCalledWith(
			`/admin/login?from=${encodeURIComponent("/admin/inbox?message=abc-123")}`,
		);
	});

	it("draws nothing private for a signed-out visitor with saved settings in the cache", () => {
		mockSession([{ data: null }]);
		const client = newClient();
		client.setQueryData(["settings"], { avatar_url: "/me.png", branding_logo_url: "/logo.png" });
		renderShell({ client });
		expect(document.querySelector("img")).toBeNull();
		expect(router.replace).toHaveBeenCalledTimes(1);
	});
});

describe("a session that ends while the editor is open", () => {
	const NOTICE = "You're signed out. Your changes are still here.";

	it("leaves unsaved work on screen and offers to sign in beside it", async () => {
		const session = mockSession([SIGNED_IN]);
		renderShell({ dirty: true });
		const field = screen.getByLabelText("Name") as HTMLInputElement;
		fireEvent.change(field, { target: { value: "Den of Rowan" } });
		act(() => session.end());
		expect(screen.getByText(NOTICE).closest('[role="status"]')).toBeTruthy();
		const link = screen.getByRole("link", { name: /^Sign in/ });
		expect(link.getAttribute("href")).toBe("/admin/login?tab=1");
		expect(link.getAttribute("target")).toBe("_blank");
		expect(screen.getByLabelText("Name")).toBe(field);
		expect(field.value).toBe("Den of Rowan");
		expect(router.replace).not.toHaveBeenCalled();

		// Saved or discarded, and still no session: now it goes to sign-in, once.
		act(() => setDirty(false));
		expect(router.replace).toHaveBeenCalledTimes(1);
		expect(router.replace).toHaveBeenCalledWith("/admin/login?from=%2Fadmin%2Fdesign");
	});

	it("goes to sign-in once when nothing is unsaved", async () => {
		mockSession([SIGNED_IN]);
		const view = renderShell();
		act(() => reportSignedOut());
		view.again();
		expect(screen.queryByText(NOTICE)).toBeNull();
		await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
	});

	it("asks again when the connection returns, and says signed out instead of Back online", async () => {
		mockSession([SIGNED_IN]);
		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
		renderShell({ dirty: true });
		online.mockReturnValue(false);
		act(() => void window.dispatchEvent(new Event("offline")));
		expect(screen.getByText("You're offline. Changes can't be saved right now.")).toBeTruthy();
		auth.getSession.mockResolvedValue({ data: null, error: null });
		online.mockReturnValue(true);
		await act(async () => void window.dispatchEvent(new Event("online")));
		expect(auth.getSession).toHaveBeenCalled();
		expect(screen.getByText(NOTICE)).toBeTruthy();
		expect(screen.queryByText("Back online")).toBeNull();
		online.mockRestore();
	});
});

describe("sign out", () => {
	async function signOut() {
		fireEvent.click(accountButtons()[0] as HTMLElement);
		const item = await screen.findByRole("menuitem", { name: "Sign out" });
		await act(async () => {
			fireEvent.click(item);
		});
	}

	it("asks before dropping unsaved changes, then leaves", async () => {
		mockSession([SIGNED_IN]);
		auth.signOut.mockResolvedValue({ error: null });
		renderShell({ dirty: true });
		await signOut();
		fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
		await settled();
		expect(auth.signOut).not.toHaveBeenCalled();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

		await signOut();
		await act(async () => {
			fireEvent.click(await screen.findByRole("button", { name: "Leave page" }));
		});
		expect(auth.signOut).toHaveBeenCalledTimes(1);
		expect(router.push).toHaveBeenCalledWith("/admin/login");
	});

	it.each([null, { status: 401 }])(
		"draws nothing private once sign-out is answered (%j), before the sign-in page is there",
		async (error) => {
			// The session hook goes on saying "ready", and the router has not moved yet.
			mockSession([SIGNED_IN]);
			let answer: (value: unknown) => void = () => {};
			auth.signOut.mockImplementation(
				() =>
					new Promise((resolve) => {
						answer = resolve;
					}),
			);
			renderShell();
			const field = screen.getByLabelText("Name");
			await signOut();
			expect(screen.getByLabelText("Name")).toBe(field);

			await act(async () => answer({ error }));
			expect(router.push).toHaveBeenCalledWith("/admin/login");
			expect(screen.queryByLabelText("Name")).toBeNull();
			expect(screen.queryByRole("button", { name: /account menu$/ })).toBeNull();
			expect(document.body.textContent).not.toMatch(/Rowan|rowan@example\.com/);
			expect(await screen.findByText("Signing out…")).toBeTruthy();
			expect(auth.signOut).toHaveBeenCalledTimes(1);
			expect(router.replace).not.toHaveBeenCalled();
		},
	);

	it("leaves even when the session had already ended", async () => {
		const session = mockSession([SIGNED_IN]);
		auth.signOut.mockResolvedValue({ error: { status: 401 } });
		renderShell({ dirty: true });
		act(() => session.end());
		await signOut();
		await act(async () => {
			fireEvent.click(await screen.findByRole("button", { name: "Leave page" }));
		});
		expect(router.push).toHaveBeenCalledWith("/admin/login");
		expect(router.replace).not.toHaveBeenCalled();
	});

	it("keeps unsaved work on screen when sign-out fails after the session ended", async () => {
		const session = mockSession([SIGNED_IN]);
		let fail: (error: Error) => void = () => {};
		auth.signOut.mockImplementation(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				}),
		);
		renderShell({ dirty: true });
		act(() => session.end());
		const field = screen.getByLabelText("Name") as HTMLInputElement;
		fireEvent.change(field, { target: { value: "Den of Rowan" } });
		await signOut();
		await act(async () => {
			fireEvent.click(await screen.findByRole("button", { name: "Leave page" }));
		});
		expect(auth.signOut).toHaveBeenCalledTimes(1);
		expect(screen.getByLabelText("Name")).toBe(field);

		await act(async () => fail(new TypeError("Failed to fetch")));
		expect(screen.getByLabelText("Name")).toBe(field);
		expect(field.value).toBe("Den of Rowan");
		expect(router.replace).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledWith(
			"Couldn't sign out. Check your connection and try again.",
			expect.anything(),
		);
	});

	it("sends one request for two presses", async () => {
		mockSession([SIGNED_IN]);
		auth.signOut.mockImplementation(() => new Promise(() => {}));
		renderShell();
		await signOut();
		await signOut();
		expect(auth.signOut).toHaveBeenCalledTimes(1);
	});

	it("stays put and says so when the server refuses or can't be reached", async () => {
		mockSession([SIGNED_IN]);
		auth.signOut
			.mockResolvedValueOnce({ error: { status: 429 } })
			.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		renderShell();
		await signOut();
		await signOut();
		expect(toast.error).toHaveBeenCalledTimes(2);
		expect(toast.error).toHaveBeenLastCalledWith(
			"Couldn't sign out. Check your connection and try again.",
			expect.anything(),
		);
		expect(router.push).not.toHaveBeenCalled();
	});
});

describe("the frame", () => {
	it("mounts one of each shared part", async () => {
		mockSession([SIGNED_IN]);
		renderShell();
		await settled();
		expect(screen.getAllByTestId("tooltip-provider")).toHaveLength(1);
		expect(new Set(tooltips.providers.map((props) => String(props)))).toEqual(new Set(["400,0"]));
		// OfflineNotice: one status line in the header, empty while all is well.
		expect(headerBar().querySelectorAll('[role="status"]')).toHaveLength(1);
		expect(headerBar().querySelector('[data-slot="skeleton"]')).toBeNull();
		expect(document.querySelector("a[href], button")?.getAttribute("href")).toBe("#main-content");
		expect(document.getElementById("main-content")).toBeTruthy();
	});

	it.each([
		[97, "109px", false],
		// More than a quarter of the window: it scrolls with the page.
		[200, "12px", true],
	])("measures the header for focused fields (%ipx)", async (height, padding, isStatic) => {
		const offsetHeight = vi
			.spyOn(HTMLElement.prototype, "offsetHeight", "get")
			.mockImplementation(function (this: HTMLElement) {
				return this.matches("header:has(> div)") ? height : 57;
			});
		vi.stubGlobal("innerHeight", 568);
		mockSession([SIGNED_IN]);
		renderShell();
		await settled();
		const header = screen.getByRole("navigation", { name: "Breadcrumb" }).closest("header");
		const root = document.documentElement.style;
		expect(root.scrollPaddingTop).toBe(padding);
		expect(root.scrollPaddingBottom).toBe("69px");
		expect(header?.classList.contains("static")).toBe(isStatic);
		expect(header?.classList.contains("sticky")).toBe(!isStatic);
		cleanup();
		expect(root.scrollPaddingTop).toBe("");
		offsetHeight.mockRestore();
	});

	it.each([
		[65, 568, "65px"],
		[65, 400, "0px"],
		[200, 568, "0px"],
	])("gives the page the height of the pinned header", async (height, viewport, expected) => {
		const offsetHeight = vi
			.spyOn(HTMLElement.prototype, "offsetHeight", "get")
			.mockReturnValue(height);
		vi.stubGlobal("innerHeight", viewport);
		const matchMedia = window.matchMedia;
		vi.stubGlobal("matchMedia", (query: string) =>
			query === "(max-height: 30rem)"
				? { ...matchMedia(query), matches: viewport <= 480 }
				: matchMedia(query),
		);
		mockSession([SIGNED_IN]);
		renderShell();
		await settled();
		const headerHeight = () =>
			document.documentElement.style.getPropertyValue("--shell-header-height");
		expect(headerHeight()).toBe(expected);
		cleanup();
		expect(headerHeight()).toBe("");
		offsetHeight.mockRestore();
	});

	it.each(["/admin/login", "/admin/setup", "/admin/reset-password", "/admin/design"])(
		"runs the keyboard hook at %s",
		(pathname) => {
			route.pathname = pathname;
			mockSession([{ data: null }]);
			renderShell();
			expect(keyboard.hook).toHaveBeenCalled();
		},
	);

	it("keeps the header in order, in 44px buttons that wrap with the destination first", async () => {
		setWidth(390);
		mockSession([SIGNED_IN]);
		renderShell({ page: <PageWithPreview /> });
		await settled();
		const header = headerBar();
		const row = header.firstElementChild as HTMLElement;
		expect(row.className).toContain("flex-wrap");
		// The room is measured in rem, so larger text gets the short forms in a wider window too.
		expect(header.className).toContain("@container");
		expect(within(header).getByRole("link", { name: /^View page/ }).className).toContain(
			"@max-[32rem]:hidden",
		);
		// The sidebar trigger before it shows from 1280px only.
		expect(row.children[0]?.className).toContain("hidden xl:inline-flex");
		expect(row.children[1]?.getAttribute("aria-label")).toBe("Breadcrumb");
		const inOrder = [
			within(header).getByRole("link", { name: "Design" }),
			within(header).getByTestId("pill"),
			within(header).getByRole("button", { name: "Show preview" }),
			within(header).getByRole("button", { name: "Share your page" }),
			within(header).getByRole("button", { name: "Rowan Ellis, account menu" }),
		];
		const all = [...header.querySelectorAll("*")];
		const places = inOrder.map((element) => all.indexOf(element));
		expect(places).toEqual([...places].sort((a, b) => a - b));
		// A finger's size both ways, also for a short word such as "Page".
		expect(inOrder[0]?.className).toContain("min-h-[44px] min-w-[44px]");
		// In px, so that only the words grow with the text.
		expect(inOrder[4]?.className).toContain("size-[44px]!");
		// Preview shows on tablets too, where it is as high as Share beside it.
		const preview = [...(inOrder[2]?.classList ?? [])];
		expect(preview).toContain("max-md:size-[44px]!");
		expect(preview).not.toContain("size-[44px]!");
		expect(inOrder[3]?.className).toContain("max-md:w-[44px]");
	});

	it("names the section in the header bar from 768px only", async () => {
		route.pathname = "/admin/links";
		mockSession([SIGNED_IN]);
		const view = renderShell();
		const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
		expect(within(trail).getByRole("link", { name: "Page" }).getAttribute("href")).toBe(
			"/admin/links",
		);
		const section = within(trail).getByText("Blocks");
		expect(section.getAttribute("aria-current")).toBe("page");
		expect(section.closest("li")?.className).toContain("hidden md:inline-flex");

		// A missing address is not the section above it, but the way back is there.
		for (const [pathname, text, href] of [
			["/admin/links/profile/nope", "Page", "/admin/links"],
			["/admin/inbox/nope", "Inbox", "/admin/inbox"],
		] as const) {
			route.pathname = pathname;
			view.again();
			expect(trail.textContent).toBe(text);
			expect(within(trail).getByRole("link", { name: text }).getAttribute("href")).toBe(href);
			expect(trail.querySelector("[aria-current]")).toBeNull();
		}
		route.pathname = "/admin/nope";
		view.again();
		const missing = screen.getByRole("navigation", { name: "Breadcrumb" });
		expect(within(missing).getByText("Page not found").getAttribute("aria-current")).toBe("page");
		expect(within(missing).queryByRole("link")).toBeNull();
	});

	it("opens the preview from the header below 1024px and gives focus back", async () => {
		setWidth(390);
		mockSession([SIGNED_IN]);
		const client = newClient();
		const { unmount } = renderShell({ page: <PageWithPreview />, client });
		await settled();
		const button = screen.getByRole("button", { name: "Show preview" });
		expect(button.textContent).toBe("Preview");
		// At 800px the Wallet trail and "Publishing not set up" need the row: with 45rem it wrapped.
		expect([...within(button).getByText("Preview").classList]).toContain("md:@max-[46rem]:hidden!");
		fireEvent.click(button);
		const sheet = await screen.findByRole("dialog", { name: "Preview" });
		expect(within(sheet).getByText("a pass")).toBeTruthy();
		fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(button));
		unmount();

		// Not on a page without one, nor beside the preview column.
		renderShell();
		await settled();
		expect(screen.queryByRole("button", { name: "Show preview" })).toBeNull();
		cleanup();
		setWidth(1024);
		renderShell({ page: <PageWithPreview /> });
		await settled();
		expect(screen.queryByRole("button", { name: "Show preview" })).toBeNull();
	});

	it.each([
		[undefined, "xl:max-w-[1182px]"],
		["wide", "xl:max-w-[1217px]"],
	] as const)("keeps the preview 32px from the work column (%s)", async (size, width) => {
		mockSession([SIGNED_IN]);
		renderShell({ page: <PageWithPreview size={size} /> });
		await settled();
		const grid = screen.getByRole("heading", { level: 1 }).parentElement?.parentElement;
		expect([...(grid?.classList ?? [])]).toEqual(
			expect.arrayContaining(["lg:gap-6", "xl:gap-8", width]),
		);
	});

	it("closes the preview on browser Back", async () => {
		setWidth(390);
		mockSession([SIGNED_IN]);
		renderShell({ page: <PageWithPreview /> });
		await settled();
		fireEvent.click(screen.getByRole("button", { name: "Show preview" }));
		await screen.findByRole("dialog", { name: "Preview" });
		act(() => window.history.back());
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});

describe("sidebar", () => {
	it("is a landmark that holds the site name and the account menu", async () => {
		mockSession([SIGNED_IN]);
		renderShell();
		const sidebar = await screen.findByRole("complementary", { name: "Sidebar" });
		expect(sidebar).toContainElement(
			document.querySelector<HTMLElement>('[data-slot="sidebar-header"]'),
		);
		await waitFor(() =>
			expect(accountButtons().some((button) => sidebar.contains(button))).toBe(true),
		);
	});

	it("keeps the site name for screen readers when folded", async () => {
		// biome-ignore lint/suspicious/noDocumentCookie: seeding the persisted state
		document.cookie = "sidebar_state=false; path=/";
		mockSession([SIGNED_IN]);
		renderShell();
		const header = document.querySelector<HTMLElement>('[data-slot="sidebar-header"]')!;
		const name = within(header).getByText("LinkDen");
		expect(name.className).toContain("group-data-[collapsible=icon]:sr-only");
		expect(name.className).not.toContain("group-data-[collapsible=icon]:hidden");
	});

	it.each([
		[768, "collapsed"],
		[1279, "collapsed"],
		[1280, "expanded"],
	])("at %ipx is %s, with labels and the unread count", async (width, state) => {
		api.unread = 3;
		setWidth(width);
		mockSession([SIGNED_IN]);
		renderShell();
		expect(await within(sidebar()).findByRole("link", { name: "Inbox, 3 unread" })).toBeTruthy();
		expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-state")).toBe(state);
		for (const label of ["Page", "Design", "Inbox", "Settings"])
			expect(within(sidebar()).getByText(label)).toBeTruthy();
		expect(document.querySelector('[data-slot="sidebar-menu-badge"]')?.textContent).toBe("3");
	});
});

describe("owner's picture", () => {
	const PHOTO = "https://cdn.example/me.png";
	let requested: string[] = [];
	beforeEach(() => {
		requested = [];
		vi.stubGlobal(
			"Image",
			class {
				onload: (() => void) | null = null;
				onerror: (() => void) | null = null;
				complete = false;
				naturalWidth = 0;
				set src(address: string) {
					requested.push(address);
					queueMicrotask(() => this.onload?.());
				}
				addEventListener(type: string, listener: () => void) {
					if (type === "load") this.onload = listener;
				}
				removeEventListener() {}
			},
		);
	});
	const pictures = () => [
		...requested,
		...[...document.querySelectorAll("img")].map((image) => image.getAttribute("src")),
	];
	const withImage: Answer = { data: { user: { ...USER, image: "https://hidden.example/x.png" } } };

	it("shows the initials and asks for no image without a saved photo", async () => {
		mockSession([withImage]);
		renderShell();
		await waitFor(() => expect(accountButtons()[0]?.textContent).toContain("RE"));
		expect(pictures()).toEqual([]);
	});

	it("asks for the saved photo and nothing else, and follows it when settings are read again", async () => {
		api.settings.mockResolvedValue({ avatar_url: PHOTO });
		mockSession([withImage]);
		const client = newClient();
		renderShell({ client });
		await waitFor(() => expect(pictures()).toContain(PHOTO));
		expect(new Set(pictures())).toEqual(new Set([PHOTO]));

		api.settings.mockResolvedValue({ avatar_url: "" });
		await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
		await waitFor(() => expect(accountButtons()[0]?.textContent).toContain("RE"));
		expect(document.querySelector("img")).toBeNull();
	});

	it("shows an empty disc while settings load, initials once that failed, and no account image", async () => {
		let fail: (error: Error) => void = () => {};
		api.settings.mockImplementation(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				}),
		);
		mockSession([withImage]);
		renderShell();
		await settled();
		const disc = () => accountButtons()[0]?.querySelector('[aria-hidden="true"]');
		expect(disc()?.textContent).toBe("");
		await act(async () => fail(new Error("down")));
		await waitFor(() => expect(disc()?.textContent).toBe("RE"));
		expect(pictures()).toEqual([]);
	});

	it("names the button after what it shows", async () => {
		mockSession([SIGNED_IN]);
		renderShell();
		const name = "Rowan Ellis, rowan@example.com, account menu";
		const full = within(sidebar()).getByRole("button", { name });
		expect(full.textContent).toContain("Rowan Ellisrowan@example.com");
		expect(
			within(headerBar()).getByRole("button", { name: "Rowan Ellis, account menu" }),
		).toBeTruthy();
		cleanup();

		setWidth(1024);
		renderShell();
		const rail = within(sidebar()).getByRole("button", { name: "Rowan Ellis, account menu" });
		expect(rail.className).toContain("h-14");
		expect(rail.className).toContain("w-16");
		expect(within(rail).queryByText("Rowan Ellis")).toBeNull();
		fireEvent.focus(rail);
		await waitFor(() =>
			expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe(
				"Rowan Ellis, account menu",
			),
		);
		expect(rail.hasAttribute("aria-describedby")).toBe(false);
	});

	it.each(["", "   ", "Rowan@Example.com"])(
		"uses the email address once when the name is %j",
		async (name) => {
			mockSession([{ data: { user: { ...USER, name } } }]);
			renderShell();
			await settled();
			const buttons = screen.getAllByRole("button", { name: "rowan@example.com, account menu" });
			expect(buttons).toHaveLength(2);
			const [button] = buttons;
			expect(button?.textContent?.match(/rowan@example\.com/gi)).toHaveLength(1);
			fireEvent.click(button as HTMLElement);
			const menu = await screen.findByRole("menu");
			expect(menu.textContent?.match(/rowan@example\.com/gi)).toHaveLength(1);
			expect(document.body.textContent).not.toMatch(/\bAdmin\b/);
		},
	);

	it("has the settings, the editor's theme and Sign out in its menu", async () => {
		mockSession([SIGNED_IN]);
		renderShell();
		fireEvent.click(accountButtons()[0] as HTMLElement);
		const menu = await screen.findByRole("menu");
		expect(
			within(menu)
				.getAllByText((_, element) => /^menuitem/.test(element?.getAttribute("role") ?? ""))
				.map((item) => item.textContent),
		).toEqual(["Account settings", "Light", "Dark", "Match device", "Sign out"]);
		expect(within(menu).getByRole("group", { name: "Editor theme" })).toBeTruthy();
	});
});
