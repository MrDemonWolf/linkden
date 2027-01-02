import { afterEach, describe, expect, it, vi } from "vitest";
import { renderContactEmail } from "../render";
import { createEmailService, EmailSendError, type EmailService } from "../service";
import { type EmailTransport, resolveEmailTransport } from "../transport";

afterEach(() => vi.unstubAllGlobals());

const message = { to: "admin@example.com", subject: "Hi", html: "<p>hi</p>", text: "hi" };

const resend = (apiKey: string, from: string) =>
	createEmailService({ provider: "resend", apiKey, from });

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
		const send = resend("re_secret", "me@example.com").send(message);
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
			resend("re_key", "me@example.com").send({
				...message,
				replyTo: "ada@example.com",
			}),
		).rejects.toThrow(
			new EmailSendError(
				"Failed to send email (403): You can only send testing emails to your own email address ([address]). reply_to [address] is not allowed, verify example.com.",
				403,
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
		await expect(resend("bad", "me@example.com").send(message)).rejects.toThrow(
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
		await expect(resend("re_key", "me@example.com").send(message)).rejects.toThrow(
			"Failed to send email: no response within 10s",
		);
	});
});

const FROM = "Rowan <me@example.com>";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const KEYS = { resend: "re_planted", brevo: "xkeysib-planted", cloudflare: "cf-planted" };
const TRANSPORTS: EmailTransport[] = [
	{ provider: "resend", apiKey: KEYS.resend, from: FROM },
	{ provider: "brevo", apiKey: KEYS.brevo, from: FROM },
	{ provider: "cloudflare", apiKey: KEYS.cloudflare, accountId: ACCOUNT, from: FROM },
];
const [, BREVO, CLOUDFLARE] = TRANSPORTS as [EmailTransport, EmailTransport, EmailTransport];
const NEW_SERVICES = [BREVO, CLOUDFLARE];
const CLOUDFLARE_URL = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/email/sending/send`;

function answerWith(answer: () => Response | Promise<Response>) {
	const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => answer());
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}
const json = (body: unknown, status = 200) => Response.json(body, { status, statusText: "" });
const ok = () => json({ success: true, result: {} });

async function requestOf(
	transport: EmailTransport,
	email = message as Parameters<EmailService["send"]>[0],
) {
	const fetchMock = answerWith(ok);
	await createEmailService(transport).send(email);
	expect(fetchMock).toHaveBeenCalledOnce();
	const [url, { body, ...init }] = fetchMock.mock.calls[0] ?? ["", {} as RequestInit];
	return { url, init, text: String(body), body: JSON.parse(String(body)) };
}

async function failure(transport: EmailTransport): Promise<Error> {
	const result = await createEmailService(transport)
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
			cloudflare_email_token: KEYS.cloudflare,
			cloudflare_account_id: ACCOUNT,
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

describe("Brevo and Cloudflare requests", () => {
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

	it("posts what Cloudflare documents", async () => {
		const { url, init, body } = await requestOf(CLOUDFLARE, email);
		expect(url).toBe(CLOUDFLARE_URL);
		expect(init.headers).toStrictEqual({
			"Content-Type": "application/json",
			"User-Agent": "LinkDen",
			Authorization: `Bearer ${KEYS.cloudflare}`,
		});
		expect(body).toStrictEqual({
			from: { address: "me@example.com", name: "Rowan" },
			to: "admin@example.com",
			reply_to: "ada@example.com",
			subject: "Hi Bcc: x@evil.example",
			html: "<p>hi</p>",
			text: "hi",
		});
	});

	it("leaves out a name and a reply address that are not there, and cuts a long name", async () => {
		const plain = await requestOf({ ...BREVO, from: "me@example.com" });
		expect(plain.body.sender).toStrictEqual({ email: "me@example.com" });
		expect(plain.body).not.toHaveProperty("replyTo");
		const cloudflare = await requestOf({ ...CLOUDFLARE, from: "me@example.com" });
		expect(cloudflare.body.from).toStrictEqual({ address: "me@example.com" });
		expect(cloudflare.body).not.toHaveProperty("reply_to");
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
		for (const transport of [TRANSPORTS[0] as EmailTransport, CLOUDFLARE]) {
			const { body } = await requestOf(transport, { ...message, ...rendered });
			expect(body).toMatchObject(rendered);
		}
	});
});

describe.each(TRANSPORTS)("$provider", (transport) => {
	it("gives its key to its own API only, and follows no redirect", async () => {
		const { url, init, body } = await requestOf(transport);
		expect(new URL(url).host).toBe(
			{ resend: "api.resend.com", brevo: "api.brevo.com", cloudflare: "api.cloudflare.com" }[
				transport.provider
			],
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
		answerWith(() => json({ code: text, message: text, errors: [{ message: text }] }, status));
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

describe("the reason of Brevo and Cloudflare", () => {
	it("is the machine code, never the sentence beside it", async () => {
		answerWith(() => json({ code: "not_enough_credits", message: "Ada wrote: hi!" }, 402));
		expect((await failure(BREVO)).message).toBe("Failed to send email (402): not_enough_credits");
		const message = "email.sending.error.email.sender_not_configured";
		answerWith(() => json({ success: false, errors: [{ code: 10204, message }] }, 403));
		expect((await failure(CLOUDFLARE)).message).toBe(`Failed to send email (403): ${message}`);
	});

	it.each(NEW_SERVICES)(
		"is never a sentence in the place of $provider's code",
		async (transport) => {
			const text = "Refused: Ada wrote <b>hi</b>!";
			answerWith(() => json({ code: text, errors: [{ message: text }] }, 400));
			expect((await failure(transport)).message).toBe(
				"Failed to send email (400): no reason given",
			);
		},
	);

	it.each([
		`Key ${KEYS.cloudflare} on ${ACCOUNT} says Hello from Ada Lovelace`,
		"Hello from Ada Lovelace",
		ACCOUNT,
	])("is never words without a mark, or the account ID, from Cloudflare: %s", async (text) => {
		const refused = { success: false, errors: [{ message: text }] };
		answerWith(() => json(refused, 403));
		expect((await failure(CLOUDFLARE)).message).toBe("Failed to send email (403): no reason given");
		answerWith(() => json(refused));
		expect((await failure(CLOUDFLARE)).message).toBe("Failed to send email: no reason given");
	});

	it("may hold spaces from Brevo, whose documented codes do", async () => {
		answerWith(() => json({ code: "Insufficient credits" }, 402));
		expect((await failure(BREVO)).message).toBe("Failed to send email (402): Insufficient credits");
	});

	it.each(NEW_SERVICES)("is a fixed word when $provider can't be reached", async (transport) => {
		answerWith(() => {
			throw new TypeError(`Invalid header ${transport.apiKey} for ${CLOUDFLARE_URL}`);
		});
		expect((await failure(transport)).message).toBe("Failed to send email: network error");
	});

	it("cuts the key out of what the runtime says about a call to Resend", async () => {
		answerWith(() => {
			throw new TypeError("Invalid header: Bearer re_planted");
		});
		// A pasted space at the end is not in what the runtime repeats.
		const transport = { ...(TRANSPORTS[0] as EmailTransport), apiKey: "re_planted " };
		expect((await failure(transport)).message).toBe(
			"Failed to send email: Invalid header: Bearer [key]",
		);
	});
});

describe("a 200 from Cloudflare", () => {
	const answer = (result: object, rest: object = {}) => ({
		success: true,
		errors: [],
		messages: [],
		result: {
			message_id: "<id@example.com>",
			delivered: [],
			permanent_bounces: [],
			queued: [],
			suppressed_recipients: [],
			...result,
		},
		...rest,
	});
	const address = ["admin@example.com"];

	it.each([
		["bounced", answer({ permanent_bounces: address }), "the address bounced"],
		[
			"suppressed",
			answer({ suppressed_recipients: address }),
			"the address is on the suppression list",
		],
		// Longer than the cap on an error body: cut, it would not parse and count as sent.
		[
			"bounced in a long answer",
			answer({ message_id: "x".repeat(600), permanent_bounces: address }),
			"the address bounced",
		],
		["no success", { success: false, errors: [], result: null }, "no reason given"],
	])("is a failure: %s", async (_name, body, reason) => {
		answerWith(() => json(body));
		expect((await failure(CLOUDFLARE)).message).toBe(`Failed to send email: ${reason}`);
	});

	it.each([
		["queued", () => json(answer({ queued: address }))],
		["delivered", () => json(answer({ delivered: address }))],
		["unreadable", () => new Response("<html>")],
		["empty", () => new Response(null)],
	])("counts as sent: %s", async (_name, response) => {
		answerWith(response);
		await expect(createEmailService(CLOUDFLARE).send(message)).resolves.toBeUndefined();
	});
});
