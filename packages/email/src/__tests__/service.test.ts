import { afterEach, describe, expect, it, vi } from "vitest";
import { createResendEmailService, type EmailService } from "../service";

afterEach(() => vi.unstubAllGlobals());

const message = { to: "admin@example.com", subject: "Hi", html: "<p>hi</p>", text: "hi" };

describe("createResendEmailService", () => {
	it("posts to Resend with a timeout signal and resolves on a 2xx response", async () => {
		const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);

		await createResendEmailService("re_key", "me@example.com").send(message);

		expect(fetchMock).toHaveBeenCalledOnce();
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe("https://api.resend.com/emails");
		expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_key");
		expect(init.signal).toBeInstanceOf(AbortSignal);
		expect(JSON.parse(init.body as string)).toMatchObject({
			from: "me@example.com",
			to: "admin@example.com",
			subject: "Hi",
		});
	});

	it("sends the plain-text part and keeps the subject on one line", async () => {
		// @ts-expect-error An email without a plain-text part must not compile.
		const htmlOnly: Parameters<EmailService["send"]>[0] = {
			to: "a@example.com",
			subject: "Hi",
			html: "<p>hi</p>",
		};
		expect(htmlOnly).not.toHaveProperty("text");

		const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);

		await createResendEmailService("re_key", "me@example.com").send({
			...message,
			subject: "Hi\r\nBcc: x@evil.example",
			text: "hi\nthere",
		});

		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(JSON.parse(init.body as string)).toMatchObject({
			subject: "Hi Bcc: x@evil.example",
			html: "<p>hi</p>",
			text: "hi\nthere",
		});
	});

	it("sends a reply address only when it is given one", async () => {
		const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		const service = createResendEmailService("re_key", "me@example.com");

		await service.send({ ...message, replyTo: "ada@example.com" });
		await service.send(message);

		const bodies = (fetchMock.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
			JSON.parse(init.body as string),
		);
		expect(bodies[0].reply_to).toBe("ada@example.com");
		expect(bodies[1]).not.toHaveProperty("reply_to");
	});

	it("surfaces the status and Resend's reason on a non-2xx response", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(
						JSON.stringify({
							statusCode: 403,
							name: "validation_error",
							message: "The example.com domain is not verified.",
						}),
						{ status: 403, statusText: "" },
					),
			),
		);
		const send = createResendEmailService("re_secret", "me@example.com").send(message);
		await expect(send).rejects.toThrow(
			"Failed to send email (403): The example.com domain is not verified.",
		);
		await expect(send).rejects.not.toThrow(/re_secret/);
	});

	it("keeps every address out of the reason, in any case, because callers log it", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				Response.json(
					{
						message:
							"You can only send testing emails to your own email address (admin@example.com). reply_to ADA@Example.com is not allowed, verify example.com.",
					},
					{ status: 403 },
				),
			),
		);
		await expect(
			createResendEmailService("re_key", "me@example.com").send({
				...message,
				replyTo: "ada@example.com",
			}),
		).rejects.toThrow(
			new Error(
				"Failed to send email (403): You can only send testing emails to your own email address ([address]). reply_to [address] is not allowed, verify example.com.",
			),
		);
	});

	it("falls back to the status text when the body is not JSON", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response("<html>Bad gateway</html>", { status: 502, statusText: "Bad Gateway" }),
			),
		);
		await expect(createResendEmailService("bad", "me@example.com").send(message)).rejects.toThrow(
			"Failed to send email (502): Bad Gateway",
		);
	});

	it("reports a stalled request as a timeout", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new DOMException("The operation timed out.", "TimeoutError");
			}),
		);
		await expect(
			createResendEmailService("re_key", "me@example.com").send(message),
		).rejects.toThrow("Failed to send email: no response within 10s");
	});
});
