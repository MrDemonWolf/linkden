import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { InlineCode } from "../inline-code";

it("keeps the name whole when copied", () => {
	const { container } = render(<InlineCode>BETTER_AUTH_SECRET</InlineCode>);
	expect(container.textContent).toBe("BETTER_AUTH_SECRET");
	expect(container.querySelectorAll("wbr")).toHaveLength(2);
});

it("leaves highlighted code alone", () => {
	const { container } = render(
		<InlineCode>
			<span>BETTER_AUTH_SECRET</span>
		</InlineCode>,
	);
	expect(container.querySelector("wbr")).toBeNull();
});
