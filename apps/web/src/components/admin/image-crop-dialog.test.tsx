import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import type Cropper from "react-easy-crop";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CROP_PRESETS } from "@/lib/image-crop-presets";
import { clampMove, croppedFile, encodeCrop, ImageCropDialog } from "./image-crop-dialog";
import { ImageUploadField } from "./image-upload-field";

// jsdom has no layout and no canvas: this stand-in reports a 400 × 200 picture
// under a 200 × 200 frame, and keeps the props it was given.
let cropper: Partial<ComponentProps<typeof Cropper>> = {};
/** The picture's own size, and a picture that never arrives. */
let natural = { naturalWidth: 800, naturalHeight: 400 };
let isStuck = false;
const area = { x: 0, y: 0, width: 200, height: 200 };
vi.mock("react-easy-crop", async () => {
	const { useEffect } = await import("react");
	return {
		default: (props: ComponentProps<typeof Cropper>) => {
			cropper = props;
			useEffect(() => {
				if (isStuck) return;
				props.setMediaSize?.({ width: 400, height: 200, ...natural });
				props.setCropSize?.({ width: 200, height: 200 });
				props.onMediaLoaded?.({ width: 400, height: 200, ...natural });
				props.onCropAreaChange?.(area, area);
			}, []);
			return <i data-testid="cropper" />;
		},
	};
});

describe("crop dialog", () => {
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		natural = { naturalWidth: 800, naturalHeight: 400 };
		isStuck = false;
	});

	function open(purpose: keyof typeof CROP_PRESETS = "avatar") {
		const onCancel = vi.fn();
		const onConfirm = vi.fn();
		render(
			<ImageCropDialog
				open
				source="blob:picture"
				preset={CROP_PRESETS[purpose]}
				onCancel={onCancel}
				onConfirm={onConfirm}
			/>,
		);
		return { onCancel, onConfirm };
	}
	const press = (name: string) => {
		const button = screen.getByRole("button", { name });
		button.focus();
		fireEvent.click(button);
		return button;
	};

	it("starts on the picture, and moves it 24 pixels with the arrow keys and the buttons", async () => {
		open();
		const picture = screen.getByRole("application", { name: "Image position" });
		await waitFor(() => expect(document.activeElement).toBe(picture));
		fireEvent.keyDown(picture, { key: "ArrowRight" });
		expect(cropper.crop).toEqual({ x: 24, y: 0 });
		press("Move image left");
		press("Move image left");
		expect(cropper.crop).toEqual({ x: -24, y: 0 });
	});

	it("stops at the edge of the picture, and the button keeps focus", () => {
		open();
		let button = screen.getByRole("button", { name: "Move image right" });
		for (let presses = 0; presses < 9; presses++) button = press("Move image right");
		// (400 - 200) / 2: the frame is still full of picture.
		expect(cropper.crop).toEqual({ x: 100, y: 0 });
		expect((button as HTMLButtonElement).disabled).toBe(false);
		expect(document.activeElement).toBe(button);
		press("Move image up");
		expect(cropper.crop).toEqual({ x: 100, y: 0 });

		// Twice as large, so there is room up and down too.
		fireEvent.change(screen.getByRole("slider", { name: "Zoom" }), { target: { value: "2" } });
		press("Move image up");
		expect(cropper.crop).toEqual({ x: 100, y: -24 });
	});

	it("swaps the sides of the picture when it is turned", () => {
		open();
		press("Turn the image 90 degrees");
		expect(screen.getByRole("status").textContent).toBe("Turned 90 degrees");
		press("Move image right");
		expect(cropper.crop).toEqual({ x: 0, y: 0 });
		press("Move image down");
		expect(cropper.crop).toEqual({ x: 0, y: 24 });
	});

	it("zooms from 1 to 4 in steps of 0.1 and says how much", () => {
		open();
		const zoom = screen.getByRole<HTMLInputElement>("slider", { name: "Zoom" });
		expect([zoom.min, zoom.max, zoom.step]).toEqual(["1", "4", "0.1"]);
		expect(zoom.getAttribute("aria-valuetext")).toBe("1 time");
		fireEvent.change(zoom, { target: { value: "1.5" } });
		expect(zoom.getAttribute("aria-valuetext")).toBe("1.5 times");
	});

	it("keeps a logo's own shape, also when it is turned", () => {
		open("logo");
		expect(cropper.aspect).toBe(2);
		press("Turn the image 90 degrees");
		expect(cropper.aspect).toBe(0.5);
	});

	it("stays open with the reason when the picture can't be used", async () => {
		vi.stubGlobal(
			"Image",
			class {
				onerror?: () => void;
				set src(_: string) {
					queueMicrotask(() => this.onerror?.());
				}
			},
		);
		const { onConfirm } = open();
		fireEvent.click(screen.getByRole("button", { name: "Use this crop" }));
		const region = await screen.findByRole("alert");
		expect(region.textContent).toBe("Couldn't use this image. Try a smaller one.");
		expect(region.querySelector("svg")).not.toBeNull();
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it.each([
		["wolf.GIF", true],
		["wolf.webp", true],
		["wolf.png", false],
		[undefined, false],
	])("says that a crop holds one frame when the file can be animated (%s)", (fileName, isSaid) => {
		render(
			<ImageCropDialog
				open
				source="blob:picture"
				fileName={fileName}
				preset={CROP_PRESETS.banner}
				onCancel={vi.fn()}
				onConfirm={vi.fn()}
			/>,
		);
		const how = "Drag the image or use the arrows to move it. Use the slider to zoom.";
		const still = " If the image is animated, only its first frame is saved.";
		expect(screen.getByRole("dialog", { description: isSaid ? how + still : how })).toBeTruthy();
	});

	it("says where the picture is, when it can't move further, and every turn", () => {
		open();
		const status = () => screen.getByRole("status").textContent;
		const picture = screen.getByRole("application", { description: "In the middle." });
		const where = () =>
			document.getElementById(picture.getAttribute("aria-describedby") ?? "")?.textContent;
		press("Move image left");
		expect(status()).toBe("Moved 24 pixels left from the middle.");
		expect(where()).toBe("Moved 24 pixels left from the middle.");
		for (let presses = 0; presses < 6; presses++) press("Move image left");
		expect(status()).toBe("The image can't move further left.");
		expect(where()).toBe("Moved 100 pixels left from the middle.");
		for (const text of [
			"Turned 90 degrees",
			"Turned 180 degrees",
			"Turned 270 degrees",
			"Turned back to the start",
		]) {
			press("Turn the image 90 degrees");
			expect(status()).toBe(text);
		}
	});

	const useCrop = () => screen.getByRole<HTMLButtonElement>("button", { name: "Use this crop" });

	it("doesn't draw a picture of over 64 million pixels", () => {
		natural = { naturalWidth: 20_000, naturalHeight: 20_000 };
		open();
		expect(screen.getByRole("alert").textContent).toBe(
			"This image is too big to crop here. Choose one under 8,000 pixels wide and high.",
		);
		expect(screen.queryByTestId("cropper")).toBeNull();
		expect(useCrop().disabled).toBe(true);
	});

	it("can't be used before the picture is there, or when it doesn't open", () => {
		isStuck = true;
		open();
		expect(useCrop().disabled).toBe(true);
		expect(screen.getByRole("status").textContent).toBe("Opening the image…");
		act(() => cropper.mediaProps?.onError?.({} as never));
		expect(screen.getByRole("alert").textContent).toBe(
			"Couldn't open this image. Choose Cancel, then try a PNG, JPG, GIF or WebP file.",
		);
		expect(screen.getByRole("status").textContent).toBe("");
		// The real cropper still reports an area of that picture.
		const empty = { x: 0, y: 0, width: Number.NaN, height: Number.NaN };
		act(() => cropper.onCropAreaChange?.(area, empty));
		expect(useCrop().disabled).toBe(true);
		cleanup();

		// It loads, but has no size, as an SVG with width="0" does.
		open();
		expect(screen.getByRole("alert").textContent).toBe("");
		act(() => {
			cropper.onCropAreaChange?.(area, empty);
			cropper.onMediaLoaded?.({ width: 0, height: 0, naturalWidth: 0, naturalHeight: 0 });
		});
		expect(screen.getByRole("alert").textContent).toBe(
			"Couldn't open this image. Choose Cancel, then try a PNG, JPG, GIF or WebP file.",
		);
		expect(screen.getByRole("status").textContent).toBe("");
		expect(useCrop().disabled).toBe(true);
		cleanup();

		open();
		act(() => cropper.onCropAreaChange?.(area, area));
		expect(useCrop().disabled).toBe(false);
		expect(screen.getByRole("status").textContent).toBe("");
	});

	it("moves, turns and zooms nothing while there is no picture, and says only that", () => {
		const names = [
			"Move image up",
			"Move image down",
			"Move image left",
			"Move image right",
			"Turn the image 90 degrees",
		];
		const expectOff = (isOff: boolean) => {
			for (const name of names) {
				expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled, name).toBe(isOff);
			}
			expect(screen.getByRole<HTMLInputElement>("slider", { name: "Zoom" }).disabled).toBe(isOff);
			expect(useCrop().disabled).toBe(isOff);
			const cancel = screen.getByRole<HTMLButtonElement>("button", { name: "Cancel" });
			expect(cancel.disabled).toBe(false);
		};
		isStuck = true;
		open();
		const region = screen.getByRole("alert");
		const picture = screen.getByRole("application", { name: "Image position" });
		const where = () =>
			document.getElementById(picture.getAttribute("aria-describedby") ?? "")?.textContent;
		expect(region.textContent).toBe("");
		expectOff(true);
		act(() => cropper.mediaProps?.onError?.({} as never));
		// The same region as before the message.
		expect(screen.getByRole("alert")).toBe(region);
		expect(region.textContent).toBe(
			"Couldn't open this image. Choose Cancel, then try a PNG, JPG, GIF or WebP file.",
		);
		expectOff(true);
		press("Turn the image 90 degrees");
		// Not taken from the dialog either, so it can scroll.
		expect(fireEvent.keyDown(picture, { key: "ArrowRight" })).toBe(true);
		expect(cropper.crop).toEqual({ x: 0, y: 0 });
		expect(screen.getByRole("status").textContent).toBe("");
		expect(where()).toBe("");
		cleanup();

		isStuck = false;
		natural = { naturalWidth: 20_000, naturalHeight: 20_000 };
		open();
		expectOff(true);
		cleanup();

		natural = { naturalWidth: 800, naturalHeight: 400 };
		open();
		expectOff(false);
	});

	it.each([
		new File(["original"], "me.png", { type: "image/png" }),
		new File(["<svg/>"], "me.svg", { type: "image/svg+xml" }),
	])(
		"sends the cropped bytes, not the chosen file, and gives focus back to Replace ($name)",
		async (chosen) => {
			vi.stubGlobal(
				"Image",
				class {
					naturalWidth = 800;
					naturalHeight = 400;
					onload?: () => void;
					set src(_: string) {
						queueMicrotask(() => this.onload?.());
					}
				},
			);
			const drawImage = vi.fn();
			const noop = () => {};
			vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
				fillRect: noop,
				scale: noop,
				translate: noop,
				rotate: noop,
				drawImage,
			} as never);
			vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) =>
				done(new Blob(["cropped"], { type })),
			);
			URL.createObjectURL = vi.fn(() => "blob:chosen");
			URL.revokeObjectURL = vi.fn();
			const request = vi.fn(
				async (_url: string, _init: RequestInit) =>
					new Response(JSON.stringify({ publicUrl: "/api/images/avatar/up-1.jpg" })),
			);
			vi.stubGlobal("fetch", request);

			function Field() {
				const [value, setValue] = useState("");
				return (
					<ImageUploadField
						label="Avatar"
						purpose="avatar"
						value={value}
						onUploadComplete={setValue}
					/>
				);
			}
			render(<Field />);
			fireEvent.drop(document.querySelector("[data-slot=image-upload]") as HTMLElement, {
				dataTransfer: { files: [chosen] },
			});
			fireEvent.click(await screen.findByRole("button", { name: "Use this crop" }));

			await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
			const body = request.mock.calls[0]?.[1].body as FormData;
			const sent = body.get("file") as File;
			expect([sent.name, sent.type, sent.size]).toEqual(["me.jpg", "image/jpeg", 7]);
			expect(drawImage).toHaveBeenCalledTimes(1);
			const replace = await screen.findByRole("button", { name: "Replace Avatar" });
			await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
			await waitFor(() => expect(document.activeElement).toBe(replace));
		},
	);

	it("closes with Escape and Cancel, not with a press outside", () => {
		const { onCancel } = open();
		const backdrop = document.querySelector("[data-slot=dialog-overlay]") as HTMLElement;
		fireEvent.pointerDown(backdrop);
		fireEvent.mouseDown(backdrop);
		fireEvent.click(backdrop);
		expect(onCancel).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onCancel).toHaveBeenCalledTimes(1);
		fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
		expect(onCancel).toHaveBeenCalledTimes(2);
	});

	it("says it again when the same move is stopped twice, also with the arrow keys", async () => {
		open();
		const picture = screen.getByRole("application", { name: "Image position" });
		for (let presses = 0; presses < 6; presses++) press("Move image left");
		const status = screen.getByRole("status");
		const text = "The image can't move further left.";
		expect(status.textContent).toBe(text);
		const records: string[] = [];
		const watch = new MutationObserver((list) => {
			for (const { addedNodes } of list)
				for (const node of addedNodes) records.push(node.textContent ?? "");
		});
		watch.observe(status, { childList: true, subtree: true, characterData: true });
		press("Move image left");
		await waitFor(() => expect(records).toEqual([text]));
		fireEvent.keyDown(picture, { key: "ArrowLeft" });
		await waitFor(() => expect(records).toEqual([text, text]));
		act(() => cropper.onCropChange?.({ x: 0, y: 0 }));
		await act(async () => {});
		expect(records).toHaveLength(2);
		watch.disconnect();
	});

	it("drops a crop that is ready after the page was left", async () => {
		vi.stubGlobal(
			"Image",
			class {
				naturalWidth = 800;
				naturalHeight = 400;
				onload?: () => void;
				set src(_: string) {
					queueMicrotask(() => this.onload?.());
				}
			},
		);
		const noop = () => {};
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
			fillRect: noop,
			scale: noop,
			translate: noop,
			rotate: noop,
			drawImage: noop,
		} as never);
		let finish = () => {};
		vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) => {
			finish = () => done(new Blob(["cropped"], { type }));
		});
		URL.createObjectURL = vi.fn(() => "blob:chosen");
		URL.revokeObjectURL = vi.fn();
		const request = vi.fn(async () => new Response("{}"));
		vi.stubGlobal("fetch", request);
		const { unmount } = render(
			<ImageUploadField label="Avatar" purpose="avatar" value="" onUploadComplete={vi.fn()} />,
		);
		fireEvent.drop(document.querySelector("[data-slot=image-upload]") as HTMLElement, {
			dataTransfer: { files: [new File(["x"], "me.png", { type: "image/png" })] },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Use this crop" }));
		await waitFor(() => expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalled());
		unmount();
		await act(async () => {
			finish();
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(request).not.toHaveBeenCalled();
		expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
	});

	it("lets the picture buttons and the zoom slider wrap", () => {
		open();
		const row = screen.getByRole("button", { name: "Move image up" }).parentElement;
		const zoom = screen.getByRole("slider", { name: "Zoom" });
		expect(row?.classList).toContain("flex-wrap");
		expect(zoom.parentElement?.classList).toContain("flex-wrap");
		expect(zoom.classList).toContain("basis-32");
	});

	it("never lets a small picture move at all", () => {
		expect(clampMove(24, 100, 200)).toBe(0);
		expect(clampMove(-500, 400, 200)).toBe(-100);
	});
});

/** A canvas whose encoder only speaks the given types (WebKit can't encode WebP). */
function canvasEncoding(supported: string[]) {
	const canvas = document.createElement("canvas");
	const toBlob = vi.fn((cb: BlobCallback, type?: string) => {
		const out = type && supported.includes(type) ? type : "image/png";
		cb(new Blob(["x"], { type: out }));
	});
	canvas.toBlob = toBlob as HTMLCanvasElement["toBlob"];
	return { canvas, toBlob };
}

describe("crop export", () => {
	it("names the file after the bytes actually encoded", async () => {
		const { canvas } = canvasEncoding(["image/webp", "image/jpeg"]);
		const webp = croppedFile(await encodeCrop(canvas, "webp"), "photo.heic");
		expect([webp.name, webp.type]).toEqual(["photo.webp", "image/webp"]);

		const png = croppedFile(await encodeCrop(canvas, "png"), "avatar.jpg");
		expect([png.name, png.type]).toEqual(["avatar.png", "image/png"]);
	});

	it("falls back to JPEG when the browser can't encode WebP", async () => {
		const { canvas, toBlob } = canvasEncoding(["image/jpeg"]);
		const file = croppedFile(await encodeCrop(canvas, "webp"), "banner.png");
		// Not "banner.webp" with PNG bytes, which the server's signature check rejects.
		expect([file.name, file.type]).toEqual(["banner.jpg", "image/jpeg"]);
		expect(toBlob).toHaveBeenLastCalledWith(expect.any(Function), "image/jpeg", 0.9);
	});

	it("encodes the JPEG preset (avatar) as .jpg", async () => {
		const { canvas, toBlob } = canvasEncoding(["image/webp", "image/jpeg"]);
		const file = croppedFile(await encodeCrop(canvas, "jpeg"), "me.png");
		expect([file.name, file.type]).toEqual(["me.jpg", "image/jpeg"]);
		expect(toBlob).toHaveBeenLastCalledWith(expect.any(Function), "image/jpeg", 0.85);
	});
});
