import { describe, expect, it } from "vitest";
import { requestMeta } from "../utils/request-meta";

describe("requestMeta", () => {
	it("takes only the IP address", () => {
		const h = new Headers({
			"cf-connecting-ip": "203.0.113.9",
			"cf-ipcountry": "US",
			"user-agent": "Mozilla/5.0 (X) Chrome/120.0.0.0 Safari/537.36",
			referer: "https://ref.example.com/page",
		});
		expect(requestMeta(h)).toEqual({ ip: "203.0.113.9" });
	});

	it("returns an empty IP when the edge header is absent", () => {
		expect(requestMeta(new Headers())).toEqual({ ip: "" });
	});
});
