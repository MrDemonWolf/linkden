import { afterEach, describe, expect, it, vi } from "vitest";
import { mutationErrorMessage, saveFailure, saveFailureReason } from "../mutation-error";

const api = (httpStatus: number, message: string) => ({ message, data: { httpStatus } });
const REFUSED = "The server didn't accept one of the values. Check what you entered.";

afterEach(() => vi.restoreAllMocks());

describe("saveFailureReason", () => {
	it("puts offline before every other cause", () => {
		vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		expect(saveFailureReason(api(401, "Authentication required"))).toBe("You're offline.");
	});

	it.each([
		["a 401", api(401, "Authentication required"), "You're signed out."],
		[
			"our own time limit",
			new DOMException("x", "TimeoutError"),
			"The server took too long to answer.",
		],
		[
			"an aborted request inside a tRPC error",
			{ message: "x", cause: new DOMException("x", "AbortError") },
			"The server took too long to answer.",
		],
		["no response", new TypeError("Failed to fetch"), "Check your connection."],
		["an owner-facing 4xx", api(400, "Signer key must be a PEM"), "Signer key must be a PEM."],
		["a 4xx that ends its own sentence", api(409, "Try later!"), "Try later!"],
		["a raw issue list", api(400, '[{"code":"too_big"}]'), REFUSED],
		["an error code", api(400, "BAD_REQUEST"), REFUSED],
		["a refused key", api(400, "Invalid value for consent_categories"), REFUSED],
		["a key name", api(400, 'email_enabled must be "true" or "false"'), REFUSED],
		["a block's refused settings", api(400, "config: invalid JSON"), REFUSED],
		["a refused block type", api(400, "type: unsupported block type"), REFUSED],
		[
			"a field path",
			api(400, "config.body: Too big: expected string to have <=5000 characters"),
			REFUSED,
		],
		[
			"a field path behind an owner-facing message",
			api(
				400,
				"That isn't a YouTube link. Check it, or choose another service.; config.urls.0.url: Invalid URL",
			),
			REFUSED,
		],
		[
			"a block's owner-facing message",
			api(400, "That isn't a YouTube link. Check it, or choose another service."),
			"That isn't a YouTube link. Check it, or choose another service.",
		],
		["a 5xx", api(500, "D1_ERROR: no such table"), "The server had a problem."],
		[
			"a proxy's error page",
			{ message: "Unexpected token <", meta: { response: {} } },
			"The server had a problem.",
		],
	])("has one sentence for %s", (_cause, error, reason) => {
		expect(saveFailureReason(error)).toBe(reason);
	});
});

describe("saveFailure", () => {
	it("says the work is still here and offers another try", () => {
		expect(saveFailure(new TypeError("Failed to fetch"))).toEqual({
			text: "Couldn't save. Check your connection. Your changes are still here.",
			canRetry: true,
			signIn: false,
		});
	});

	it("takes the lead of a save in two parts, and asks to sign in after a 401", () => {
		expect(saveFailure(api(401, "x"), "Contact card saved. Couldn't save branding.")).toEqual({
			text: "Contact card saved. Couldn't save branding. You're signed out.",
			canRetry: true,
			signIn: true,
		});
	});
});

it("mutationErrorMessage never shows the server's sign-in words", () => {
	expect(mutationErrorMessage(api(401, "Authentication required"), "x")).toBe("You're signed out.");
	expect(mutationErrorMessage(api(500, "secret"), "Couldn't save")).toBe("Couldn't save");
});
