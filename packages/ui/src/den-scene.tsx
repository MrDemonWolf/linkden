export type DenSceneName = "trail" | "lights-out" | "line-down" | "signpost";

interface Placement {
	x: number;
	y: number;
	scale?: number;
}
const place = ({ x, y, scale }: Placement) =>
	`translate(${x} ${y})${scale ? ` scale(${scale})` : ""}`;

/** Zero-length strokes with round caps. Stars by night, snowflakes by day. */
const STARS =
	"M22 40h.1M86 18h.1M182 30h.1M262 14h.1M318 50h.1M458 28h.1M-60 56h.1M-140 20h.1M-250 48h.1M-390 14h.1M540 50h.1M610 16h.1M720 44h.1M850 20h.1M52-30h.1M142-88h.1M232-48h.1M330-110h.1M420-62h.1M96-170h.1M286-190h.1M396-212h.1M-110-60h.1M-220-130h.1M-330-40h.1M590-70h.1M700-140h.1M830-50h.1";

/** The hills and snow run far past the drawing, so the ground reaches both sides of the window. */
function Land() {
	return (
		<>
			<path className="den-star" d={STARS} />
			<circle className="den-moon" cx="390" cy="42" r="24" />
			<path
				className="den-crater"
				d="M382 31a6 6 0 1 0 .1 0M398 48a4 4 0 1 0 .1 0M400 29a3 3 0 1 0 .1 0"
			/>
			<path
				className="den-far"
				d="M-1200 60q400-30 870 26 110 13 240 36t280 0q110-34 230-4t200-18q100-60 380-44t700 4v150h-2900Z"
			/>
			<path
				className="den-near"
				d="M-1200 170q300-46 600-10t480-6q140-36 270-4t250 0q120-30 260 2t460 4q280-30 580 6v48h-2900Z"
			/>
			<path className="den-ground" d="M-1200 184q500-12 900-1t540-3 520 3 940-3v52h-2900Z" />
		</>
	);
}

/** The woods on both sides, for windows wider than the drawing. */
const WOODS = [
	[-66, 180, 1.2],
	[-150, 182, 1.7],
	[-270, 184, 1.3],
	[556, 182, 1.5],
	[612, 183, 1.1],
	[736, 183, 1.7],
];

/** Every pine of a scene in one path, as x, y of its foot and scale. */
function Pines({ trees }: { trees: number[][] }) {
	const tree = ([x = 0, y = 0, scale = 1]: number[]) => {
		const [a, b, c, d, e] = [13, 5, 11, 46, 21].map((size) => Math.round(size * scale));
		return `M${x} ${y - 3 * e!}l${a} ${e}h-${b}l${c} ${e}h-${b}l${c} ${e}h-${d}l${c}-${e}h-${b}l${c}-${e}h-${b}zv${3 * e! + 5}`;
	};
	return <path className="den-pine" d={[...trees, ...WOODS].map(tree).join("")} />;
}

/** The left ear and cheek of the logo, on its 64 unit grid. The right side mirrors it. */
const MIRROR = "matrix(-1 0 0 1 64 0)";
const HALF_HEAD =
	"M32 16.6c-3.4 0-7-.4-9.6-1.4-1.9-4-4.8-10.3-9.2-12.4-1.8-.7-2.8.2-3.3 2.1-2.3 7.4-3.3 15.7-3.4 23.2-1.3 2.6-3.4 5.3-4.4 7.9-.4 1.3.4 2.1 1.8 1.8 1.4-.4 2.7-.6 3.9.2C11 47 21 58 32 60Z";

const DOOR = "M-22 4V-22A22 22 0 0 1 22-22V4Z";

/** The 404's one joke: a chain link lying in the snow, snapped in two. */
const BrokenLink = (at: Placement) => (
	<path
		className="den-link"
		transform={place(at)}
		d="M-5-9H-16A9 9 0 0 0-16 9H-6M5-7L15-4A9 9 0 0 1 9 13L0 10M-2-16L-5-23M5-15L10-21"
	/>
);

/** Two blank boards: the upper one points to the den on the right, the lower one away from it. */
const Signpost = () => (
	<>
		<ellipse className="den-shade" cx="201" cy="206" rx="14" ry="3" />
		<path className="den-post" d="M196 92H202V206H196Z" />
		<path className="den-board" d="M156 98H230L242 110L230 122H156Z" />
		<path className="den-board" d="M242 128H168L156 140L168 152H242Z" />
		<path
			className="den-snow"
			d="M155 98q5-5 37-4 7-8 14 0 20-1 26 5-10 5-18 1-10 6-20 0-14 4-22 1-12 5-17-3Z"
		/>
	</>
);

/** A lit den says the site is fine; a dark one says the site has a fault. */
function Den({ lit, ...at }: Placement & { lit: boolean }) {
	return (
		<g transform={place(at)}>
			<path
				className="den-mound"
				d="M-92 4C-86-42-66-88-28-95C-14-98-4-92 8-94C50-99 80-52 94 4Z"
			/>
			<path
				className="den-snow"
				d="M-76-46c10-27 26-48 48-52 14-3 24 3 36 1 32-4 56 22 69 49-4 9-14 7-19-2-5-10-15-9-18 1-4 12-15 10-18-2C19-62 8-63 4-55c-4 9-14 8-17-2-4-11-15-9-18 3-3 12-14 11-17 2-3-8-11-6-14 3-3 9-12 10-14 3Z"
			/>
			{lit ? (
				<>
					<path className="den-door" d={DOOR} />
					<path className="den-core" d="M-13 4V-20A13 13 0 0 1 13-20V4Z" />
				</>
			) : (
				<>
					<path className="den-room" d={DOOR} />
					<path className="den-shape" d="M-18 4C-18-8-11-14 0-14S18-8 18 4Z" />
					<g transform="translate(-17.6 -38) scale(.55)">
						<path className="den-shape" d={HALF_HEAD} />
						<path className="den-shape" d={HALF_HEAD} transform={MIRROR} />
						<g className="den-eyes">
							<ellipse cx="21" cy="35" rx="4.4" ry="5.6" />
							<ellipse cx="43" cy="35" rx="4.4" ry="5.6" />
						</g>
					</g>
					<path className="den-door den-dying" d={DOOR} />
				</>
			)}
			<path className="den-ground" d="M-106 8Q-84-7-60 1T-22 3H22Q40-7 62 0T108 8Z" />
			<path className={lit ? "den-glow" : "den-glow den-dying"} d="M-22 3H22L48 27Q0 35-48 27Z" />
		</g>
	);
}

/** Paw prints as x, y and turn, squashed to lie flat on the snow. They appear in this order. */
const Prints = ({ steps }: { steps: number[][] }) =>
	steps.map(([x, y, turn], index) => (
		<path
			key={x}
			className="den-track"
			transform={`translate(${x} ${y}) scale(1.35 1) rotate(${turn})`}
			style={{ "--i": index } as React.CSSProperties}
			d="M-2 3L0 1 2 3ZM-5-2h.1M-2-5h.1M2-5h.1M5-2h.1"
		/>
	));

interface WolfProps extends Placement {
	/** Degrees the head leans. */
	tilt: number;
	/** How far the eyes move from the middle, as x and y. */
	look: [number, number];
	/** Lift a front paw to poke at something on the left. */
	poke?: boolean;
}

/** Shares the logo's ears, cheeks and nose, and its two tones. */
function Wolf({ tilt, look, poke, ...at }: WolfProps) {
	return (
		<g className="den-wolf" transform={place(at)}>
			<ellipse className="den-shade" cx="14" cy="1" rx="50" ry="5" />
			<g className="den-wag">
				<g className="den-tail">
					<path
						className="den-fur"
						d="M12 1C36 4 57-4 58-24C59-36 53-46 44-52C46-36 38-25 14-24Z"
					/>
					<path className="den-tip" d="M58-24c1-12-5-22-14-28 1 8-.5 14-4 19 6-1 14 2 18 9Z" />
				</g>
			</g>
			<path
				className="den-fur"
				d="M-16-52C-24-40-29-24-28-11C-28-3-24 1-17 1H18C26 1 30-4 29-12C28-26 23-40 16-52Z"
			/>
			<path className="den-mask" d="M-13-50C-13-38-7-28 0-24C7-28 13-38 13-50Z" />
			<path className="den-seam" d="M0-12V0M-15-3V0M15-3V0" />
			{poke ? (
				<g className="den-paw">
					<path d="M-18-24Q-28-33-38-30M-44-33h.1M-46-27h.1M-41-23h.1" />
					<path className="den-toes" d="M-46-33h.1M-48-27h.1M-43-22h.1M-39-29h.1" />
				</g>
			) : null}
			<g transform={`rotate(${tilt} 0 -46)`}>
				<g className="den-head">
					<g transform="translate(-36.8 -114) scale(1.15)">
						<path className="den-fur" d={HALF_HEAD} />
						<path className="den-tip" d={HALF_HEAD} transform={MIRROR} />
						<path
							className="den-mask"
							d="M32 37C30 28.5 24.5 24 18.7 25.2C12.6 26.6 11 32.8 13.8 38C18 46 25 53 32 56.5C39 53 46 46 50.2 38C53 32.8 51.4 26.6 45.3 25.2C39.5 24 34 28.5 32 37Z"
						/>
						<g className="den-ink">
							<g transform={`translate(${look.join(" ")})`}>
								<path className="den-blink" d="M22 33.9v1M42 33.9v1" />
							</g>
							<path d="M31 52q1 1.2 2 0l4-5c1.5-1.8.3-2.8-1.6-2.8h-6.8c-1.9 0-3.1 1-1.6 2.8Z" />
						</g>
					</g>
				</g>
			</g>
		</g>
	);
}

const SCENES: Record<DenSceneName, React.ReactNode> = {
	trail: (
		<>
			<Pines
				trees={[
					[24, 182, 0.85],
					[238, 180, 0.6],
					[264, 180, 0.82],
					[448, 181, 0.95],
				]}
			/>
			<Den x={132} y={183} lit />
			<Prints
				steps={[
					[140, 197, 62],
					[162, 209, 82],
					[184, 200, 74],
					[206, 211, 92],
					[228, 202, 76],
					[250, 212, 88],
					[272, 203, 72],
				]}
			/>
			<BrokenLink x={318} y={201} />
			<Wolf x={390} y={206} tilt={-15} look={[-3.5, 2.5]} poke />
		</>
	),
	signpost: (
		<>
			<Pines
				trees={[
					[40, 182, 0.9],
					[306, 180, 0.6],
				]}
			/>
			<Den x={420} y={184} scale={0.6} lit />
			<Signpost />
			<Prints
				steps={[
					[246, 205, 78],
					[284, 212, 90],
					[322, 204, 76],
				]}
			/>
			<Wolf x={112} y={208} scale={0.86} tilt={14} look={[2, 0]} />
		</>
	),
	"lights-out": (
		<>
			<Pines
				trees={[
					[104, 182, 0.95],
					[374, 181, 0.7],
					[400, 182, 0.95],
				]}
			/>
			<Den x={240} y={184} scale={1.25} lit={false} />
			<Prints
				steps={[
					[266, 211, -40],
					[247, 201, -20],
				]}
			/>
		</>
	),
	"line-down": (
		<>
			<Pines trees={[[20, 182, 0.8]]} />
			<path
				className="den-wire"
				d="M124 101Q180 112 232 82M232 74V182M222 82H242M424 74V182M414 82H434M424 82Q522 122 620 82M620 74V182M610 82H630M620 82Q718 122 816 82M816 74V182M806 82H826M816 82Q914 122 1012 82M1012 74V182M1002 82H1022M1012 82Q1200 130 1700 90"
			/>
			<g className="den-loose">
				<path className="den-wire" d="M232 82C258 84 262 104 260 124S268 146 274 140" />
				<path className="den-spark" d="M279 134l5-5M281 141h7M278 147l4 5" />
			</g>
			<g className="den-loose den-late">
				<path className="den-wire" d="M424 82C400 84 392 98 394 116S384 134 379 127" />
				<path className="den-spark" d="M374 121l-5-5M372 128h-7M375 134l-4 5" />
			</g>
			<Den x={104} y={183} scale={0.86} lit />
			<Wolf x={326} y={206} scale={0.92} tilt={-9} look={[-2, 0]} />
		</>
	),
};

/**
 * The picture on the 404, error and offline pages. It repeats what the text
 * says, so screen readers skip it. Import `@linkden/ui/den-scene.css` once.
 */
export function DenScene({ scene, className }: { scene: DenSceneName; className?: string }) {
	return (
		<svg
			viewBox="0 0 480 220"
			aria-hidden="true"
			focusable="false"
			className={className ? `den-scene ${className}` : "den-scene"}
		>
			<Land />
			{SCENES[scene]}
		</svg>
	);
}
