import { type ComponentProps, Fragment } from "react";

/** Inline code. On phones a long setting name may wrap after an underscore (`wbr` in global.css). */
export function InlineCode({ children, ...props }: ComponentProps<"code">) {
	if (typeof children !== "string") return <code {...props}>{children}</code>;
	return (
		<code {...props}>
			{children.split(/(?<=_)/).map((part, index) => (
				<Fragment key={index}>
					{index ? <wbr /> : null}
					{part}
				</Fragment>
			))}
		</code>
	);
}
