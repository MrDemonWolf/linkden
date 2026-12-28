import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { type PreviewRegistration, PreviewSlotSetter } from "@/components/admin/preview-slot";

/**
 * For the tests of the four Design pages: a server that keeps what is saved.
 * Use it with `vi.mock("@/utils/trpc", async () => (await import("…/design-test-kit")).trpcMock())`.
 */
export const server = {
	settings: {} as Record<string, string>,
	vcard: {} as { enabled?: boolean; data?: Record<string, unknown> },
	mode: "direct" as "direct" | "static",
	/** Every request that writes, in order. */
	calls: [] as Array<{ name: "settings" | "vcard"; sent: Record<string, unknown> }>,
	/** The next request with this name fails with it, once. */
	failNext: {} as { settings?: Error; vcard?: Error; load?: Error },
	/** The next contact card request waits for it. */
	hold: null as Promise<unknown> | null,
	/** The next load of the settings waits for it. */
	holdLoad: null as Promise<unknown> | null,
};

export function resetServer(settings: Record<string, string> = {}) {
	server.settings = settings;
	server.vcard = { enabled: false, data: {} };
	server.mode = "direct";
	server.calls = [];
	server.failNext = {};
	server.hold = null;
	server.holdLoad = null;
	// jsdom has no media queries: a light, wide screen with a mouse.
	window.matchMedia = ((query: string) => ({
		matches: false,
		media: query,
		addEventListener: () => {},
		removeEventListener: () => {},
	})) as unknown as typeof window.matchMedia;
}

const once = (name: keyof typeof server.failNext) => {
	const error = server.failNext[name];
	delete server.failNext[name];
	if (error) throw error;
};

export function trpcMock() {
	const query = (key: string[], queryFn: () => unknown) => ({
		queryOptions: () => ({ queryKey: key, queryFn }),
		queryKey: () => key,
	});
	const all = async () => {
		once("load");
		const { holdLoad } = server;
		server.holdLoad = null;
		await holdLoad;
		return { ...server.settings };
	};
	const vcard = async () => ({ ...server.vcard });
	const saveVcard = async (input: { enabled?: boolean; data?: Record<string, unknown> }) => {
		once("vcard");
		const { hold } = server;
		server.hold = null;
		await hold;
		server.calls.push({ name: "vcard", sent: input });
		server.vcard = { ...server.vcard, ...input };
	};
	return {
		trpc: {
			settings: {
				getAll: query(["settings", "getAll"], all),
				updateBulk: {
					mutationOptions: () => ({
						mutationFn: async (entries: Array<{ key: string; value: string }>) => {
							once("settings");
							const sent = Object.fromEntries(entries.map(({ key, value }) => [key, value]));
							server.calls.push({ name: "settings", sent });
							server.settings = { ...server.settings, ...sent };
						},
					}),
				},
			},
			publication: {
				status: query(["publication"], async () => ({ mode: server.mode, available: true })),
			},
			public: {
				getPage: query(["page"], async () => ({ profile: { name: "Account", image: "" } })),
			},
			vcard: {
				getConfig: query(["vcard"], vcard),
				updateConfig: {
					mutationOptions: (options: object) => ({ mutationFn: saveVcard, ...options }),
				},
			},
		},
		trpcClient: {
			vcard: { getConfig: { query: vcard }, updateConfig: { mutate: saveVcard } },
		},
	};
}

/** Draws a page the way the shell does, and keeps what it registers for the preview. */
export function renderDesignPage(page: ReactNode) {
	const preview = { current: null as PreviewRegistration | null };
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = render(
		<QueryClientProvider client={client}>
			<PreviewSlotSetter
				value={(registration) => {
					if (registration) preview.current = registration;
				}}
			>
				{page}
			</PreviewSlotSetter>
		</QueryClientProvider>,
	);
	return { ...view, client, preview };
}

/** Types into a text field and leaves it. */
export function type(field: HTMLElement, value: string, { leave = true } = {}) {
	fireEvent.focus(field);
	fireEvent.change(field, { target: { value } });
	if (leave) fireEvent.blur(field);
}

/** The button in the save bar, whatever it says now. */
export const pressSave = () =>
	fireEvent.click(screen.getByRole("button", { name: /^(Save changes|Try again)$/ }));
