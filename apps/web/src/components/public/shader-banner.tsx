"use client";

import type { ShaderBannerPreset } from "@linkden/ui/banner-presets";
import { lazy, Suspense, useState } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { modePair } from "./page-colors";
import { PauseIcon, PlayIcon } from "./page-icons";
import { PartBoundary } from "./use-lazy-part";
import { usePageColorMode } from "./use-page-color-mode";

const MeshGradient = lazy(() =>
	import("@paper-design/shaders-react").then((m) => ({ default: m.MeshGradient })),
);
const NeuroNoise = lazy(() =>
	import("@paper-design/shaders-react").then((m) => ({ default: m.NeuroNoise })),
);
const Waves = lazy(() => import("@paper-design/shaders-react").then((m) => ({ default: m.Waves })));
const GrainGradient = lazy(() =>
	import("@paper-design/shaders-react").then((m) => ({ default: m.GrainGradient })),
);
const Swirl = lazy(() => import("@paper-design/shaders-react").then((m) => ({ default: m.Swirl })));

const shaderMap = {
	"mesh-gradient": MeshGradient,
	"neuro-noise": NeuroNoise,
	waves: Waves,
	"grain-gradient": GrainGradient,
	swirl: Swirl,
} as const;

interface ShaderBannerProps {
	preset: ShaderBannerPreset;
	/** The same banner in dark mode; then `preset` is the light one and the page's mode picks. */
	darkPreset?: ShaderBannerPreset;
	staticPreview?: boolean;
	/**
	 * Render a small pause/play button (WCAG 2.2.2: motion that runs longer
	 * than 5s beside content needs a way to stop it, OS setting or not).
	 */
	showPauseControl?: boolean;
}

const plainColor = ({ shaderProps }: ShaderBannerPreset) =>
	(shaderProps.colorBack as string) ?? (shaderProps.colorMid as string) ?? "#000";

export function ShaderBanner({
	preset: lightPreset,
	darkPreset,
	staticPreview,
	showPauseControl,
}: ShaderBannerProps) {
	// The shaders animate on requestAnimationFrame, which the global
	// reduced-motion CSS rule can't reach — freeze them explicitly.
	const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
	const mode = usePageColorMode();
	const [paused, setPaused] = useState(false);
	const preset = mode === "dark" && darkPreset ? darkPreset : lightPreset;
	const Component = shaderMap[preset.shaderType];
	if (!Component) return null;

	const frozen = staticPreview || reducedMotion;
	const motionProps = frozen ? { speed: 0, frame: 0 } : paused ? { speed: 0 } : {};
	// CSS picks the half, so it is right before this script has run.
	const plain = (
		<div
			className="absolute inset-0"
			style={{
				backgroundColor: darkPreset
					? modePair(plainColor(lightPreset), plainColor(darkPreset))
					: plainColor(preset),
			}}
		/>
	);

	return (
		<PartBoundary fallback={plain}>
			<Suspense fallback={plain}>
				<Component
					{...preset.shaderProps}
					{...motionProps}
					style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
				/>
			</Suspense>
			{showPauseControl && !frozen && (
				<button
					type="button"
					lang="en"
					onClick={() => setPaused((p) => !p)}
					aria-label={paused ? "Play banner animation" : "Pause banner animation"}
					data-ld-needs-js=""
					data-ld-print="hide"
					// The `after` inset brings the 32px button up to a 44px touch target.
					className="absolute bottom-2 end-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full text-white after:absolute after:-inset-1.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
					style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
				>
					{paused ? <PlayIcon className="h-3.5 w-3.5" /> : <PauseIcon className="h-3.5 w-3.5" />}
				</button>
			)}
		</PartBoundary>
	);
}
