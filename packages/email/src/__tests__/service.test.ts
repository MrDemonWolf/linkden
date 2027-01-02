import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderContactEmail } from "../render";
import { createEmailService, EmailSendError, type EmailService } from "../service";
import { type EmailTransport, resolveEmailTransport } from "../transport";

afterEach(() => vi.unstubAllGlobals());

const message = { to: "admin@example.com", subject: "Hi", html: "<p>hi</p>", text: "hi" };

const resend = (apiKey: string, from: string) =>
	createEmailService({ provider: "resend", apiKey, from }, undefined);

describe("Resend", () => {
	it("posts to Resend with a timeout signal and resolves on a 2xx response", async () => {
		const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);

		await resend("re_key", "me@example.com").send(message);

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

		await resend("re_key", "me@example.com").send({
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
		const service = resend("re_key", "me@example.com");

		await service.send({ ...message, replyTo: "ada@example.com" });
		await service.send(message);

		const bodies = (fetchMock.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
			JSON.parse(init.body as string),
		);
		expect(bodies[0].reply_to).toBe("ada@example.com");
		expect(bodies[1]).not.toHaveProperty("reply_to");
	});

	it("reports a stalled request as a timeout", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new DOMException("The operation timed out.", "TimeoutError");
			}),
		);
		await expect(resend("re_key", "me@example.com").send(message)).rejects.toThrow(
			"Failed to send email: no response within 10s",
		);
	});
});

const FROM = "Rowan <me@example.com>";
const KEYS = { resend: "re_planted", brevo: "xkeysib-planted" };
type KeyedTransport = Extract<EmailTransport, { apiKey: string }>;
const RESEND: KeyedTransport = { provider: "resend", apiKey: KEYS.resend, from: FROM };
const BREVO: KeyedTransport = { provider: "brevo", apiKey: KEYS.brevo, from: FROM };

function answerWith(answer: () => Response | Promise<Response>) {
	const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => answer());
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}
const json = (body: unknown, status = 200) => Response.json(body, { status, statusText: "" });
const ok = () => json({});

async function requestOf(
	transport: EmailTransport,
	email = message as Parameters<EmailService["send"]>[0],
) {
	const fetchMock = answerWith(ok);
	await createEmailService(transport, undefined).send(email);
	expect(fetchMock).toHaveBeenCalledOnce();
	const [url, { body, ...init }] = fetchMock.mock.calls[0] ?? ["", {} as RequestInit];
	return { url, init, text: String(body), body: JSON.parse(String(body)) };
}

async function failure(transport: EmailTransport): Promise<Error> {
	const result = await createEmailService(transport, undefined)
		.send({ ...message, replyTo: "ada@example.com" })
		.catch((error: unknown) => error);
	expect(result).toBeInstanceOf(EmailSendError);
	return result as Error;
}

it.each([{}, { email_provider: "" }, { email_provider: "resend" }])(
	"sends Resend the same request whether it was chosen or not: %o",
	async (provider) => {
		const transport = resolveEmailTransport({
			...provider,
			email_api_key: "re_key",
			email_from: FROM,
			brevo_api_key: KEYS.brevo,
		});
		if (!transport) throw new Error("no transport");
		const { url, init, text } = await requestOf(transport, {
			...message,
			text: "{{x}}",
			replyTo: "ada@example.com",
		});
		expect(url).toBe("https://api.resend.com/emails");
		expect(init.method).toBe("POST");
		expect(init.headers).toStrictEqual({
			"Content-Type": "application/json",
			// Resend's docs answer 403 to a request without it.
			"User-Agent": "LinkDen",
			Authorization: "Bearer re_key",
		});
		expect(text).toBe(
			'{"from":"Rowan <me@example.com>","to":"admin@example.com","reply_to":"ada@example.com","subject":"Hi","html":"<p>hi</p>","text":"{{x}}"}',
		);
	},
);

describe("Brevo requests", () => {
	const email = { ...message, subject: "Hi\r\nBcc: x@evil.example", replyTo: "ada@example.com" };

	it("posts what Brevo documents", async () => {
		const { url, init, body } = await requestOf(BREVO, email);
		expect(url).toBe("https://api.brevo.com/v3/smtp/email");
		expect(init.headers).toStrictEqual({
			"Content-Type": "application/json",
			Accept: "application/json",
			"User-Agent": "LinkDen",
			"api-key": KEYS.brevo,
		});
		expect(body).toStrictEqual({
			sender: { email: "me@example.com", name: "Rowan" },
			to: [{ email: "admin@example.com" }],
			replyTo: { email: "ada@example.com" },
			subject: "Hi Bcc: x@evil.example",
			htmlContent: "<p>hi</p>",
			textContent: "hi",
		});
	});

	it("leaves out a name and a reply address that are not there, and cuts a long name", async () => {
		const plain = await requestOf({ ...BREVO, from: "me@example.com" });
		expect(plain.body.sender).toStrictEqual({ email: "me@example.com" });
		expect(plain.body).not.toHaveProperty("replyTo");
		const long = await requestOf({ ...BREVO, from: `${"n".repeat(90)} <me@example.com>` });
		expect(long.body.sender.name).toBe("n".repeat(70));
	});
});

describe("template code in a visitor's words", () => {
	const TEMPLATE = "{{contact.EMAIL}} {% if %} {# note #} {{{x}}}";
	const contact = () =>
		renderContactEmail({ name: TEMPLATE, email: "ada@example.com", message: TEMPLATE });

	it("never reaches Brevo as a template", async () => {
		const rendered = await contact();
		// An entity would stay an entity in a style element, so none may hold an opener.
		const styles = rendered.html.match(/<style>[\s\S]*?<\/style>/g);
		expect(styles).toHaveLength(2);
		expect(styles?.join("")).not.toMatch(/\{[{%#]/);

		const { body } = await requestOf(
			{ ...BREVO, from: "{{params.x}} <me@example.com>" },
			{ ...message, ...rendered },
		);
		for (const part of [body.subject, body.htmlContent, body.textContent, body.sender.name])
			expect(part).not.toMatch(/\{[{%#]/);
		expect(body.subject).toContain("{ {contact.EMAIL}} { % if %} { # note #} { { {x}}}");
		// The reader still sees what was written.
		const page = new DOMParser().parseFromString(body.htmlContent, "text/html");
		expect(page.body.textContent).toContain(TEMPLATE);
	});

	it("reaches Resend and Cloudflare as it was written", async () => {
		const rendered = await contact();
		const { body } = await requestOf(RESEND, { ...message, ...rendered });
		expect(body).toMatchObject(rendered);
		const send = vi.fn(async (_sent: unknown) => {});
		await createEmailService({ provider: "cloudflare", from: FROM }, { send }).send({
			...message,
			...rendered,
		});
		expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(rendered));
	});
});

describe.each([RESEND, BREVO])("$provider", (transport) => {
	it("gives its key to its own API only, and follows no redirect", async () => {
		const { url, init, body } = await requestOf(transport);
		expect(new URL(url).host).toBe(
			{ resend: "api.resend.com", brevo: "api.brevo.com" }[transport.provider],
		);
		const sent = JSON.stringify([url, init.headers, body]);
		for (const [service, key] of Object.entries(KEYS))
			expect(sent.includes(key), service).toBe(service === transport.provider);
		expect(init.redirect).toBe("manual");
		expect(init.signal).toBeInstanceOf(AbortSignal);

		answerWith(() => new Response(null, { status: 302, headers: { location: "https://x.test" } }));
		expect(await failure(transport)).toMatchObject({ status: 302 });
	});

	it("reports a stalled call, and does not try twice", async () => {
		const fetchMock = answerWith(() => {
			throw new DOMException("The operation timed out.", "TimeoutError");
		});
		expect((await failure(transport)).message).toBe("Failed to send email: no response within 10s");
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it.each([401, 403, 429, 500])("keeps the key and every address out of a %i", async (status) => {
		const text = `${transport.apiKey} refused admin@example.com`;
		answerWith(() => json({ code: text, message: text }, status));
		const error = await failure(transport);
		expect(error).toMatchObject({ status });
		expect(error.message).toContain(`(${status})`);
		expect(error.message).not.toContain(transport.apiKey);
		expect(error.message).not.toContain("@");
	});

	it("keeps an HTML answer out of the reason", async () => {
		answerWith(() => new Response("<html>Bad gateway</html>", { status: 502, statusText: "" }));
		expect((await failure(transport)).message).toBe("Failed to send email (502): no reason given");
	});
});

describe("the reason of Brevo", () => {
	it("is the machine code, never the sentence beside it", async () => {
		answerWith(() => json({ code: "not_enough_credits", message: "Ada wrote: hi!" }, 402));
		expect((await failure(BREVO)).message).toBe("Failed to send email (402): not_enough_credits");
	});

	it.each([
		"Refused: Ada wrote <b>hi</b>!",
		"Ada Smith wrote a private thing. Call 555 0100.",
		"Insufficient credits for Ada",
		"ada",
	])("is never free text in the place of the code: %s", async (code) => {
		answerWith(() => json({ code }, 400));
		expect((await failure(BREVO)).message).toBe("Failed to send email (400): no reason given");
	});

	it.each([
		"unauthorized",
		"Authentication failed",
		"Insufficient credits",
		"Invalid parameters passed",
		"Domain does not exist",
		"DMARC policy requires domain authentication",
		"DNS records not properly configured",
	])("may be Brevo's documented code %s", async (code) => {
		answerWith(() => json({ code }, 400));
		expect((await failure(BREVO)).message).toBe(`Failed to send email (400): ${code}`);
	});
});

describe("the reason of Resend", () => {
	const ANSWER = { statusCode: 403, message: "Customer private text from ada@example.com" };

	it.each(["validation_error", "invalid_api_Key"])(
		"is the machine code %s, never the sentence beside it",
		async (name) => {
			answerWith(() => json({ ...ANSWER, name }, 403));
			expect((await failure(RESEND)).message).toBe(`Failed to send email (403): ${name}`);
		},
	);

	it.each([
		["a sentence in the place of the code", "Customer private text"],
		["one word of it", "Customer"],
		["a list", ["validation_error"]],
		["nothing", undefined],
	])("is a fixed word for %s", async (_name, name) => {
		answerWith(() => json({ ...ANSWER, name }, 403));
		expect((await failure(RESEND)).message).toBe("Failed to send email (403): no reason given");
	});
});

describe.each([RESEND, BREVO])("what $provider answers", (transport) => {
	it("never gives its status text as the reason", async () => {
		answerWith(() => new Response("{}", { status: 400, statusText: "Customer private text" }));
		expect((await failure(transport)).message).toBe("Failed to send email (400): no reason given");
	});

	it("is read only up to the limit, and the rest is canceled", async () => {
		const cancel = vi.fn();
		let chunks = 0;
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				// An end, so that reading it all fails this test and does not hang it.
				if (++chunks > 50) controller.close();
				else controller.enqueue(new Uint8Array(100).fill(32));
			},
			cancel,
		});
		answerWith(() => new Response(body, { status: 500 }));
		expect((await failure(transport)).message).toBe("Failed to send email (500): no reason given");
		expect(cancel).toHaveBeenCalledOnce();
		// Five fill the limit, the sixth is over it, and the stream makes one ahead of time.
		expect(chunks).toBeLessThanOrEqual(7);
	});

	it("does not wait for a cancel that never settles", async () => {
		const body = new ReadableStream<Uint8Array>({
			pull: (controller) => controller.enqueue(new Uint8Array(600)),
			cancel: () => new Promise(() => {}),
		});
		answerWith(() => new Response(body, { status: 500 }));
		expect((await failure(transport)).message).toBe("Failed to send email (500): no reason given");
	});

	it("never gives the key as the reason, also when it has the form of a code", async () => {
		const apiKey = "re_planted";
		answerWith(() => json({ name: apiKey, code: apiKey }, 401));
		expect((await failure({ ...transport, apiKey })).message).toBe(
			"Failed to send email (401): [key]",
		);
	});

	it("costs only the reason when it breaks off", async () => {
		const body = new ReadableStream({ start: (c) => c.error(new Error("private text")) });
		answerWith(() => new Response(body, { status: 500 }));
		expect((await failure(transport)).message).toBe("Failed to send email (500): no reason given");
	});

	it("is a fixed word when the service can't be reached", async () => {
		answerWith(() => {
			throw new TypeError(`Invalid header ${transport.apiKey}`);
		});
		expect((await failure(transport)).message).toBe("Failed to send email: network error");
	});
});

describe("Cloudflare", () => {
	const email = { ...message, subject: "Hi\r\nBcc: x@evil.example", replyTo: "ada@example.com" };
	const service = (send?: (sent: unknown) => Promise<unknown>, from = FROM) =>
		createEmailService({ provider: "cloudflare", from }, send && { send });
	const fetchMock = vi.fn();
	beforeEach(() => vi.stubGlobal("fetch", fetchMock));
	afterEach(() => {
		expect(fetchMock).not.toHaveBeenCalled();
		vi.useRealTimers();
	});
	const failed = async (send?: (sent: unknown) => Promise<unknown>) => {
		const error = await service(send)
			.send(email)
			.catch((thrown: unknown) => thrown);
		expect(error).toBeInstanceOf(EmailSendError);
		return error as EmailSendError;
	};

	it("hands the binding these fields and no other", async () => {
		const send = vi.fn(async (_sent: unknown) => ({ messageId: "x" }));
		await expect(service(send).send(email)).resolves.toBeUndefined();
		await service(send, "me@example.com").send(message);
		expect(send.mock.calls).toStrictEqual([
			[
				{
					from: { email: "me@example.com", name: "Rowan" },
					to: "admin@example.com",
					replyTo: "ada@example.com",
					subject: "Hi Bcc: x@evil.example",
					html: "<p>hi</p>",
					text: "hi",
				},
			],
			// Cloudflare refuses an address object without a name.
			[{ from: "me@example.com", ...message }],
		]);
	});

	it("never takes a sender, a recipient or a header from a visitor's words", async () => {
		const words = "x <evil@evil.example>\r\nBcc: evil@evil.example";
		const send = vi.fn(async (_sent: unknown) => {});
		const rendered = await renderContactEmail({
			name: words,
			email: "ada@example.com",
			message: words,
		});
		const extra = { from: words, cc: words, bcc: words, headers: { Bcc: words } };
		await service(send).send({ ...extra, ...message, ...rendered, replyTo: "ada@example.com" });
		const sent = send.mock.calls[0]?.[0] as Record<string, unknown>;
		expect(Object.keys(sent).sort()).toEqual(["from", "html", "replyTo", "subject", "text", "to"]);
		expect(sent).toMatchObject({
			from: { email: "me@example.com", name: "Rowan" },
			to: message.to,
			replyTo: "ada@example.com",
		});
		expect(sent.subject).not.toMatch(/[\r\n]/);
	});

	it("gives the code as the status, and never reads the message", async () => {
		const read = vi.fn(() => "admin@example.com bounced");
		const error = Object.defineProperty({ code: "E_DELIVERY_FAILED" }, "message", { get: read });
		expect(await failed(() => Promise.reject(error))).toMatchObject({
			message: "Failed to send email: E_DELIVERY_FAILED",
			status: "E_DELIVERY_FAILED",
		});
		expect(read).not.toHaveBeenCalled();
	});

	it.each([
		["a code of another form", { code: "E_X admin@example.com" }],
		["a number", { code: 10204 }],
		["no code", new TypeError("admin@example.com is no address")],
		["nothing", undefined],
	])("has no reason for %s", async (_name, thrown) => {
		const error = await failed(() => Promise.reject(thrown));
		expect(error.message).toBe("Failed to send email: no reason given");
		expect(error.status).toBeUndefined();
	});

	it("says that the binding is missing", async () => {
		expect(await failed()).toMatchObject({
			message: "Failed to send email: no EMAIL binding",
			status: "NO_BINDING",
		});
	});

	it("gives up after 10 seconds, and a refusal after that is harmless", async () => {
		vi.useFakeTimers();
		let refuse: (reason: unknown) => void = () => {};
		const send = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
		let error: EmailSendError | undefined;
		const done = failed(send).then((thrown) => {
			error = thrown;
		});
		await vi.advanceTimersByTimeAsync(9_999);
		expect(error).toBeUndefined();
		await vi.advanceTimersByTimeAsync(1);
		await done;
		expect(error?.message).toBe("Failed to send email: no response within 10s");
		expect(error?.status).toBeUndefined();
		expect(send).toHaveBeenCalledOnce();
		// Vitest fails the run on an unhandled rejection.
		refuse(new Error("too late"));
		await vi.advanceTimersByTimeAsync(0);
	});

	it("leaves no timer behind a finished send", async () => {
		vi.useFakeTimers();
		await service(async () => {}).send(message);
		expect(vi.getTimerCount()).toBe(0);
	});
});
