"use client";

import { PASS_LOCATION_LIMIT } from "@linkden/validators/wallet";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { SectionLabel } from "@/components/admin/section-header";
import { FieldGroup } from "@/components/admin/settings/field-group";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { DateTimeInput } from "./date-time-input";
import { newPlace, type Place } from "./wallet-form";
import { PLACE_TEXT_MAX, type PlaceField, placeName } from "./wallet-validation";

interface WhenToShowPanelProps {
	/** A `datetime-local` value, "" when there is none, UNFINISHED_DATE when a part is missing. */
	date: string;
	places: Place[];
	onDateChange: (value: string) => void;
	onPlacesChange: (places: Place[]) => void;
	errors: Partial<Record<string, string>>;
	touch: (name: string, label: string) => void;
}

/** Where and when iPhone can put the pass on the Lock Screen. */
export function WhenToShowPanel({
	date,
	places,
	onDateChange,
	onPlacesChange,
	errors,
	touch,
}: WhenToShowPanelProps) {
	const id = useId();
	const list = useRef<HTMLUListElement>(null);
	const dateInput = useRef<HTMLInputElement>(null);
	const addButton = useRef<HTMLButtonElement>(null);
	const isFull = places.length >= PASS_LOCATION_LIMIT;

	/** Where focus goes once the changed list is on screen. */
	const nextFocus = useRef<{ place: number; on: "input" | "button" } | "add" | null>(null);
	useEffect(() => {
		const target = nextFocus.current;
		nextFocus.current = null;
		if (target === "add") addButton.current?.focus();
		else if (target) {
			list.current?.children[target.place]?.querySelector<HTMLElement>(target.on)?.focus();
		}
	});

	const add = () => {
		nextFocus.current = { place: places.length, on: "input" };
		onPlacesChange([...places, newPlace()]);
	};
	const remove = (index: number) => {
		const left = places.length - 1;
		nextFocus.current = left === 0 ? "add" : { place: Math.min(index, left - 1), on: "button" };
		onPlacesChange(places.filter((_, i) => i !== index));
	};
	const update = (index: number, field: PlaceField, value: string) =>
		onPlacesChange(places.map((place, i) => (i === index ? { ...place, [field]: value } : place)));

	return (
		<div className="space-y-6">
			<p className="text-helper text-muted-foreground">
				iPhone can show the pass on the Lock Screen near these places or around this date.
			</p>

			<div className="space-y-4">
				<SectionLabel>Places</SectionLabel>
				{places.length > 0 && (
					<p className="text-helper text-muted-foreground">
						To find the numbers, drop a pin in a maps app and copy them. The first is the latitude,
						the second the longitude. Keep a minus sign.
					</p>
				)}
				{places.length > 0 && (
					<ul ref={list} className="divide-y divide-border *:py-4 *:first:pt-0 *:last:pb-0">
						{places.map((place, index) => {
							const number = index + 1;
							const field = (name: PlaceField) => ({
								id: `${id}-${name}-${index}`,
								error: errors[placeName(place, index, name)],
							});
							const leave = (name: PlaceField, label: string) => () =>
								touch(placeName(place, index, name), `Place ${number}, ${label}`);
							const input = (name: PlaceField) => ({
								"data-field": placeName(place, index, name),
								autoComplete: "off",
								value: place[name],
								onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
									update(index, name, event.target.value),
							});
							return (
								// By position: after a save the places are numbered anew, and focus must stay in its field.
								<li key={index}>
									<fieldset className="min-w-0 space-y-4">
										<legend className="text-ui font-medium">Place {number}</legend>
										<FieldGroup columns={2}>
											<FormField
												{...field("latitude")}
												label="Latitude"
												hint="From -90 to 90, like 37.7749."
												onBlur={leave("latitude", "Latitude")}
											>
												{(control) => <Input {...control} {...input("latitude")} />}
											</FormField>
											<FormField
												{...field("longitude")}
												label="Longitude"
												hint="From -180 to 180, like -122.4194."
												onBlur={leave("longitude", "Longitude")}
											>
												{(control) => <Input {...control} {...input("longitude")} />}
											</FormField>
										</FieldGroup>
										<FormField
											{...field("relevantText")}
											label="Lock Screen text"
											optional
											hint="Shown with the pass near this place, like “My studio is near here”."
											counter={{ value: place.relevantText, max: PLACE_TEXT_MAX }}
											onBlur={leave("relevantText", "Lock Screen text")}
										>
											{(control) => <Input {...control} {...input("relevantText")} dir="auto" />}
										</FormField>
										<Button
											variant="ghost"
											size="sm"
											className="-ms-3"
											aria-label={`Remove place ${number}`}
											onClick={() => remove(index)}
										>
											<Trash2 aria-hidden="true" />
											Remove
										</Button>
									</fieldset>
								</li>
							);
						})}
					</ul>
				)}
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<Button
						ref={addButton}
						variant="outline"
						disabled={isFull}
						focusableWhenDisabled
						aria-describedby={`${id}-count`}
						onClick={add}
					>
						<Plus aria-hidden="true" />
						Add a place
					</Button>
					<span id={`${id}-count`} className="text-helper text-muted-foreground tabular-nums">
						{places.length} of {PASS_LOCATION_LIMIT}
						{isFull && ", full"}
					</span>
				</div>
			</div>

			<div className="space-y-4">
				<SectionLabel>Date</SectionLabel>
				<FormField
					id={`${id}-date`}
					label="Date and time"
					optional
					error={errors.relevantDate}
					onBlur={() => touch("relevantDate", "Date and time")}
					hint={`In this device's time zone, ${Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ")}.`}
				>
					{(control) => (
						<div className="flex max-w-[480px] items-center gap-2">
							<DateTimeInput
								{...control}
								ref={dateInput}
								data-field="relevantDate"
								value={date}
								onValueChange={onDateChange}
								className="min-w-0 flex-1"
							/>
							{date !== "" && (
								<Button
									variant="ghost"
									aria-label="Clear the date"
									onClick={() => {
										onDateChange("");
										dateInput.current?.focus();
									}}
								>
									Clear
								</Button>
							)}
						</div>
					)}
				</FormField>
			</div>
		</div>
	);
}
