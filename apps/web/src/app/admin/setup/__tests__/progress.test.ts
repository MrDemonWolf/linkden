import { afterEach, describe, expect, it, vi } from "vitest";
import {
	clearProgress,
	loadProgress,
	PROGRESS_KEY,
	type SetupProgress,
	saveProgress,
} from "../progress";

const progress: SetupProgress = {
	step: 2,
	name: "Ada",
	displayName: "Ada L",
	bio: "Hi",
	linkTitle: "Shop",
	linkUrl: "https://example.com",
	linkId: "abc-1",
	isPageUnsaved: true,
	themePreset: "default",
};

afterEach(() => {
	vi.restoreAllMocks();
	localStorage.clear();
});

describe("setup progress", () => {
	it("comes back as it was saved, and goes when cleared", () => {
		saveProgress(progress);
		expect(loadProgress()).toEqual(progress);
		clearProgress();
		expect(loadProgress().step).toBeNull();
	});

	it("never stores the email or the password", () => {
		saveProgress({ ...progress, email: "me@example.com", password: "hunter2hunter2" } as never);
		expect(localStorage.getItem(PROGRESS_KEY)).not.toMatch(/me@example|hunter2/);
	});

	it.each(["not json", "null", "[]", '{"step":7,"name":3,"linkId":"a b","themePreset":"nope"}'])(
		"survives %s",
		(stored) => {
			localStorage.setItem(PROGRESS_KEY, stored);
			expect(loadProgress()).toMatchObject({
				step: null,
				name: "",
				linkId: null,
				themePreset: "default",
			});
		},
	);

	it.each(["dark", "corporate-classic", "hacker-terminal", "hellfire"])(
		"falls back to the default from %s, which Look does not offer",
		(themePreset) => {
			saveProgress({ ...progress, step: 3, themePreset });
			expect(loadProgress()).toMatchObject({ step: 3, themePreset: "default" });
		},
	);

	it("works without storage", () => {
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		expect(() => saveProgress(progress)).not.toThrow();
	});
});
