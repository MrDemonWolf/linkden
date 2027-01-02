"use client";

import { getContrastRatio } from "@linkden/ui/color-contrast";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { InputGroup, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import { normalizeHex } from "@/lib/validate";

const NOT_A_COLOR = "Enter a color code, like #0FACED, or pick a color with the square.";
/** WCAG 2.2: text needs 4.5:1 (1.4.3), a filled shape 3:1 (1.4.11). */
const NEEDED = { text: 4.5, fill: 3 } as const;
const FIXES = [
	{ name: "black", hex: "#000000" },
	{ name: "white", hex: "#FFFFFF" },
];

interface ContrastCheck {
	hex: string;
	/** Ends the sentence, such as "your light background" or "the pass background". */
	label: string;
}

interface ColorFieldProps {
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
	/** The theme's color. The swatch shows it while the field is empty. */
	presetValue?: string;
	/** What an empty field stands for: the words in it and on Reset. */
	presetName?: "theme color" | "pass default";
	hint?: React.ReactNode;
	/** The form's error for a value that is not a color. */
	error?: string;
	/** The form's `touch`. */
	onBlur?: () => void;
	/** The colors this one is drawn on. Help only: it never blocks a save. */
	contrastChecks?: ContrastCheck[];
	/** What the color is for. A fill needs less contrast: the page changes text and marks itself. */
	contrastFor?: keyof typeof NEEDED;
	/** The id of a note outside the field that is about this color. */
	describedBy?: string;
}

/** Rounded down, so a color that just misses never reads as "4.5:1, needs 4.5:1". */
const ratioText = (ratio: number) => (Math.floor(ratio * 10) / 10).toFixed(1);

function contrastLines(hex: string, checks: ContrastCheck[], use: keyof typeof NEEDED) {
	const verb = use === "fill" ? "see" : "read";
	const results = checks.map((check) => {
		const ratio = getContrastRatio(hex, check.hex);
		return { ...check, ratio, passes: ratio >= NEEDED[use] };
	});
	const labels = checks.map((check) => check.label);
	const isBothModes =
		labels.length === 2 &&
		labels.includes("your light background") &&
		labels.includes("your dark background");
	if (isBothModes && results.every((result) => result.passes)) {
		return [{ text: `Easy to ${verb} on your light and dark backgrounds.`, passes: true }];
	}
	return results.map(({ label, ratio, passes }) => {
		if (passes) return { passes, text: `Easy to ${verb} on ${label}.` };
		const numbers = use === "text" ? ` (${ratioText(ratio)}:1, needs 4.5:1)` : "";
		return { passes, text: `Hard to ${verb} on ${label}${numbers}.` };
	});
}

/** The way out of a fill that is hard to see: only what can pass on every background it fails on. */
function fillAdvice(hex: string, checks: ContrastCheck[]) {
	const failed = checks.filter((check) => getContrastRatio(hex, check.hex) < NEEDED.fill);
	const [canDarken, canLighten] = FIXES.map((end) =>
		failed.every((check) => getContrastRatio(end.hex, check.hex) >= NEEDED.fill),
	);
	if (canDarken === canLighten) return "a lighter or darker";
	return canLighten ? "a lighter" : "a darker";
}

/**
 * A color as hex text, with the browser's color picker on the swatch. Empty means
 * the theme's color. A short or bare hex becomes `#AABBCC` when the field is left;
 * the form calls `normalizeHex` again before it validates.
 */
export function ColorField({
	id,
	label,
	value,
	onChange,
	presetValue,
	presetName = "theme color",
	hint,
	error,
	onBlur,
	contrastChecks = [],
	contrastFor = "text",
	describedBy,
}: ColorFieldProps) {
	const input = useRef<HTMLInputElement>(null);
	const [hasLeft, setHasLeft] = useState(false);
	const hex = normalizeHex(value);
	const swatch = hex ?? normalizeHex(presetValue ?? "");

	// A form that passes neither `error` nor `onBlur` has no error of its own yet.
	const isUnmanaged = error === undefined && onBlur === undefined;
	const showsOwn = isUnmanaged && hasLeft && value.trim() !== "" && !hex;

	const checks = contrastChecks.flatMap((check) => {
		const background = normalizeHex(check.hex);
		return background ? [{ ...check, hex: background }] : [];
	});
	const lines = hex ? contrastLines(hex, checks, contrastFor) : [];
	const lineId = (index: number) => `${id}-contrast-${index}`;
	const hasFailed = lines.some((line) => !line.passes);
	const hasAdvice = hex !== null && hasFailed && contrastFor === "fill";
	const fix =
		contrastFor === "text"
			? FIXES.find((color) =>
					checks.every((check) => getContrastRatio(color.hex, check.hex) >= NEEDED.text),
				)
			: undefined;

	const set = (next: string) => {
		setHasLeft(false);
		onChange(next);
	};

	return (
		<div className="@container/color-field flex min-w-0 flex-col gap-2">
			<FormField
				id={id}
				label={label}
				hint={hint}
				error={error ?? (showsOwn ? NOT_A_COLOR : undefined)}
				onBlur={onBlur}
			>
				{(control) => (
					// Large text on a small screen: the value goes under the swatch and Reset.
					<InputGroup className="@max-[12rem]/color-field:h-auto @max-[12rem]/color-field:flex-wrap @max-[12rem]/color-field:justify-between">
						{/* Not in an InputGroupAddon: a click there would focus the text field. */}
						<input
							type="color"
							value={swatch ?? "#FFFFFF"}
							onChange={(event) => set(event.target.value.toUpperCase())}
							aria-label={`${label.replace(/ color$/, "")} color picker`}
							aria-describedby={describedBy}
							// The input can't be empty, so white would look like a choice.
							className={cn(
								"ms-1 size-7 shrink-0 cursor-pointer appearance-none rounded-sm bg-transparent focus-ring pointer-coarse:-ms-px pointer-coarse:size-11 pointer-coarse:p-1.5 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border [&::-moz-color-swatch]:border-solid [&::-moz-color-swatch]:border-input-border [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border [&::-webkit-color-swatch]:border-solid [&::-webkit-color-swatch]:border-input-border",
								!swatch &&
									"[&::-moz-color-swatch]:border-dashed [&::-moz-color-swatch]:bg-transparent! [&::-moz-color-swatch]:bg-none! [&::-webkit-color-swatch]:border-dashed [&::-webkit-color-swatch]:bg-transparent!",
							)}
						/>
						<InputGroupInput
							{...control}
							ref={input}
							value={value}
							onChange={(event) => set(event.target.value)}
							onBlur={(event) => {
								setHasLeft(true);
								if (hex && hex !== value) onChange(hex);
								control.onBlur(event);
							}}
							aria-describedby={
								[
									describedBy,
									control["aria-describedby"],
									...lines.map((_, index) => lineId(index)),
									hasAdvice && `${id}-advice`,
								]
									.filter(Boolean)
									.join(" ") || undefined
							}
							placeholder={presetName === "pass default" ? "Pass default" : "Theme color"}
							autoComplete="off"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							className="px-2 font-mono placeholder:font-sans @max-[12rem]/color-field:order-last @max-[12rem]/color-field:h-(--control-height) @max-[12rem]/color-field:basis-full"
						/>
						{value !== "" && (
							<InputGroupButton
								aria-label={`Reset ${label} to the ${presetName}`}
								onClick={() => {
									set("");
									input.current?.focus();
								}}
							>
								Reset
							</InputGroupButton>
						)}
					</InputGroup>
				)}
			</FormField>
			{lines.map(({ text, passes }, index) => {
				const Icon = passes ? CircleCheck : TriangleAlert;
				return (
					<p key={text} id={lineId(index)} className="flex gap-2 text-helper text-muted-foreground">
						<Icon
							className={
								passes
									? "mt-0.5 size-3.5 shrink-0 text-success"
									: "mt-0.5 size-3.5 shrink-0 text-warning"
							}
							aria-hidden="true"
						/>
						<span className="min-w-0">{text}</span>
					</p>
				);
			})}
			{hasFailed && fix && (
				<Button
					variant="outline"
					size="sm"
					className="self-start"
					aria-label={`Use ${fix.name} for ${label}`}
					onClick={() => {
						set(fix.hex);
						input.current?.focus();
					}}
				>
					Use {fix.name}
				</Button>
			)}
			{hasAdvice && (
				<p id={`${id}-advice`} className="text-helper text-muted-foreground">
					Buttons keep this color and get a thin edge. Text and small marks change so people can
					still read them. To make the buttons stand out, pick {fillAdvice(hex, checks)} color.
				</p>
			)}
		</div>
	);
}
