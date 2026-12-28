import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const STEPS = ["Account", "Your page", "Look"] as const;

/** "Step 2 of 3: Your page", with a bar for each step. The finish screen is not a step. */
export function StepProgress({ step }: { step: 1 | 2 | 3 }) {
	return (
		<div className="mb-2 flex flex-col gap-2">
			<p className="text-helper text-muted-foreground">
				Step {step} of {STEPS.length}: {STEPS[step - 1]}
			</p>
			<div aria-hidden="true" className="flex gap-1.5">
				{STEPS.map((name, index) => (
					<span
						key={name}
						className={cn(
							"h-1 flex-1 rounded-full",
							index < step ? "bg-accent-foreground" : "bg-input-border",
						)}
					/>
				))}
			</div>
		</div>
	);
}

/** False once the step has been left, so a late answer changes nothing on the next one. */
export function useIsHere() {
	const isHere = useRef(true);
	useEffect(() => {
		isHere.current = true;
		return () => {
			isHere.current = false;
		};
	}, []);
	return isHere;
}
