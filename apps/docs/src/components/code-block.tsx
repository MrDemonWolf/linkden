import { type CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { type ComponentProps, isValidElement, type ReactNode } from "react";
import { CopyBlock } from "./copy";

const textOf = (node: ReactNode): string => {
	if (typeof node === "string") return node;
	if (Array.isArray(node)) return node.map(textOf).join("");
	return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
};

/** Fumadocs makes the code a region with a Tab stop but no name: use its title, or else its first line. */
export function NamedCodeBlock({ children, ...props }: ComponentProps<typeof CodeBlock>) {
	const text = textOf(children);
	const name = props.title ?? text.trim().split("\n")[0];
	return (
		<CopyBlock
			{...props}
			text={text}
			viewportProps={{ "aria-label": name ? `Code: ${name}` : "Code" }}
		>
			<Pre>{children}</Pre>
		</CopyBlock>
	);
}
