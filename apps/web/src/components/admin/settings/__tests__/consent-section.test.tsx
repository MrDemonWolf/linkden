import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsentSection, consentErrors } from "../consent-section";

function props() {
	return {
		enabled: true,
		bannerText: "Our saved custom message",
		privacyUrl: "https://example.com/privacy",
		categories: { analytics: true, marketing: true, functional: false },
		onEnabledChange: vi.fn(),
		onBannerTextChange: vi.fn(),
		onPrivacyUrlChange: vi.fn(),
		onCategoriesChange: vi.fn(),
	};
}

afterEach(cleanup);

describe("ConsentSection", () => {
	it("offers embedded-media settings without retired analytics controls or changing custom text", () => {
		const options = props();
		render(<ConsentSection {...options} />);
		expect(screen.queryByRole("switch", { name: /analytics/i })).toBeNull();
		expect((screen.getByLabelText("Banner text") as HTMLTextAreaElement).value).toBe(
			options.bannerText,
		);
		expect(
			screen.getByText(
				"Lets visitors allow YouTube, Spotify and other embeds. When off, the banner stays hidden and each embed waits for its own Load button.",
			),
		).toBeTruthy();
		fireEvent.click(screen.getByRole("switch", { name: "Embedded media" }));
		expect(options.onCategoriesChange).toHaveBeenCalledWith({
			...options.categories,
			functional: true,
		});
		expect(options.onBannerTextChange).not.toHaveBeenCalled();
		expect(options.onPrivacyUrlChange).not.toHaveBeenCalled();
	});

	it("shows the message that a blank field gives", () => {
		render(<ConsentSection {...props()} bannerText="" />);
		const box = screen.getByLabelText("Banner text");
		const message =
			"Embedded videos and music may use third-party cookies. Choose whether to load embedded media. LinkDen does not track profile views or button clicks.";
		expect(
			(box.getAttribute("aria-describedby") ?? "")
				.split(" ")
				.map((id) => document.getElementById(id)?.textContent)
				.join(" "),
		).toContain(`Leave blank to use this message:${message}`);
		expect(box.hasAttribute("placeholder")).toBe(false);
		// The banner holds the same words.
		const banner = readFileSync(
			resolve(process.cwd(), "apps/web/src/components/public/consent-banner.tsx"),
			"utf8",
		);
		expect(banner.replace(/\s+/g, " ")).toContain(message);
	});

	it("says that Essential is always on", () => {
		render(<ConsentSection {...props()} />);
		const essential = screen.getByRole("switch", { name: "Essential" });
		expect(essential.hasAttribute("disabled") || essential.hasAttribute("data-disabled")).toBe(
			true,
		);
		expect(
			document.getElementById(essential.getAttribute("aria-describedby") ?? "")?.textContent,
		).toBe("Always on. Remembers the choice a visitor makes here.");
	});

	it("explains that turning the banner off allows embeds without a prompt", () => {
		const options = { ...props(), enabled: false };
		render(<ConsentSection {...options} />);
		expect(
			screen.getByText(
				"Embeds load without asking. Check whether your local privacy law allows that.",
			),
		).toBeTruthy();
		expect(screen.queryByRole("switch", { name: "Embedded media" })).toBeNull();
		expect(screen.queryByLabelText("Banner text")).toBeNull();
		fireEvent.click(screen.getByRole("switch", { name: "Show privacy banner" }));
		expect(options.onEnabledChange.mock.calls[0]?.[0]).toBe(true);
	});

	it("shows the messages it is given and adds https:// when the link is left", () => {
		const options = { ...props(), privacyUrl: "example.com", touch: vi.fn() };
		render(<ConsentSection {...options} errors={{ consentPrivacyUrl: "Enter a web address" }} />);
		const link = screen.getByLabelText("Privacy policy link");
		expect(link.getAttribute("aria-invalid")).toBe("true");
		expect(screen.getByText("Enter a web address")).toBeTruthy();
		fireEvent.blur(link);
		expect(options.onPrivacyUrlChange).toHaveBeenCalledWith("https://example.com");
		expect(options.touch).toHaveBeenCalledWith("consentPrivacyUrl", "Privacy policy link");
	});

	it("finds a wrong link and a long text only while the banner is on", () => {
		const wrong = { enabled: true, bannerText: "a".repeat(5000), privacyUrl: "nope" };
		expect(Object.keys(consentErrors(wrong))).toEqual(["consentBannerText", "consentPrivacyUrl"]);
		expect(consentErrors({ ...wrong, enabled: false })).toEqual({});
		// Most emoji are two characters for the server, which would cut off the end.
		const emoji = { enabled: true, bannerText: "🐺".repeat(251), privacyUrl: "" };
		expect(consentErrors(emoji)).toEqual({
			consentBannerText: "Shorten this to 500 characters or fewer.",
		});
	});

	it("refuses a login in a new link, not in the one already saved", () => {
		const login = "https://ada:secret@example.com/p";
		const values = { enabled: true, bannerText: "", privacyUrl: login };
		expect(consentErrors(values)).toEqual({
			consentPrivacyUrl: "Take out the part before the @ in this link.",
		});
		expect(consentErrors(values, login)).toEqual({});
	});
});
