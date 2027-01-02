import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NamedCodeBlock } from "../code-block";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const code = (
	<code>
		<span>bun run deploy</span>
		{"\n"}
		<span>second</span>
	</code>
);

it("says that the code was copied, or that it was not", async () => {
	const writeText = vi.fn().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
	render(<NamedCodeBlock>{code}</NamedCodeBlock>);
	const button = screen.getByRole("button", { name: "Copy code" });
	const line = screen.getByRole("status");
	await act(async () => void fireEvent.click(button));
	expect(writeText).toHaveBeenCalledWith("bun run deploy\nsecond");
	expect(line.textContent).toBe("Copied");
	writeText.mockRejectedValue(new Error("blocked"));
	await act(async () => void fireEvent.click(button));
	expect(line.textContent).toBe("Couldn't copy. Select the text instead.");
});

it("names the region after the title or the first line of the code", () => {
	render(<NamedCodeBlock>{code}</NamedCodeBlock>);
	expect(screen.getByRole("region", { name: "Code: bun run deploy" })).toBeTruthy();
	cleanup();
	render(<NamedCodeBlock title="a/b.tsx">{code}</NamedCodeBlock>);
	expect(screen.getByRole("region", { name: "Code: a/b.tsx" })).toBeTruthy();
});
