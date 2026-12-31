"use client";

import { UPLOADED_IMAGE_PATH } from "@linkden/validators/upload-path";
import { Crop, Image as ImageIcon, Upload, X } from "lucide-react";
import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { CROP_PRESETS, type ImagePurpose } from "@/lib/image-crop-presets";
import { safeImageSrc } from "@/lib/safe-url";
import { cn } from "@/lib/utils";
import { DiscardCount, ReportBusyImage } from "./appearance/discard-count";
import { ImageCropDialog } from "./image-crop-dialog";

/** Pixel size of an uploaded image; undefined when the browser can't decode it. */
async function imageSize(file: File) {
	try {
		const bitmap = await createImageBitmap(file);
		const size = { width: bitmap.width, height: bitmap.height };
		bitmap.close();
		return size;
	} catch {
		return undefined;
	}
}

/** What the file picker offers. A dropped picture of another kind is tried too. */
const ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
/** For the chosen file. Only the crop is uploaded, and the crop dialog holds that to the server's limit. */
const MAX_ORIGINAL_BYTES = 50 * 1024 * 1024;
const LIMITS = "PNG, JPG, GIF or WebP, up to 50 MB.";

const FAILED = "Couldn't upload the image. Try again.";
const NOT_AN_IMAGE = "That isn't an image. Choose a PNG, JPG, GIF or WebP file.";
const TOO_LARGE = "That image is over 50 MB. Choose a smaller one.";
const NOT_FOUND = "Couldn't open the image to crop it. Upload it again.";
const MISSING = "This image didn't load. Try again, or choose Replace to use another one.";

interface ImageUploadFieldProps {
	id?: string;
	label?: string;
	value: string;
	purpose: ImagePurpose;
	/** `size` is the uploaded file's pixel size; missing when unknown or on Remove (`url` is ""). */
	onUploadComplete: (url: string, size?: { width: number; height: number }) => void;
	aspectRatio?: "square" | "banner" | "logo";
	/** Preview only; the crop dialog controls the uploaded file itself. */
	previewFit?: "contain" | "cover";
	/** Stands before the accepted types and the size limit, which always show. */
	hint?: string;
	/** The form's error, such as a missing image. A failed upload shows its own instead. */
	error?: string;
	/** The form's `touch`. Runs when focus leaves the whole field. */
	onBlur?: () => void;
}

/**
 * A picture with its own `FormField`: choose, drop or paste a file, crop it, and
 * it uploads at once. The value changes when the upload is done; the form saves it.
 * A failed upload stays in the field and never counts as an error of the form.
 */
export function ImageUploadField({
	id,
	label,
	value,
	purpose,
	onUploadComplete,
	aspectRatio = "square",
	previewFit = "cover",
	hint,
	error,
	onBlur,
}: ImageUploadFieldProps) {
	const [preview, setPreview] = useState<string | null>(null);
	const [uploading, setUploading] = useState(false);
	const [uploadError, setUploadError] = useState<string | null>(null);
	/** Said once by the field's status line. */
	const [status, setStatusLine] = useState({ text: "", count: 0 });
	/** The count makes a new element, so the same words twice in a row are read out twice. */
	const setStatus = useCallback(
		(text: string) => setStatusLine((last) => ({ text, count: last.count + 1 })),
		[],
	);
	/** The address of a picture that didn't load, so the box shows no broken image. */
	const [missing, setMissing] = useState<string | null>(null);
	/** The address that Try again asked for once more, so its result is said. */
	const retryRef = useRef<string | null>(null);
	const [dragActive, setDragActive] = useState(false);
	const mainRef = useRef<HTMLButtonElement>(null);
	const cropRef = useRef<HTMLButtonElement>(null);
	const cancelRef = useRef<HTMLButtonElement>(null);
	/** Where focus goes when the crop dialog closes. */
	const returnRef = useRef<HTMLButtonElement | null>(null);
	const requestRef = useRef<AbortController | null>(null);
	/** The saved picture on its way to the crop dialog. */
	const readRef = useRef<AbortController | null>(null);
	const [isReading, setIsReading] = useState(false);
	const [cropOpen, setCropOpen] = useState(false);
	const [cropSource, setCropSource] = useState<string | null>(null);
	const [cropFileName, setCropFileName] = useState<string | undefined>(undefined);
	const inputRef = useRef<HTMLInputElement>(null);
	const objectUrlRef = useRef<string | null>(null);
	// The blob: URL behind `preview`, revoked whenever it's replaced or dropped.
	const previewUrlRef = useRef<string | null>(null);
	// Server URL of this field's latest upload — the value the preview stands in for.
	const lastUploadedRef = useRef<string | null>(null);
	const ownId = useId();

	const preset = CROP_PRESETS[purpose];
	// Names the image and every button.
	const name = label || "Image";

	// Leaving the page, or signing out, asks first while a picture is on its way.
	const isBusy = cropOpen || uploading;
	useUnsavedChanges(isBusy);
	const reportBusy = useContext(ReportBusyImage);
	useEffect(() => {
		if (!isBusy) return;
		reportBusy(true);
		return () => reportBusy(false);
	}, [isBusy, reportBusy]);

	const setLocalPreview = useCallback((url: string | null) => {
		if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
		previewUrlRef.current = url;
		setPreview(url);
	}, []);

	useEffect(() => {
		return () => {
			if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
			if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
		};
	}, []);

	const discards = useContext(DiscardCount);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a Discard, or leaving, ends the upload under way
	useEffect(() => () => requestRef.current?.abort(), [discards]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new value, a Discard, or leaving, makes the picture being read an old one
	useEffect(() => () => readRef.current?.abort(), [value, discards]);

	// The local preview only bridges an upload until its URL arrives as `value`.
	// If the parent moves `value` elsewhere (Discard, Remove, a reset), show that.
	useEffect(() => {
		if (preview && !uploading && value !== lastUploadedRef.current) setLocalPreview(null);
	}, [value, preview, uploading, setLocalPreview]);

	const upload = useCallback(
		async (file: File) => {
			setLocalPreview(URL.createObjectURL(file));
			setUploading(true);
			setStatus("Uploading…");
			const request = new AbortController();
			requestRef.current = request;
			// The endpoint's own reason (size, type, no storage) beats the general one. A fault's doesn't.
			let failure = FAILED;
			let result = "";
			try {
				const formData = new FormData();
				formData.append("file", file);
				formData.append("purpose", purpose);
				// No `replaces`: the server would delete the picture still in the form before
				// Cancel, or a lost answer, can keep it. The daily sweep takes what nothing uses.

				const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || "";
				const res = await fetch(`${serverUrl}/api/upload`, {
					method: "POST",
					body: formData,
					credentials: "include",
					signal: request.signal,
				});

				if (!res.ok) {
					const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
					if (res.status === 401) {
						// Imported here, so a form with a picture in it doesn't need the sign-in client.
						void import("@/hooks/use-admin-session").then((session) => session.reportSignedOut());
						failure = "Couldn't upload the image. You're signed out.";
					} else if (res.status === 429) {
						// The rate limiter answers in plain text, so there is no reason to read.
						failure = "Couldn't upload the image. Wait a minute and try again.";
					} else if (typeof body?.error === "string" && (res.status < 500 || res.status === 503)) {
						failure = `Couldn't upload the image. ${body.error}`;
					}
					throw new Error("Upload failed");
				}

				// Stored as returned: the origin-relative /api/images/… path, so saved
				// images keep working if the site moves to another origin.
				const data = (await res.json()) as { publicUrl?: unknown } | null;
				const fullUrl = data?.publicUrl;
				if (
					typeof fullUrl !== "string" ||
					!UPLOADED_IMAGE_PATH.test(fullUrl) ||
					!fullUrl.startsWith(`/api/images/${purpose}/`)
				) {
					throw new Error("Unexpected answer");
				}
				const size = await imageSize(file);
				// Cancel or Discard was pressed while the answer was on its way.
				if (request.signal.aborted) throw new Error("Canceled");
				lastUploadedRef.current = fullUrl;
				onUploadComplete(fullUrl, size);
				result = "Image uploaded";
			} catch {
				if (!request.signal.aborted) {
					result = failure;
					setUploadError(failure);
				}
				setLocalPreview(null);
			} finally {
				requestRef.current = null;
				// Cancel goes away now; Crop and Remove only change their state.
				if (cancelRef.current?.contains(document.activeElement)) mainRef.current?.focus();
				setUploading(false);
				setStatus(result);
			}
		},
		[purpose, onUploadComplete, setLocalPreview, setStatus],
	);

	const openCropper = useCallback((source: string, name?: string) => {
		if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
		objectUrlRef.current = source.startsWith("blob:") ? source : null;
		setCropSource(source);
		setCropFileName(name);
		setCropOpen(true);
	}, []);

	const fail = (message: string) => {
		setUploadError(message);
		setStatus(message);
	};

	/** The one way in for a chosen, dropped or pasted file. */
	const handleFile = (file: File) => {
		if (isBusy) return;
		readRef.current?.abort();
		setUploadError(null);
		setStatus("");
		if (!file.type.startsWith("image/")) return fail(NOT_AN_IMAGE);
		if (file.size > MAX_ORIGINAL_BYTES) return fail(TOO_LARGE);
		returnRef.current = mainRef.current;
		openCropper(URL.createObjectURL(file), file.name);
	};

	const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (file) handleFile(file);
		if (inputRef.current) inputRef.current.value = "";
	};

	const displayUrl = preview || safeImageSrc(value);

	const handleRecrop = async () => {
		readRef.current?.abort();
		const read = new AbortController();
		readRef.current = read;
		setIsReading(true);
		setUploadError(null);
		setStatus("");
		try {
			if (!displayUrl) throw new Error("No image");
			const res = await fetch(displayUrl, { credentials: "include", signal: read.signal });
			if (!res.ok) throw new Error("Image unavailable");
			const blob = await res.blob();
			if (read.signal.aborted) return;
			returnRef.current = cropRef.current;
			openCropper(URL.createObjectURL(blob), "image");
		} catch {
			if (!read.signal.aborted) fail(NOT_FOUND);
		} finally {
			if (readRef.current === read) setIsReading(false);
		}
	};

	const isBanner = aspectRatio === "banner";
	const isSet = Boolean(preview || value);
	const fieldId = id ?? ownId;
	/** The saved picture didn't load. A new one on its way takes its place. */
	const isMissing = !preview && displayUrl !== null && displayUrl === missing;
	const fieldHint = hint ? `${hint.replace(/\.$/, "")}. ${LIMITS}` : LIMITS;

	return (
		<>
			<FormField
				id={fieldId}
				label={name}
				hint={fieldHint}
				error={uploadError ?? error}
				onBlur={onBlur}
			>
				{({ onBlur: leave, ...control }) => (
					<div className="@container/upload min-w-0">
						{/* biome-ignore lint/a11y/noStaticElementInteractions: a drop and paste area; the button inside does the same */}
						<div
							data-slot="image-upload"
							data-dragging={dragActive || undefined}
							onBlur={leave}
							onDragOver={(e) => {
								e.preventDefault();
								setDragActive(!isBusy);
							}}
							onDragLeave={(e) => {
								if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
							}}
							onDrop={(e) => {
								e.preventDefault();
								setDragActive(false);
								const file = e.dataTransfer.files[0];
								if (file) handleFile(file);
							}}
							onPaste={(e) => {
								const file = e.clipboardData.files[0];
								if (!file) return;
								e.preventDefault();
								handleFile(file);
							}}
							className={cn(
								"flex min-w-0 gap-3 rounded-md border border-input-border p-3 transition-[background-color,border-color] duration-fast",
								isBanner
									? "flex-col"
									: "items-center @max-[15rem]/upload:flex-col @max-[15rem]/upload:items-start",
								// Large text on a small phone: "Uploading…" needs the room more than the icons do.
								"@max-[12rem]/upload:p-[8px] @max-[12rem]/upload:[&_button]:px-[8px] @max-[12rem]/upload:[&_button_svg]:hidden",
								!isSet && !uploading && "border-dashed",
								dragActive && "border-accent-foreground bg-accent",
							)}
						>
							{displayUrl && displayUrl !== missing ? (
								<img
									src={displayUrl}
									alt={name}
									onLoad={() => {
										if (retryRef.current !== displayUrl) return;
										retryRef.current = null;
										setStatus("Image loaded");
									}}
									onError={() => {
										// Crop goes away now.
										if (cropRef.current?.contains(document.activeElement)) mainRef.current?.focus();
										setMissing(displayUrl);
										if (retryRef.current !== displayUrl) return;
										retryRef.current = null;
										setStatus(MISSING);
									}}
									className={cn(
										"shrink-0 bg-muted",
										isBanner ? "h-28 w-full rounded-sm" : "size-20",
										aspectRatio === "logo" && "rounded-sm",
										aspectRatio === "square" && "rounded-full",
									)}
									style={{ objectFit: previewFit }}
								/>
							) : (
								!isBanner && (
									<span
										className={cn(
											"flex size-20 shrink-0 items-center justify-center bg-muted text-muted-foreground",
											aspectRatio === "square" ? "rounded-full" : "rounded-sm",
										)}
									>
										<ImageIcon className="size-5" aria-hidden="true" />
									</span>
								)
							)}
							{/* No room for one line: icons and words start at the same edge, also inside the space kept for "Uploading…". */}
							<div
								className={cn(
									"flex min-w-0 flex-wrap items-center gap-2 @max-[30rem]/upload:[&_button]:justify-start @max-[30rem]/upload:[&_button_span]:justify-start",
									!isBanner && "@max-[30rem]/upload:flex-col @max-[30rem]/upload:items-start",
								)}
							>
								{isMissing && (
									<p id={`${fieldId}-missing`} className="w-full text-helper text-muted-foreground">
										{MISSING}
									</p>
								)}
								<Button
									{...control}
									aria-describedby={
										[control["aria-describedby"], isMissing && `${fieldId}-missing`]
											.filter(Boolean)
											.join(" ") || undefined
									}
									ref={mainRef}
									variant="outline"
									size="sm"
									loading={uploading}
									loadingText="Uploading…"
									aria-label={uploading ? "Uploading…" : `${isSet ? "Replace" : "Upload"} ${name}`}
									onClick={() => inputRef.current?.click()}
								>
									<Upload aria-hidden="true" />
									{isSet ? "Replace" : "Upload"}
								</Button>
								{uploading && (
									<Button
										ref={cancelRef}
										variant="ghost"
										size="sm"
										onClick={() => {
											requestRef.current?.abort();
											mainRef.current?.focus();
										}}
									>
										Cancel
									</Button>
								)}
								{isSet && (
									<>
										{isMissing ? (
											<Button
												variant="ghost"
												size="sm"
												aria-label={`Try again to load ${name}`}
												onClick={() => {
													retryRef.current = displayUrl;
													setUploadError(null);
													setStatus("");
													// This button goes away with the message.
													mainRef.current?.focus();
													setMissing(null);
												}}
											>
												Try again
											</Button>
										) : (
											<Button
												ref={cropRef}
												variant="ghost"
												size="sm"
												disabled={uploading}
												loading={isReading}
												loadingText="Opening…"
												aria-label={isReading ? "Opening…" : `Crop ${name}`}
												onClick={() => void handleRecrop()}
											>
												<Crop aria-hidden="true" />
												Crop
											</Button>
										)}
										<Button
											variant="ghost"
											size="sm"
											disabled={uploading}
											aria-label={`Remove ${name}`}
											onClick={() => {
												readRef.current?.abort();
												setUploadError(null);
												setStatus("");
												setLocalPreview(null);
												onUploadComplete("");
												mainRef.current?.focus();
											}}
										>
											<X aria-hidden="true" />
											Remove
										</Button>
									</>
								)}
							</div>
							<input
								ref={inputRef}
								type="file"
								accept={ACCEPT}
								aria-label={name}
								onChange={handleChange}
								hidden
							/>
							<p role="status" className="sr-only">
								<span key={status.count}>{status.text}</span>
							</p>
						</div>
					</div>
				)}
			</FormField>

			<ImageCropDialog
				open={cropOpen}
				source={cropSource}
				preset={preset}
				fileName={cropFileName}
				onCancel={() => {
					setCropOpen(false);
					if (objectUrlRef.current) {
						URL.revokeObjectURL(objectUrlRef.current);
						objectUrlRef.current = null;
					}
					setCropSource(null);
				}}
				finalFocus={() => returnRef.current}
				onConfirm={(file) => {
					// Crop is off while the upload runs, so focus can't go back there.
					returnRef.current = mainRef.current;
					setCropOpen(false);
					if (objectUrlRef.current) {
						URL.revokeObjectURL(objectUrlRef.current);
						objectUrlRef.current = null;
					}
					setCropSource(null);
					upload(file);
				}}
			/>
		</>
	);
}
