import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { type ComponentProps, isValidElement, type ReactNode } from "react";

const textOf = (node: ReactNode): string => {
	if (typeof node === "string") return node;
	if (Array.isArray(node)) return node.map(textOf).join("");
	return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
};

/** Fumadocs makes the code a region with a Tab stop but no name: use its title, or else its first line. */
export function NamedCodeBlock({ children, ...props }: ComponentProps<typeof CodeBlock>) {
	const name = props.title ?? textOf(children).trim().split("\n")[0];
	return (
		<CodeBlock {...props} viewportProps={{ "aria-label": name ? `Code: ${name}` : "Code" }}>
			<Pre>{children}</Pre>
		</CodeBlock>
	);
}
