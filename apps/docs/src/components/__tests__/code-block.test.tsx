import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { NamedCodeBlock } from "../code-block";

afterEach(cleanup);

it("names the region after the title or the first line of the code", () => {
	const code = (
		<code>
			<span>bun run deploy</span>
			{"\n"}
			<span>second</span>
		</code>
	);
	render(<NamedCodeBlock>{code}</NamedCodeBlock>);
	expect(screen.getByRole("region", { name: "Code: bun run deploy" })).toBeTruthy();
	cleanup();
	render(<NamedCodeBlock title="a/b.tsx">{code}</NamedCodeBlock>);
	expect(screen.getByRole("region", { name: "Code: a/b.tsx" })).toBeTruthy();
});
