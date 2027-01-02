"use client";

import { TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { countBlanks, hasOtherBrackets } from "./legal-templates";

interface LegalTextFieldProps {
	id: string;
	/** The error's name in the form. */
	name: string;
	label: string;
	buttonLabel: string;
	dialogTitle: string;
	template: string;
	/** The notice above both texts, which describes the button. */
	noticeId: string;
	value: string;
	onChange: (value: string) => void;
	error?: string;
	max: number;
	onBlur?: () => void;
}

/** The owner's own legal text, with a button that fills in the template. */
export function LegalTextField({
	id,
	name,
	label,
	buttonLabel,
	dialogTitle,
	template,
	noticeId,
	value,
	onChange,
	error,
	max,
	onBlur,
}: LegalTextFieldProps) {
	const box = useRef<HTMLTextAreaElement>(null);
	const [isAsking, setIsAsking] = useState(false);
	/** Whether the open question ended with "Replace text". */
	const replaced = useRef(false);

	const parts = countBlanks(value);
	const partsIds = parts > 0 ? [`${id}-parts`, `${id}-parts-help`] : [];

	/** The new text is read from its first line. */
	const goToStart = () => {
		box.current?.setSelectionRange(0, 0);
		if (box.current) box.current.scrollTop = 0;
		return box.current;
	};
	const fill = () => {
		if (value.trim() !== "" && value !== template) {
			replaced.current = false;
			setIsAsking(true);
			return;
		}
		// Focus waits for the text, or the cursor would end up after it.
		if (value !== template) flushSync(() => onChange(template));
		box.current?.focus();
		goToStart();
	};

	return (
		<div className="space-y-3">
			<Button
				variant="outline"
				size="sm"
				className="h-auto min-h-(--control-height-compact) max-w-full py-1 text-start whitespace-normal"
				aria-describedby={noticeId}
				onClick={fill}
			>
				{buttonLabel}
			</Button>
			<FormField
				id={id}
				label={label}
				hint="Read all of it and change what isn't true for your page."
				error={error}
				counter={{ value, max }}
				onBlur={onBlur}
			>
				{(control) => (
					<Textarea
						{...control}
						ref={box}
						name={name}
						aria-describedby={
							[control["aria-describedby"], ...partsIds].filter(Boolean).join(" ") || undefined
						}
						value={value}
						onChange={(event) => onChange(event.target.value)}
						rows={6}
						// As tall as its text, from 6 lines up to 32rem. Touch gets the same from Textarea, up to 20rem.
						// The md: copy of the minimum beats Textarea's own, smaller one.
						className="pointer-fine:field-sizing-content pointer-fine:max-h-128 pointer-fine:min-h-[calc(6lh+1.125rem)] md:pointer-fine:min-h-[calc(6lh+1.125rem)]"
						dir="auto"
					/>
				)}
			</FormField>
			{parts > 0 ? (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertTitle id={`${id}-parts`}>
						{parts === 1
							? "1 part in square brackets to finish"
							: `${parts} parts in square brackets to finish`}
					</AlertTitle>
					<AlertDescription id={`${id}-parts-help`}>
						Replace each part that starts with Add with your own words. Where a line starts with
						Check, the note says when to keep that line. If you keep it, delete only the note. If
						you don't, delete the whole line. If nothing is left under a heading, delete the heading
						too. Until you finish, people who open this text see the brackets.
					</AlertDescription>
				</Alert>
			) : (
				hasOtherBrackets(value) && (
					<p className="text-helper text-muted-foreground">
						This text still has square brackets. Visitors will see them.
					</p>
				)
			)}
			<ConfirmDialog
				open={isAsking}
				onOpenChange={setIsAsking}
				title={dialogTitle}
				description="The template takes the place of everything in this box. Nothing else changes until you save."
				cancelLabel="Keep my text"
				confirmLabel="Replace text"
				onConfirm={() => {
					replaced.current = true;
					onChange(template);
				}}
				// Read after the close is drawn, so the new text is already in the box.
				finalFocus={() => (replaced.current ? goToStart() : null)}
			/>
		</div>
	);
}
