import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CAPTCHA_VERIFY_URLS,
	EXPECTED_CAPTCHA_ACTION,
} from "../../../../../../packages/api/src/utils/captcha";
import { isCaptchaRequired, resolveCaptchaProvider } from "../../../lib/contact-form";
import {
	CAPTCHA_ACTION,
	CaptchaWidget,
	captchaRenderParams,
	captchaScriptUrl,
	loadCaptchaApi,
} from "../captcha-widget";

const w = window as unknown as Record<string, unknown>;

/** The injected provider script, and a way to "load" it (calls its onload callback). */
function injectedScript(provider: string) {
	const script = [
		...document.head.querySelectorAll<HTMLScriptElement>(`script[src*="${provider}"]`),
	].at(-1);
	if (!script) throw new Error(`no ${provider} script injected`);
	const callback = new URL(script.src).searchParams.get("onload") ?? "";
	return { script, load: () => (w[callback] as () => void)() };
}

describe("CAPTCHA wiring parity with the server", () => {
	it("binds the widget to the action the server verifies", () => {
		expect(CAPTCHA_ACTION).toBe(EXPECTED_CAPTCHA_ACTION);
	});

	it("can render every provider the server can verify", () => {
		for (const provider of Object.keys(CAPTCHA_VERIFY_URLS)) {
			expect(resolveCaptchaProvider(provider, "site-key")).toBe(provider);
		}
	});
});

describe("provider resolution", () => {
	it("knows when the server will demand a token", () => {
		expect(isCaptchaRequired("turnstile")).toBe(true);
		expect(isCaptchaRequired("none")).toBe(false);
		expect(isCaptchaRequired(undefined)).toBe(false);
	});

	it("renders nothing without a site key or for an unknown provider", () => {
		expect(resolveCaptchaProvider("turnstile", null)).toBeNull();
		expect(resolveCaptchaProvider("none", "k")).toBeNull();
		expect(resolveCaptchaProvider("friendlycaptcha", "k")).toBeNull();
	});

	it("loads each provider's explicit-render script with an onload callback", () => {
		expect(captchaScriptUrl("turnstile", "cb")).toBe(
			"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=cb",
		);
		expect(captchaScriptUrl("recaptcha", "cb")).toMatch(
			/^https:\/\/www\.google\.com\/recaptcha\/api\.js\?render=explicit&onload=cb$/,
		);
		expect(captchaScriptUrl("hcaptcha", "cb")).toMatch(
			/^https:\/\/js\.hcaptcha\.com\/1\/api\.js\?/,
		);
	});

	it("sends the action with Turnstile and reports expiry as no token", () => {
		const onToken = vi.fn();
		const params = captchaRenderParams("turnstile", { siteKey: "k", theme: "dark", onToken });
		expect(params).toMatchObject({ sitekey: "k", theme: "dark", action: "contact" });
		(params.callback as (t: string) => void)("tok");
		(params["expired-callback"] as () => void)();
		expect(onToken.mock.calls).toEqual([["tok"], [null]]);
		expect(
			captchaRenderParams("hcaptcha", { siteKey: "k", theme: "light", onToken }),
		).not.toHaveProperty("action");
	});
});

describe("loadCaptchaApi / CaptchaWidget", () => {
	afterEach(() => {
		cleanup();
		vi.useRealTimers();
		for (const s of document.head.querySelectorAll("script")) s.remove();
		delete document.documentElement.dataset.ldMode;
		delete w.turnstile;
		delete w.grecaptcha;
		delete w.hcaptcha;
	});
	const group = () => screen.getByRole("group", { name: "Spam check" });
	/** The alert is always there; it speaks when it gets text. */
	const alerts = () => screen.getAllByRole("alert").filter((el) => el.textContent);

	it("retries after a failed script load instead of caching the failure", async () => {
		const first = loadCaptchaApi("hcaptcha");
		const { script } = injectedScript("hcaptcha");
		script.onerror?.(new Event("error"));
		await expect(first).rejects.toThrow(/failed to load/);
		expect(document.head.querySelector('script[src*="hcaptcha"]')).toBeNull();

		const second = loadCaptchaApi("hcaptcha");
		w.hcaptcha = { render: vi.fn(() => "id") };
		injectedScript("hcaptcha").load();
		await expect(second).resolves.toBe(w.hcaptcha);
	});

	it("says after 15 seconds that it didn't load, and Try again asks for it anew", async () => {
		vi.useFakeTimers();
		render(<CaptchaWidget id="cap" provider="recaptcha" siteKey="k" onToken={vi.fn()} />);
		// The same element all along: a message is read out when it fills one that is there.
		const alert = screen.getByRole("alert");
		const message = /^The spam check didn't load\. Your message is still here\./;
		await act(() => vi.advanceTimersByTimeAsync(14_900));
		expect(alert).toBeEmptyDOMElement();
		await act(() => vi.advanceTimersByTimeAsync(200));
		expect(alert).toHaveTextContent(message);
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(alert).toBeEmptyDOMElement();
		await act(() => vi.advanceTimersByTimeAsync(15_100));
		expect(alert).toHaveTextContent(message);
		w.grecaptcha = { render: vi.fn(() => "id") };
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(alert).toBeEmptyDOMElement();
		expect(group()).toHaveFocus();
		await act(async () => injectedScript("recaptcha").load());
		expect((w.grecaptcha as { render: unknown }).render).toHaveBeenCalledOnce();
	});

	it("a late error of the first script leaves the second one's answer alone", async () => {
		// Its own copy: the page keeps a script that an earlier test has loaded.
		vi.resetModules();
		const { CaptchaWidget: Fresh } = await import("../captcha-widget");
		vi.useFakeTimers();
		render(<Fresh id="cap" provider="recaptcha" siteKey="k" onToken={vi.fn()} />);
		const first = injectedScript("recaptcha");
		await act(() => vi.advanceTimersByTimeAsync(15_100));
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		const second = injectedScript("recaptcha");
		expect(second.script).not.toBe(first.script);
		await act(async () => first.script.onerror?.(new Event("error")));
		w.grecaptcha = { render: vi.fn(() => "id") };
		await act(async () => second.load());
		expect((w.grecaptcha as { render: unknown }).render).toHaveBeenCalledOnce();
		expect(alerts()).toEqual([]);
	});

	it.each([
		["the script", "Try again"],
		["the script", "Send"],
		["an answer", "Try again"],
		["an answer", "Send"],
	])("%s that comes late, with focus on %s, leaves nobody without focus", async (what, focused) => {
		vi.resetModules();
		const { CaptchaWidget: Fresh } = await import("../captcha-widget");
		vi.useFakeTimers();
		let params: Record<string, (token?: string) => void> = {};
		w.grecaptcha = {
			render: (_: HTMLElement, given: typeof params) => {
				params = given;
			},
		};
		render(
			<>
				<Fresh id="cap" provider="recaptcha" siteKey="k" onToken={vi.fn()} />
				<button type="button">Send</button>
			</>,
		);
		const { load } = injectedScript("recaptcha");
		const alert = screen.getByRole("alert");
		expect(alert).toBeEmptyDOMElement();
		if (what === "an answer") {
			await act(async () => load());
			act(() => params["error-callback"]?.());
		} else await act(() => vi.advanceTimersByTimeAsync(15_100));
		expect(alert).not.toBeEmptyDOMElement();
		screen.getByRole("button", { name: focused }).focus();
		await act(async () => (what === "an answer" ? params.callback?.("token") : load()));
		expect(alert).toBeEmptyDOMElement();
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		expect(
			focused === "Send" ? screen.getByRole("button", { name: "Send" }) : group(),
		).toHaveFocus();
	});

	/** Two forms wait for one script; the first gives up on it and asks for a second. */
	async function twoFormsAndARetry() {
		vi.resetModules();
		const { CaptchaWidget: Fresh } = await import("../captcha-widget");
		vi.useFakeTimers();
		render(<Fresh id="a" provider="recaptcha" siteKey="k" onToken={vi.fn()} />);
		const first = injectedScript("recaptcha");
		await act(() => vi.advanceTimersByTimeAsync(10_000));
		render(<Fresh id="b" provider="recaptcha" siteKey="k" onToken={vi.fn()} />);
		expect(injectedScript("recaptcha").script).toBe(first.script);
		await act(() => vi.advanceTimersByTimeAsync(5_100));
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		const second = injectedScript("recaptcha");
		expect(second.script).not.toBe(first.script);
		const render$ = vi.fn((_el: HTMLElement) => "id");
		w.grecaptcha = { render: render$ };
		const drawnIn = () => render$.mock.calls.map(([el]) => el.closest('[role="group"]')?.id).sort();
		return { first, second, drawnIn };
	}

	it("one form's Try again doesn't cut off another that waits for the first script", async () => {
		const { first, drawnIn } = await twoFormsAndARetry();
		await act(async () => first.load());
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		expect(drawnIn()).toEqual(["a", "b"]);
		expect(alerts()).toEqual([]);
	});

	it("a failed second script leaves the first one's callback in place", async () => {
		const { first, second, drawnIn } = await twoFormsAndARetry();
		await act(async () => second.script.onerror?.(new Event("error")));
		await act(async () => first.load());
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		expect(drawnIn()).toEqual(["b"]);
		// Only the form whose own script failed says so.
		expect(alerts().map((el) => el.id)).toEqual(["a-load-error"]);
	});

	it("a check that was taken away can't clear a new answer", async () => {
		const seen: Record<string, () => void>[] = [];
		w.grecaptcha = {
			render: (_: HTMLElement, params: Record<string, () => void>) => seen.push(params),
		};
		const onToken = vi.fn();
		vi.resetModules();
		const { CaptchaWidget: Fresh } = await import("../captcha-widget");
		const check = (key: number) => (
			<Fresh key={key} id="cap" provider="recaptcha" siteKey="k" onToken={onToken} />
		);
		const { rerender } = render(check(1));
		await act(async () => injectedScript("recaptcha").load());
		await waitFor(() => expect(seen).toHaveLength(1));
		rerender(check(2));
		await waitFor(() => expect(seen).toHaveLength(2));
		act(() => (seen[1]!.callback as unknown as (t: string) => void)("new"));
		act(() => seen[0]!["expired-callback"]!());
		expect(onToken.mock.calls).toEqual([["new"]]);
	});

	it("gives the 300px check the form's side padding, then lets its row scroll", async () => {
		vi.resetModules();
		const { CaptchaWidget: Fresh } = await import("../captcha-widget");
		const render$ = vi.fn((_el: HTMLElement) => "id");
		w.grecaptcha = { render: render$ };
		render(<Fresh id="cap" provider="recaptcha" siteKey="k" onToken={vi.fn()} />);
		await act(async () => injectedScript("recaptcha").load());
		const row = render$.mock.calls[0]![0].closest(".overflow-x-auto")!;
		expect(row.className).toMatch(/(^| )mx-\[max\(-1\*var\(--ld-form-side\)/);
		expect(group()).toContainElement(row as HTMLElement);
	});

	it("names the box that gets focus and ties both messages to it", async () => {
		const { rerender } = render(
			<CaptchaWidget id="cap" provider="hcaptcha" siteKey="k" onToken={vi.fn()} />,
		);
		expect(group()).toHaveAttribute("id", "cap");
		expect(group().tabIndex).toBe(-1);
		expect(group()).not.toHaveAttribute("aria-describedby");
		rerender(
			<CaptchaWidget
				id="cap"
				provider="hcaptcha"
				siteKey="k"
				onToken={vi.fn()}
				error="Complete the spam check."
			/>,
		);
		expect(group()).toHaveAttribute("aria-describedby", "cap-error");
		expect(document.getElementById("cap-error")?.textContent).toBe("Complete the spam check.");
	});

	it("renders the provider widget with the public site key and relays its token", async () => {
		const render$ = vi.fn((_el: HTMLElement, params: Record<string, unknown>) => {
			(params.callback as (t: string) => void)("solved");
			return "widget-1";
		});
		const remove = vi.fn();
		w.turnstile = { render: render$, remove };
		document.documentElement.dataset.ldMode = "dark";
		const onToken = vi.fn();
		const { unmount } = render(
			<CaptchaWidget id="cap" provider="turnstile" siteKey="public-key" onToken={onToken} />,
		);
		act(() => injectedScript("turnstile").load());

		await waitFor(() => expect(onToken).toHaveBeenCalledWith("solved"));
		expect(render$.mock.calls[0]?.[1]).toMatchObject({
			sitekey: "public-key",
			theme: "dark",
			action: "contact",
		});
		// A new mode must not throw a solved check away.
		await act(async () => {
			document.documentElement.dataset.ldMode = "light";
		});
		expect(render$).toHaveBeenCalledOnce();
		// The service reports an error of its own.
		act(render$.mock.calls[0]![1]["error-callback"] as () => void);
		expect(onToken).toHaveBeenLastCalledWith(null);
		expect(group()).toHaveAttribute("aria-describedby", "cap-load-error");
		unmount();
		expect(remove).toHaveBeenCalledWith("widget-1");
	});
});
