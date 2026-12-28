import { afterEach, describe, expect, it, vi } from "vitest";
import { contactSubmitErrorMessage } from "../contact-form";
import {
	createPublicContactSubmit,
	publicContactEndpoint,
	submitContactTrpc,
} from "../public-contact";

afterEach(() => vi.unstubAllGlobals());

const ada = {
	firstName: "Ada",
	lastName: "Example",
	email: "ada@example.test",
	consent: true as const,
};

describe("live public contact transport", () => {
	const send = submitContactTrpc("https://api.example.test");

	it("posts the plain input to the one procedure, with cookies", async () => {
		const fetcher = vi
			.fn()
			.mockResolvedValue(Response.json({ result: { data: { success: true } } }));
		vi.stubGlobal("fetch", fetcher);
		const { signal } = new AbortController();
		await send(ada, signal);
		const [url, init] = fetcher.mock.calls[0]!;
		expect(url).toBe("https://api.example.test/trpc/public.submitContact");
		expect(init).toMatchObject({ method: "POST", credentials: "include", signal });
		expect(JSON.parse(init.body)).toEqual(ada);
	});

	it.each([{}, { result: {} }, { result: { data: {} } }, { result: { data: { success: false } } }])(
		"does not take %j for a sent message",
		async (body) => {
			vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body)));
			const error = await send(ada).catch((e: unknown) => e);
			expect(error).toMatchObject({ data: { httpStatus: 200 } });
			expect(contactSubmitErrorMessage(error)).toMatch(/^Couldn't tell whether/);
		},
	);

	it.each([
		[
			"tRPC's own error",
			Response.json(
				{ error: { message: "CAPTCHA verification failed", data: { code: "BAD_REQUEST" } } },
				{ status: 400 },
			),
			{
				message: "CAPTCHA verification failed",
				data: { code: "BAD_REQUEST", httpStatus: 400 },
			},
		],
		[
			"a plain-text 429",
			new Response("Slow down", { status: 429 }),
			{ data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 } },
		],
		[
			"a gateway page",
			new Response("<h1>Timeout</h1>", { status: 504 }),
			{ data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 504 } },
		],
	])("reports %s with its status", async (_, response, shape) => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
		await expect(send(ada)).rejects.toMatchObject(shape);
	});

	it("passes on that nobody answered, without a status", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				(_url: string, { signal }: RequestInit) =>
					new Promise((_, reject) =>
						signal!.addEventListener("abort", () => reject(signal!.reason)),
					),
			),
		);
		const giveUp = new AbortController();
		const sent = send(ada, giveUp.signal);
		giveUp.abort();
		await expect(sent).rejects.toMatchObject({ name: "AbortError" });
		await expect(sent).rejects.not.toHaveProperty("data");
	});
});

describe("static public contact transport", () => {
	it("sends only an explicit contact submission without credentials or redirects", async () => {
		const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true })));
		vi.stubGlobal("fetch", fetcher);
		await createPublicContactSubmit("https://api.example.test/api/contact")({
			firstName: "Ada",
			lastName: "Example",
			email: "ada@example.test",
			consent: true,
		});
		expect(fetcher).toHaveBeenCalledWith(
			"https://api.example.test/api/contact",
			expect.objectContaining({
				credentials: "omit",
				redirect: "error",
				referrerPolicy: "no-referrer",
				method: "POST",
			}),
		);
	});
	it.each([
		"https://user:password@api.example.test/api/contact",
		"https://api.example.test/trpc",
		"https://api.example.test/api/contact?x=1",
		"http://api.example.test/api/contact",
	])("rejects unsafe action %s", (url) => expect(() => publicContactEndpoint(url)).toThrow());
	it("preserves rate-limit feedback and rejects forged success responses", async () => {
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Wait" }), { status: 429 }))
				.mockResolvedValueOnce(new Response("{}")),
		);
		const submit = createPublicContactSubmit("https://api.example.test/api/contact");
		const input = {
			firstName: "Ada",
			lastName: "Example",
			email: "ada@example.test",
			consent: true as const,
		};
		await expect(submit(input)).rejects.toMatchObject({
			// The form matches the daily-limit text, so the server's message must survive.
			message: "Wait",
			data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 },
		});
		await expect(submit(input)).rejects.toThrow("Contact submission failed");
	});
});
