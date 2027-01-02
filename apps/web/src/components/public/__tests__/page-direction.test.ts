import { describe, expect, it } from "vitest";
import { ownerWords, pageDirection, pageLanguage } from "../page-direction";

describe("page language and direction", () => {
	it.each(["ar", "he", "fa-IR", "ur", "az-Arab", "yi-Hebr"])("%s runs right to left", (tag) => {
		expect(pageDirection(tag)).toBe("rtl");
	});
	it.each(["en", "ja", "ar-Latn", "", undefined, null, '"><script>'])(
		"%s runs left to right",
		(tag) => {
			expect(pageDirection(tag)).toBe("ltr");
		},
	);
	it("lets the owner's words run their own way and marks LinkDen's as English", () => {
		expect(ownerWords("שלום", "Hello")).toEqual({ dir: "auto", children: "שלום" });
		expect(ownerWords("", "Hello")).toEqual({ lang: "en", dir: "ltr", children: "Hello" });
	});
	it("takes only spaces, and an older true or false, for no words", () => {
		for (const words of ["   ", "\n", true, false, null, undefined])
			expect(ownerWords(words, "Hello")).toEqual({ lang: "en", dir: "ltr", children: "Hello" });
		expect(ownerWords(" Hi ", "Hello")).toEqual({ dir: "auto", children: " Hi " });
		expect(ownerWords(2027, "Hello")).toEqual({ dir: "auto", children: "2027" });
	});
	it("keeps a usable tag and drops anything else", () => {
		expect(pageLanguage("pt-BR")).toBe("pt-BR");
		expect(pageLanguage('"><script>')).toBeUndefined();
		expect(pageLanguage("")).toBeUndefined();
	});
});
