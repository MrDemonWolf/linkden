import { useId } from "react";
import { FormField } from "@/components/ui/form-field";
import { Switch } from "@/components/ui/switch";

/**
 * One settings toggle: label and helper text on the left, Switch on the right.
 * The label toggles the switch and the helper text is its description, so every
 * toggle behaves the same by pointer and by screen reader.
 */
export function SwitchRow({
	label,
	description,
	checked,
	onCheckedChange,
	disabled,
	className,
}: {
	label: string;
	description?: string;
	checked: boolean;
	className?: string;
} & (
	| { disabled?: boolean; onCheckedChange: (checked: boolean) => void }
	/** Only a switch that is always off limits may leave the handler out. */
	| { disabled: true; onCheckedChange?: undefined }
)) {
	const id = useId();
	return (
		<div className={className}>
			<FormField id={id} label={label} hint={description} layout="switch">
				{(control) => (
					<Switch
						{...control}
						checked={checked}
						onCheckedChange={onCheckedChange}
						disabled={disabled}
					/>
				)}
			</FormField>
		</div>
	);
}
