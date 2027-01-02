"use client";

import Image from "next/image";
import { type CSSProperties, useRef, useState } from "react";
import { themeCaptures as themes } from "./captures";

const palettes = ["light", "dark"] as const;

function loadPicture(source: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const picture = new window.Image();
		picture.onload = () => resolve();
		picture.onerror = reject;
		picture.src = source;
	});
}

/** Both pictures of a theme. The browser keeps them, so showing them later is instant. */
const loadTheme = (index: number) =>
	Promise.all(palettes.map((palette) => loadPicture(themes[index]!.page[palette].src)));

export function ThemePicker() {
	const [chosen, setChosen] = useState(0);
	// What stands in the doorways, and under it the theme it wipes over. Null after a failure.
	const [shown, setShown] = useState<{ current: number; previous?: number } | null>({ current: 0 });
	const [problem, setProblem] = useState<"failed" | "retrying">();
	const latest = useRef(0);
	const options = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);

	async function show(index: number, retry = false) {
		const request = ++latest.current;
		try {
			await loadTheme(index);
			if (request !== latest.current) return;
			// The Try again button is about to go. If the focus is on it, move it to the chosen theme.
			if (retry && status.current?.contains(document.activeElement))
				options.current?.querySelector<HTMLInputElement>(":checked")?.focus();
			setShown((before) => ({ current: index, previous: before?.current }));
			setProblem(undefined);
		} catch {
			if (request !== latest.current) return;
			setShown(null);
			setProblem("failed");
		}
	}

	function choose(index: number, chip: HTMLElement | null) {
		setChosen(index);
		// The message and its button belong to the choice before this one.
		setProblem(undefined);
		void show(index);
		// Only the strip scrolls, never the page: on phones the chip may be half out of view.
		const strip = options.current;
		if (chip && strip)
			strip.scrollTo?.({
				left: chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2,
			});
	}

	const primary = themes[shown ? shown.current : chosen]!.primary;
	const pictures = [shown?.previous, shown?.current].filter(
		(index, at, all): index is number => index !== undefined && all.lastIndexOf(index) === at,
	);

	return (
		<div className="ld-picker">
			<fieldset className="ld-picker-options" data-ld-needs-js="">
				<legend>Theme</legend>
				<div ref={options}>
					{themes.map((theme, index) => (
						<label
							key={theme.name}
							style={
								{
									"--swatch-light": theme.primary[0],
									"--swatch-dark": theme.primary[1],
								} as CSSProperties
							}
							// A head start: the pictures load while someone reaches for the option.
							onPointerEnter={() => loadTheme(index).catch(() => {})}
						>
							<input
								type="radio"
								name="ld-theme"
								checked={index === chosen}
								onChange={(event) => choose(index, event.target.closest("label"))}
							/>
							<span className="ld-swatch" aria-hidden="true" />
							{theme.name}
						</label>
					))}
				</div>
			</fieldset>
			<div>
				<div ref={status} role="status" className="ld-picker-status">
					{problem ? (
						<>
							<p>Couldn't load this theme.</p>
							<button
								type="button"
								aria-busy={problem === "retrying"}
								onClick={() => {
									if (problem === "retrying") return;
									setProblem("retrying");
									void show(chosen, true);
								}}
							>
								{problem === "retrying" ? "Trying again…" : "Try again"}
							</button>
						</>
					) : null}
				</div>
				<div className="ld-picker-stage">
					{palettes.map((palette, side) => (
						<figure key={palette} data-palette={palette}>
							<div
								className="ld-door"
								style={{ "--ld-door-light": primary[side] } as CSSProperties}
							>
								<div className="ld-door-page">
									{pictures.map((index) => {
										const theme = themes[index]!;
										const current = index === shown?.current;
										return (
											<div
												key={theme.name}
												className="ld-picker-page"
												data-state={current ? "current" : "previous"}
												aria-hidden={!current}
											>
												<Image
													src={theme.page[palette]}
													// The first pair is on the page before anyone chooses. A choice that is still
													// loading reports its own failure.
													onError={() => {
														if (!current || index !== chosen) return;
														setShown(null);
														setProblem("failed");
													}}
													loading={shown?.previous === undefined ? "lazy" : "eager"}
													alt={`Sample page in the ${theme.name} theme, ${palette} palette: banner, avatar, name, bio, social icons, a portfolio link and a highlighted booking button.`}
												/>
											</div>
										);
									})}
								</div>
							</div>
							<figcaption>{palette === "light" ? "Light colors" : "Dark colors"}</figcaption>
						</figure>
					))}
				</div>
			</div>
		</div>
	);
}
