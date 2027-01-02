import { afterEach, expect, it, vi } from "vitest";
import { saveFile } from "../save-file";

afterEach(() => vi.restoreAllMocks());

it("downloads the file under its name and lets go of its address", () => {
	// jsdom has neither, and opens no address.
	URL.createObjectURL = vi.fn(() => "blob:file");
	URL.revokeObjectURL = vi.fn();
	const saved: string[] = [];
	vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
		this: HTMLAnchorElement,
	) {
		saved.push(this.href, this.download);
	});
	const file = new Blob(["x"]);
	saveFile(file, "note.txt");
	expect(saved).toEqual(["blob:file", "note.txt"]);
	expect(URL.createObjectURL).toHaveBeenCalledWith(file);
	expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:file");
});
