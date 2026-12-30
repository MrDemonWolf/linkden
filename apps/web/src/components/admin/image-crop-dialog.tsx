"use client";

import { MAX_UPLOAD_BYTES } from "@linkden/validators/uploads";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CircleAlert, RotateCw } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Cropper, { type Area, type Size } from "react-easy-crop";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { CropPreset } from "@/lib/image-crop-presets";
import { cn } from "@/lib/utils";

interface ImageCropDialogProps {
	open: boolean;
	source: string | null;
	preset: CropPreset;
	fileName?: string;
	onCancel: () => void;
	onConfirm: (file: File) => void;
	/** Where focus goes on closing. Null means back to the opener. */
	finalFocus?: () => HTMLElement | null;
}

async function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("Failed to load image"));
		img.src = src;
	});
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error("Canvas export failed"))),
			mime,
			quality,
		);
	});
}

/**
 * Encode the crop in the preset's format. A browser that can't encode WebP
 * from a canvas (Safari/WebKit, so every iOS browser) silently hands back PNG;
 * the WebP presets are photos, so that falls back to JPEG, which keeps big
 * crops under the upload cap.
 */
export async function encodeCrop(
	canvas: HTMLCanvasElement,
	format: CropPreset["format"],
): Promise<Blob> {
	if (format === "jpeg") return canvasToBlob(canvas, "image/jpeg", 0.85);
	if (format !== "webp") return canvasToBlob(canvas, "image/png");
	const webp = await canvasToBlob(canvas, "image/webp", 0.92);
	return webp.type === "image/webp" ? webp : canvasToBlob(canvas, "image/jpeg", 0.9);
}

/**
 * Name the file after the bytes actually encoded, never the requested format:
 * the server checks that extension, MIME and magic bytes agree.
 */
export function croppedFile(blob: Blob, fileName?: string): File {
	const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/jpeg" ? "jpg" : "png";
	const baseName = (fileName ?? "image").replace(/\.\w+$/, "");
	return new File([blob], `${baseName}.${ext}`, { type: blob.type || "image/png" });
}

async function renderCrop(
	source: string,
	area: Area,
	rotation: number,
	preset: CropPreset,
): Promise<Blob> {
	const img = await loadImage(source);
	const imgW = img.naturalWidth || img.width;
	const imgH = img.naturalHeight || img.height;

	// react-easy-crop reports the crop area inside the rotated image's bounding box.
	const rad = (rotation * Math.PI) / 180;
	const sin = Math.abs(Math.sin(rad));
	const cos = Math.abs(Math.cos(rad));
	const rotW = imgW * cos + imgH * sin;
	const rotH = imgW * sin + imgH * cos;

	let outW = area.width;
	let outH = area.height;
	const longest = Math.max(outW, outH);
	if (longest > preset.maxSize) {
		const scale = preset.maxSize / longest;
		outW = Math.round(outW * scale);
		outH = Math.round(outH * scale);
	}

	const out = document.createElement("canvas");
	out.width = Math.max(1, Math.round(outW));
	out.height = Math.max(1, Math.round(outH));
	const octx = out.getContext("2d");
	if (!octx) throw new Error("Canvas context unavailable");
	octx.imageSmoothingEnabled = true;
	octx.imageSmoothingQuality = "high";
	// JPEG has no alpha: transparent pixels would encode black, so paint white first.
	if (preset.format === "jpeg") {
		octx.fillStyle = "#ffffff";
		octx.fillRect(0, 0, out.width, out.height);
	}
	// Draw the source once, straight into the output canvas (crop → rotate →
	// scale as one transform). Only output pixels are ever allocated — a
	// full-resolution rotated copy of a 24MP photo is past iOS Safari's canvas
	// area limit, and the export would fail.
	octx.scale(out.width / area.width, out.height / area.height);
	octx.translate(rotW / 2 - area.x, rotH / 2 - area.y);
	octx.rotate(rad);
	octx.drawImage(img, -imgW / 2, -imgH / 2);

	return encodeCrop(out, preset.format);
}

/** How far one press of an arrow key or a move button takes the picture, in pixels. */
const STEP = 24;

const MOVES = [
	{ key: "ArrowUp", way: "up", label: "Move image up", x: 0, y: -STEP, icon: ArrowUp },
	{ key: "ArrowDown", way: "down", label: "Move image down", x: 0, y: STEP, icon: ArrowDown },
	{ key: "ArrowLeft", way: "left", label: "Move image left", x: -STEP, y: 0, icon: ArrowLeft },
	{ key: "ArrowRight", way: "right", label: "Move image right", x: STEP, y: 0, icon: ArrowRight },
];

/** Over this many pixels a phone can run out of memory drawing the picture. */
const MAX_PIXELS = 64_000_000;
const TOO_MANY_PIXELS =
	"This image is too big to crop here. Choose one under 8,000 pixels wide and high.";
const TOO_LARGE = "The cropped image is over 5 MB. Crop a smaller area.";
const UNUSABLE = "Couldn't use this image. Try a smaller one.";
const UNREADABLE =
	"Couldn't open this image. Choose Cancel, then try a PNG, JPG, GIF or WebP file.";

/** A squared pattern, so a see-through logo can be told from its background in both modes. */
const CHECKERBOARD =
	"bg-card bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-size-[16px_16px]";

/** Files that can move. The cropper plays them, and a crop holds only the first frame. */
const CAN_MOVE = /\.(gif|webp)$/i;

/** Keeps the crop frame inside a picture side of `media` pixels: the same limit a drag has. */
export function clampMove(position: number, media: number, frame: number): number {
	const limit = Math.max(0, (media - frame) / 2);
	// `|| 0` turns -0 into 0.
	return Math.min(limit, Math.max(-limit, position)) || 0;
}

/** Where the picture stands, for people who can't see it. */
function positionText({ x, y }: { x: number; y: number }): string {
	const across = Math.round(x);
	const down = Math.round(y);
	const parts = [
		across !== 0 && `${Math.abs(across)} pixels ${across < 0 ? "left" : "right"}`,
		down !== 0 && `${Math.abs(down)} pixels ${down < 0 ? "up" : "down"}`,
	].filter(Boolean);
	return parts.length > 0 ? `Moved ${parts.join(" and ")} from the middle.` : "In the middle.";
}

const zoomText = (zoom: number) => {
	const times = Number(zoom.toFixed(1));
	return times === 1 ? "1 time" : `${times} times`;
};

/**
 * Crops one picture. It can be moved by dragging, with the arrow keys and with
 * four buttons. Outside clicks do nothing, so the work isn't lost by a slip.
 */
export function ImageCropDialog({
	open,
	source,
	preset,
	fileName,
	onCancel,
	onConfirm,
	finalFocus,
}: ImageCropDialogProps) {
	const [crop, setCrop] = useState({ x: 0, y: 0 });
	const [zoom, setZoom] = useState(1);
	const [rotation, setRotation] = useState(0);
	const [exporting, setExporting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	/** What the last key or button did. Read out once. */
	const [said, setSaidLine] = useState({ text: "", count: 0 });
	/** The count makes a new element, so the same words twice in a row are read out twice. */
	const setSaid = (text: string) => setSaidLine((last) => ({ text, count: last.count + 1 }));
	const [isTooBig, setIsTooBig] = useState(false);
	/** The source whose first crop area has arrived. */
	const [readySource, setReadySource] = useState<string | null>(null);
	const isReady = source !== null && readySource === source;
	/** There is a picture to move, turn, zoom and use. */
	const isUsable = isReady && !isTooBig;
	/** Width over height as loaded, for the purposes that keep the picture's own shape. */
	const [ownAspect, setOwnAspect] = useState<number | undefined>(undefined);
	const stageRef = useRef<HTMLDivElement>(null);
	const mediaRef = useRef<Size>({ width: 0, height: 0 });
	const frameRef = useRef<Size>({ width: 0, height: 0 });
	/**
	 * The export under way. Also the guard against a double activation, which would start two
	 * before `exporting` is drawn. Another picture, closing or leaving ends it.
	 */
	const exportRef = useRef<AbortController | null>(null);
	const areaRef = useRef<Area | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: source intentionally re-triggers the reset when a new image is loaded while the dialog stays open
	useEffect(() => {
		if (open) {
			setCrop({ x: 0, y: 0 });
			setZoom(1);
			setRotation(0);
			setError(null);
			setSaid("");
			setExporting(false);
			setIsTooBig(false);
			setOwnAspect(undefined);
		}
		return () => {
			exportRef.current?.abort();
			exportRef.current = null;
		};
	}, [open, source]);

	const isTurned = rotation % 180 !== 0;
	const aspect =
		preset.aspect ?? (ownAspect === undefined ? undefined : isTurned ? 1 / ownAspect : ownAspect);

	/** Stops at the edge of the picture, the way a drag does. */
	const move = ({ x, y, way }: (typeof MOVES)[number]) => {
		const { width, height } = mediaRef.current;
		const [mediaWidth, mediaHeight] = isTurned ? [height, width] : [width, height];
		const next = {
			x: clampMove(crop.x + x, mediaWidth * zoom, frameRef.current.width),
			y: clampMove(crop.y + y, mediaHeight * zoom, frameRef.current.height),
		};
		const hasMoved = next.x !== crop.x || next.y !== crop.y;
		setCrop(next);
		setSaid(hasMoved ? positionText(next) : `The image can't move further ${way}.`);
	};

	const turn = () => {
		const next = (rotation + 90) % 360;
		setRotation(next);
		setSaid(next === 0 ? "Turned back to the start" : `Turned ${next} degrees`);
	};

	// Every change of position, zoom and rotation, also from the buttons.
	const onCropAreaChange = useCallback(
		(_: Area, areaPixels: Area) => {
			// The cropper also reports an area, an empty one, for a picture that didn't open.
			if (!(areaPixels.width > 0)) return;
			areaRef.current = areaPixels;
			setReadySource(source);
		},
		[source],
	);

	// No window-level Enter shortcut: Enter on the rotate, Cancel or close
	// button must do what that button says, not export the crop.
	const handleConfirm = useCallback(async () => {
		if (!source || !isUsable || !areaRef.current || exportRef.current) return;
		const request = new AbortController();
		exportRef.current = request;
		setExporting(true);
		setError(null);
		try {
			const blob = await renderCrop(source, areaRef.current, rotation, preset);
			// The canvas can answer after the page was left.
			if (request.signal.aborted) return;
			if (blob.size > MAX_UPLOAD_BYTES) {
				setError(TOO_LARGE);
				return;
			}
			onConfirm(croppedFile(blob, fileName));
		} catch {
			if (!request.signal.aborted) setError(UNUSABLE);
		} finally {
			if (exportRef.current === request) {
				exportRef.current = null;
				setExporting(false);
			}
		}
	}, [source, isUsable, rotation, preset, fileName, onConfirm]);

	const zoomId = useId();
	const positionId = useId();

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => !next && onCancel()}
			busy={exporting}
			disablePointerDismissal
		>
			<DialogContent
				className="sm:max-w-2xl"
				initialFocus={stageRef}
				finalFocus={finalFocus && (() => finalFocus() ?? true)}
			>
				<DialogHeader>
					<DialogTitle>Adjust image</DialogTitle>
					<DialogDescription>
						Drag the image or use the arrows to move it. Use the slider to zoom.
						{CAN_MOVE.test(fileName ?? "") &&
							" If the image is animated, only its first frame is saved."}
					</DialogDescription>
				</DialogHeader>

				<p id={positionId} hidden>
					{isUsable && positionText(crop)}
				</p>
				{/* `application`: the arrow keys belong to the picture, also in a screen reader. */}
				<div
					ref={stageRef}
					role="application"
					aria-label="Image position"
					aria-describedby={positionId}
					// biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the picture
					tabIndex={0}
					onKeyDown={(event) => {
						const step = MOVES.find(({ key }) => key === event.key);
						if (!isUsable || !step || event.altKey || event.ctrlKey || event.metaKey) return;
						event.preventDefault();
						move(step);
					}}
					className={cn(
						"relative h-[min(420px,40dvh)] min-h-40 w-full overflow-hidden rounded-md border border-input-border focus-ring",
						CHECKERBOARD,
					)}
				>
					{source && !isTooBig && (
						<Cropper
							image={source}
							crop={crop}
							zoom={zoom}
							rotation={rotation}
							aspect={aspect}
							onCropChange={setCrop}
							onZoomChange={setZoom}
							// No onRotationChange: react-easy-crop would then turn a two-finger
							// pinch-zoom into a few degrees of tilt. Rotation is the 90° button.
							onCropAreaChange={onCropAreaChange}
							setMediaSize={(size) => {
								mediaRef.current = size;
							}}
							setCropSize={(size) => {
								frameRef.current = size;
							}}
							onMediaLoaded={({ naturalWidth, naturalHeight }) => {
								// An SVG can load without a size. There is nothing to crop then.
								if (!(naturalWidth > 0 && naturalHeight > 0)) {
									setError(UNREADABLE);
									return;
								}
								setOwnAspect(naturalWidth / naturalHeight);
								if (naturalWidth * naturalHeight <= MAX_PIXELS) return;
								setIsTooBig(true);
								setError(TOO_MANY_PIXELS);
							}}
							mediaProps={{
								onError: () => {
									setReadySource(null);
									setError(UNREADABLE);
								},
							}}
							// The area around it takes focus and the arrow keys instead.
							cropperProps={{ tabIndex: -1, onKeyDown: undefined, onKeyUp: undefined }}
							restrictPosition
							objectFit="contain"
							showGrid
							style={{
								containerStyle: { background: "transparent" },
							}}
						/>
					)}
				</div>

				<div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3">
					<div className="flex flex-wrap items-center gap-1">
						{MOVES.map((step) => (
							<Button
								key={step.key}
								variant="outline"
								size="icon"
								aria-label={step.label}
								disabled={!isUsable}
								onClick={() => move(step)}
							>
								<step.icon aria-hidden="true" />
							</Button>
						))}
						<Button
							variant="outline"
							size="icon"
							className="ms-2"
							aria-label="Turn the image 90 degrees"
							disabled={!isUsable}
							onClick={turn}
						>
							<RotateCw aria-hidden="true" />
						</Button>
					</div>
					<div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-3">
						<Label htmlFor={zoomId}>Zoom</Label>
						<span
							aria-hidden="true"
							className="w-8 shrink-0 text-end text-helper text-muted-foreground tabular-nums"
						>
							{zoom.toFixed(1)}×
						</span>
						<input
							id={zoomId}
							type="range"
							min={1}
							max={4}
							step={0.1}
							value={zoom}
							disabled={!isUsable}
							onChange={(event) => setZoom(Number(event.target.value))}
							aria-valuetext={zoomText(zoom)}
							className="h-6 min-w-0 flex-1 basis-32 cursor-pointer rounded-sm accent-primary focus-ring disabled:cursor-default disabled:opacity-50 pointer-coarse:h-11"
						/>
					</div>
					<p role="status" className="sr-only">
						{source && !isReady && !error ? (
							"Opening the image…"
						) : (
							<span key={said.count}>{said.text}</span>
						)}
					</p>
				</div>

				{/* In the page before its text, so a screen reader hears it arrive. */}
				<div role="alert" className={error ? undefined : "sr-only absolute"}>
					{error && (
						<Alert variant="destructive">
							<CircleAlert aria-hidden="true" />
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
				</div>

				<DialogFooter>
					<DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
					<Button
						loading={exporting}
						loadingText="Cropping…"
						disabled={!isUsable}
						onClick={handleConfirm}
					>
						Use this crop
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
