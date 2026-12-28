import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const status = vi.fn();
vi.mock("@/utils/trpc", () => ({
	trpc: {
		publication: {
			status: { queryOptions: () => ({ queryKey: ["publication"], queryFn: status }) },
		},
	},
}));

import { useSaveEffect } from "../use-save-effect";

const setup = () => {
	const client = new QueryClient();
	return renderHook(() => useSaveEffect(), {
		wrapper: ({ children }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		),
	});
};

beforeEach(() => {
	status.mockReset();
});
afterEach(cleanup);

it.each([
	[
		{ mode: "direct", available: true },
		{ mode: "direct", canPublish: false },
	],
	[
		{ mode: "static", available: true },
		{ mode: "static", canPublish: true },
	],
	[
		{ mode: "static", available: false },
		{ mode: "static", canPublish: false },
	],
])("reads %j", async (answer, expected) => {
	status.mockResolvedValue(answer);
	const { result } = setup();
	expect(result.current).toEqual({ mode: undefined, canPublish: false });
	await waitFor(() => expect(result.current).toEqual(expected));
});

it("has no mode after a failed check, and doesn't ask again", async () => {
	status.mockRejectedValue(new Error("down"));
	const { result } = setup();
	await waitFor(() => expect(status).toHaveBeenCalled());
	expect(result.current).toEqual({ mode: undefined, canPublish: false });
	expect(status).toHaveBeenCalledOnce();
});
