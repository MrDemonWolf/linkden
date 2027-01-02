import { CircleAlert } from "lucide-react";
import type * as React from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Spread these on the control. Input, Textarea, Select, Checkbox and Switch all take them. */
interface FieldControlProps {
	id: string;
	"aria-invalid": true | undefined;
	/** The hint's id, then the error's id. */
	"aria-describedby": string | undefined;
	/** Given the event, it ignores focus that stays inside the same element. */
	onBlur: (event?: React.FocusEvent) => void;
}

/** With `group`: SegmentedControl, ChoiceGroup and other radiogroups are named by the label's id. */
interface GroupControlProps extends FieldControlProps {
	"aria-labelledby": string;
}

type FormFieldProps = FormFieldBaseProps &
	(
		| { group?: false; children: (control: FieldControlProps) => React.ReactNode }
		| {
				/** The control is a group of choices, not one input: the label becomes a `span`. */
				group: true;
				children: (control: GroupControlProps) => React.ReactNode;
		  }
	);

interface FormFieldBaseProps {
	/** The control's id. The label is `${id}-label`, the hint `${id}-hint`, the error `${id}-error`. */
	id: string;
	label: string;
	hint?: React.ReactNode;
	/** The message to show now. The caller decides when, such as after blur. */
	error?: string;
	/** Adds "(optional)" to the label. */
	optional?: boolean;
	/** Shown from 80% of the limit. */
	counter?: { value: string; max: number };
	/**
	 * `row` puts the label beside the control once the field is 720px wide.
	 * `switch` keeps the text left and the control right, or under the text when
	 * less than 9rem is left for it.
	 */
	layout?: "stack" | "row" | "switch";
	/** Pass the form's `touch`, so errors wait until people leave a field. */
	onBlur?: () => void;
}

/**
 * One labelled field: label, control, error, then hint and counter. The hint
 * stays when an error shows, and `aria-describedby` always names it. The error
 * has no live region of its own: the form's one status line announces an error
 * found on blur and the count found on Save.
 */
function FormField({
	id,
	label,
	hint,
	error,
	optional,
	counter,
	layout = "stack",
	onBlur,
	...rest
}: FormFieldProps) {
	const hintId = hint ? `${id}-hint` : undefined;
	const errorId = error ? `${id}-error` : undefined;
	const labelId = `${id}-label`;
	const controlProps: FieldControlProps = {
		id,
		"aria-invalid": error ? true : undefined,
		"aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined,
		onBlur: (event) => {
			if (!event?.currentTarget.contains(event.relatedTarget)) onBlur?.();
		},
	};
	const control = rest.group
		? rest.children({ ...controlProps, "aria-labelledby": labelId })
		: rest.children(controlProps);
	const labelNode = (
		<Label
			id={labelId}
			as={rest.group ? "span" : "label"}
			htmlFor={rest.group ? undefined : id}
			optional={optional}
		>
			{label}
		</Label>
	);
	const errorNode = error ? (
		<p id={errorId} data-slot="field-error" className="flex gap-2 text-helper text-destructive">
			<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
			<span className="min-w-0">{error}</span>
		</p>
	) : null;
	const showCounter = counter !== undefined && counter.value.length >= counter.max * 0.8;
	const footNode =
		hint || showCounter ? (
			<div className="flex justify-between gap-4 text-helper text-muted-foreground">
				{hint ? (
					<div id={hintId} data-slot="field-hint" className="min-w-0">
						{hint}
					</div>
				) : null}
				{showCounter ? (
					<span
						data-slot="field-counter"
						className={cn(
							"ms-auto shrink-0 tabular-nums",
							counter.value.length > counter.max && "font-medium text-destructive",
						)}
					>
						{counter.value.length}/{counter.max}
					</span>
				) : null}
			</div>
		) : null;

	if (layout === "switch") {
		return (
			<div
				data-slot="form-field"
				className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2"
			>
				<div className="flex min-w-0 grow basis-36 flex-col gap-1">
					{labelNode}
					{errorNode}
					{footNode}
				</div>
				<div className="shrink-0">{control}</div>
			</div>
		);
	}

	const messages = (
		<>
			{control}
			{errorNode}
			{footNode}
		</>
	);

	if (layout === "row") {
		return (
			<div data-slot="form-field" className="@container/field min-w-0">
				<div className="flex flex-col gap-2 @[720px]/field:grid @[720px]/field:grid-cols-[minmax(0,280px)_minmax(0,480px)] @[720px]/field:gap-x-8">
					<div className="flex items-center @[720px]/field:min-h-(--control-height) @[720px]/field:self-start">
						{labelNode}
					</div>
					<div className="flex min-w-0 flex-col gap-2">{messages}</div>
				</div>
			</div>
		);
	}

	return (
		<div
			data-slot="form-field"
			// A group is a container, so a SegmentedControl can see that it has little room.
			className={cn("flex min-w-0 flex-col gap-2", rest.group && "@container/field")}
		>
			{labelNode}
			{messages}
		</div>
	);
}

/** Rows of settings with a line between them, and no padding outside the first and last. */
function SettingList({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="setting-list"
			className={cn("divide-y divide-border *:py-4 *:first:pt-0 *:last:pb-0", className)}
			{...props}
		/>
	);
}

export type { FieldControlProps, FormFieldProps, GroupControlProps };
export { FormField, SettingList };
