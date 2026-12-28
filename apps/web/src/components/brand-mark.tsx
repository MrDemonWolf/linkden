import {
	BRAND_MARK_NAVY,
	BRAND_MARK_SKY,
	BRAND_MARK_VIEW_BOX,
} from "@linkden/ui/brand-mark.generated";

/**
 * The LinkDen mark, two chain links that cross to make a wolf's face. Original
 * artwork: see packages/ui/brand/README.md. Decorative, so every use sits beside
 * visible text. Use it at 28px or larger.
 *
 * One link is always Sky Blue. The other is navy on light grounds and Ice on dark
 * ones, and follows the colour mode. Pass `ground="dark"` where the ground is navy
 * in both modes, such as the admin sidebar.
 */
export function BrandMark({
	className,
	ground = "auto",
}: {
	className?: string;
	ground?: "auto" | "dark";
}) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox={BRAND_MARK_VIEW_BOX}
			className={className}
			aria-hidden="true"
		>
			<path className="fill-[#3AAEE3]" fillRule="evenodd" d={BRAND_MARK_SKY} />
			<path
				className={ground === "dark" ? "fill-[#EFF7FF]" : "fill-[#0A1633] dark:fill-[#EFF7FF]"}
				fillRule="evenodd"
				d={BRAND_MARK_NAVY}
			/>
		</svg>
	);
}
