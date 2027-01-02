import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesignForm } from "@/components/admin/appearance/design-form";
import { ReportBusyImage } from "@/components/admin/appearance/discard-count";
import { reportSignedOut } from "@/hooks/use-admin-session";
import { unsavedEditSnapshot, useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { ImageUploadField } from "./image-upload-field";

vi.mock("@/hooks/use-admin-session", () => ({ reportSignedOut: vi.fn() }));

// The cropper needs a real canvas; stand in a dialog that confirms straight away.
vi.mock("./image-crop-dialog", () => ({
	ImageCropDialog: ({ open, onConfirm }: { open: boolean; onConfirm: (file: File) => void }) =>
		open ? (
			<button
				type="button"
				onClick={() => onConfirm(new File(["x"], "crop.webp", { type: "image/webp" }))}
			>
				confirm crop
			</button>
		) : null,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const SAVED = "/api/images/avatar/saved.webp";
let sent: FormData[] = [];

/** A settings-style parent: value + saved baseline, reporting unsaved like every admin form. */
function Harness() {
	const [value, setValue] = useState(SAVED);
	const [saved, setSaved] = useState(SAVED);
	useUnsavedChanges(value !== saved);
	return (
		<>
			<ImageUploadField label="Avatar" value={value} purpose="avatar" onUploadComplete={setValue} />
			<button type="button" onClick={() => setSaved(value)}>
				save
			</button>
			<button type="button" onClick={() => setValue(saved)}>
				discard
			</button>
		</>
	);
}

async function uploadOnce() {
	const input = screen.getByLabelText(/avatar/i, { selector: "input" });
	fireEvent.change(input, {
		target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
	});
	fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
	await waitFor(() => expect(screen.queryByRole("button", { name: "confirm crop" })).toBeNull());
	const count = sent.length;
	await waitFor(() => expect(screen.getByRole("img").getAttribute("src")).toMatch(/^blob:/));
	return sent[count - 1];
}

it("names every action after its own field and always shows the limits", () => {
	const props = { purpose: "favicon" as const, aspectRatio: "logo" as const, id: "icon" };
	const { rerender } = render(
		<ImageUploadField label="Favicon" value="" onUploadComplete={vi.fn()} {...props} />,
	);
	const main = screen.getByRole("button", { name: "Upload Favicon" });
	expect(main.id).toBe("icon");
	expect(main.getAttribute("aria-describedby")).toBe("icon-hint");
	expect(screen.getByText("PNG, JPG, GIF or WebP, up to 50 MB.")).toBeTruthy();
	expect(screen.getAllByRole("button")).toHaveLength(1);

	rerender(
		<ImageUploadField
			label="Favicon"
			hint="256 × 256"
			value={SAVED}
			error="Add an image"
			onUploadComplete={vi.fn()}
			{...props}
		/>,
	);
	expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
		"Replace Favicon",
		"Crop Favicon",
		"Remove Favicon",
	]);
	expect(screen.getByText("256 × 256. PNG, JPG, GIF or WebP, up to 50 MB.")).toBeTruthy();
	const invalid = screen.getByRole("button", { name: "Replace Favicon" });
	expect(invalid.getAttribute("aria-invalid")).toBe("true");
	expect(invalid.getAttribute("aria-describedby")).toBe("icon-hint icon-error");
	cleanup();
});

it("lines its buttons up in one column when narrow", () => {
	const classes = (aspectRatio: "square" | "banner") => {
		render(
			<ImageUploadField
				label="Photo"
				value={SAVED}
				purpose="avatar"
				aspectRatio={aspectRatio}
				onUploadComplete={vi.fn()}
			/>,
		);
		const names = screen.getByRole("button", { name: "Replace Photo" }).parentElement?.className;
		cleanup();
		return names?.split(" ");
	};
	const column = "@max-[30rem]/upload:flex-col";
	const start = "@max-[30rem]/upload:[&_button_span]:justify-start";
	expect(classes("square")).toEqual(expect.arrayContaining([column, start]));
	expect(classes("banner")).toContain(start);
	expect(classes("banner")).not.toContain(column);
});

describe("ImageUploadField", () => {
	beforeEach(() => {
		sent = [];
		let n = 0;
		let blob = 0;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				sent.push(init.body as FormData);
				n += 1;
				return new Response(JSON.stringify({ publicUrl: `/api/images/avatar/up-${n}.webp` }));
			}),
		);
		URL.createObjectURL = vi.fn(() => `blob:local-${++blob}`);
		URL.revokeObjectURL = vi.fn();
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		// The field says everything itself.
		expect(toast.error).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
	});

	const field = () =>
		document.querySelector<HTMLElement>("[data-slot=image-upload]") as HTMLElement;
	const status = () => screen.getByRole("status").textContent;
	const png = (name = "me.png") => new File(["x"], name, { type: "image/png" });

	it("takes a chosen, a dropped and a pasted file the same way", async () => {
		render(<Harness />);
		const ways = [
			() => fireEvent.drop(field(), { dataTransfer: { files: [png()] } }),
			() => fireEvent.paste(field(), { clipboardData: { files: [png()] } }),
			() =>
				fireEvent.change(document.querySelector("input[type=file]") as HTMLElement, {
					target: { files: [png()] },
				}),
		];
		for (const [index, way] of ways.entries()) {
			way();
			fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
			await waitFor(() => expect(status()).toBe("Image uploaded"));
			expect(sent).toHaveLength(index + 1);
		}
	});

	it("shows a dragged file is welcome, and stops when it leaves", () => {
		render(<Harness />);
		fireEvent.dragOver(field());
		expect(field().dataset.dragging).toBe("true");
		fireEvent.dragLeave(field());
		expect(field().dataset.dragging).toBeUndefined();
	});

	it("keeps the reason a file was refused in the field until the next try", async () => {
		render(<Harness />);
		fireEvent.drop(field(), {
			dataTransfer: { files: [new File(["x"], "a.txt", { type: "text/plain" })] },
		});
		const wrong = "That isn't an image. Choose a PNG, JPG, GIF or WebP file.";
		expect(status()).toBe(wrong);
		const main = screen.getByRole("button", { name: "Replace Avatar" });
		const errorId = main.getAttribute("aria-describedby")?.split(" ")[1] ?? "";
		expect(document.getElementById(errorId)?.textContent).toBe(wrong);

		const big = png();
		Object.defineProperty(big, "size", { value: 51 * 1024 * 1024 });
		fireEvent.drop(field(), { dataTransfer: { files: [big] } });
		expect(document.getElementById(errorId)?.textContent).toBe(
			"That image is over 50\u00a0MB. Choose a smaller one.",
		);

		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		expect(document.getElementById(errorId)).toBeNull();
		await screen.findByRole("button", { name: "confirm crop" });
	});

	// Only the crop is uploaded, so the server's 5 MB limit is not for the original.
	it("lets a large photo reach the crop dialog", async () => {
		render(<Harness />);
		const photo = png();
		Object.defineProperty(photo, "size", { value: 9 * 1024 * 1024 });
		fireEvent.drop(field(), { dataTransfer: { files: [photo] } });
		await screen.findByRole("button", { name: "confirm crop" });
		expect(screen.queryByText(/That image is over/)).toBeNull();
	});

	it("says it is uploading, protects it, and Cancel keeps the earlier image", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				(_url: string, init: RequestInit) =>
					new Promise((_resolve, reject) => {
						init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
					}),
			),
		);
		const onUploadComplete = vi.fn();
		const reportBusy = vi.fn();
		render(
			<ReportBusyImage value={reportBusy}>
				<ImageUploadField
					label="Avatar"
					value={SAVED}
					purpose="avatar"
					onUploadComplete={onUploadComplete}
				/>
			</ReportBusyImage>,
		);
		expect(unsavedEditSnapshot().dirty).toBe(false);
		expect(reportBusy).not.toHaveBeenCalled();
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));

		const main = await screen.findByRole("button", { name: "Uploading…" });
		expect(status()).toBe("Uploading…");
		expect(main.getAttribute("aria-busy")).toBe("true");
		await waitFor(() => expect(unsavedEditSnapshot().dirty).toBe(true));
		for (const name of ["Crop Avatar", "Remove Avatar"]) {
			expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
		}

		screen.getByRole("button", { name: "Cancel" }).focus();
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull());
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Replace Avatar" }));
		expect(screen.getByRole("img").getAttribute("src")).toBe(SAVED);
		expect(onUploadComplete).not.toHaveBeenCalled();
		expect(status()).toBe("");
		// The flag is dropped in an effect, which can run a moment after the button is gone.
		await waitFor(() => expect(unsavedEditSnapshot().dirty).toBe(false));
		// Once for the crop and the upload together: a gap between them would let a save through.
		expect(reportBusy.mock.calls).toEqual([[true], [false]]);
	});

	it("moves focus to the main button after Remove", () => {
		render(<Harness />);
		const remove = screen.getByRole("button", { name: "Remove Avatar" });
		remove.focus();
		fireEvent.click(remove);
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Upload Avatar" }));
	});

	it("says when the session has ended", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })),
		);
		render(<Harness />);
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(status()).toBe("Couldn't upload the image. You're signed out."));
		await waitFor(() => expect(reportSignedOut).toHaveBeenCalled());
	});

	it("shows the selected image fit without changing other upload previews", () => {
		const props = {
			label: "Image",
			value: SAVED,
			purpose: "block_image" as const,
			onUploadComplete: () => {},
		};
		const { rerender } = render(<ImageUploadField {...props} previewFit="contain" />);
		expect(getComputedStyle(screen.getByRole("img")).objectFit).toBe("contain");
		rerender(<ImageUploadField {...props} previewFit="cover" />);
		expect(getComputedStyle(screen.getByRole("img")).objectFit).toBe("cover");
		rerender(<ImageUploadField {...props} purpose="avatar" />);
		expect(getComputedStyle(screen.getByRole("img")).objectFit).toBe("cover");
	});

	it("keeps the earlier upload when Cancel comes after the server stored the new one", async () => {
		// The server's own rule: it deletes what `replaces` names before it answers.
		const stored = new Set<string>();
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				const body = init.body as FormData;
				sent.push(body);
				const publicUrl = `/api/images/avatar/up-${sent.length}.webp`;
				stored.add(publicUrl);
				stored.delete(String(body.get("replaces")));
				return new Response(JSON.stringify({ publicUrl }));
			}),
		);
		let decoded: (size: unknown) => void = () => {};
		render(<Harness />);
		await uploadOnce();
		await waitFor(() => expect(status()).toBe("Image uploaded"));

		const decode = vi.fn(
			() =>
				new Promise((resolve) => {
					decoded = resolve;
				}),
		);
		vi.stubGlobal("createImageBitmap", decode);
		await uploadOnce();
		await waitFor(() => expect(decode).toHaveBeenCalled());
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		await act(async () => decoded({ width: 1, height: 1, close: () => {} }));
		await waitFor(() => expect(status()).toBe(""));

		expect(screen.getByRole("img").getAttribute("src")).toBe("/api/images/avatar/up-1.webp");
		expect([...stored]).toContain("/api/images/avatar/up-1.webp");
		expect(sent.map((body) => body.get("replaces"))).toEqual([null, null]);
	});

	it.each([
		undefined,
		7,
		"https://x.example/a.png",
		"/api/images/avatar/",
		"/api/images/avatar/a.svg",
		"/api/images/logo/a.png",
	])("keeps the earlier image when the answer has no usable address (%s)", async (publicUrl) => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify({ publicUrl }))),
		);
		render(<Harness />);
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(status()).toBe("Couldn't upload the image. Try again."));
		expect(screen.getByRole("img").getAttribute("src")).toBe(SAVED);
	});

	it("says it again when the same wrong file is dropped twice", async () => {
		render(<Harness />);
		const wrong = () =>
			fireEvent.drop(field(), {
				dataTransfer: { files: [new File(["x"], "a.txt", { type: "text/plain" })] },
			});
		wrong();
		const added: string[] = [];
		const watch = new MutationObserver((list) => {
			for (const { addedNodes } of list)
				for (const node of addedNodes) added.push(node.textContent ?? "");
		});
		watch.observe(screen.getByRole("status"), {
			childList: true,
			subtree: true,
			characterData: true,
		});
		wrong();
		await waitFor(() =>
			expect(added).toEqual(["That isn't an image. Choose a PNG, JPG, GIF or WebP file."]),
		);
		watch.disconnect();
	});

	it("says when the saved picture didn't load, and tries the same address again", () => {
		const text = "This image didn't load. Try again, or choose Replace to use another one.";
		render(<Harness />);
		fireEvent.error(screen.getByRole("img"));
		const main = screen.getByRole("button", { name: "Replace Avatar" });
		expect(main.getAttribute("aria-describedby")?.split(" ")).toContain(screen.getByText(text).id);
		expect(main.getAttribute("aria-invalid")).toBeNull();
		expect(status()).toBe("");
		expect(screen.queryByRole("button", { name: "Crop Avatar" })).toBeNull();
		expect(screen.getByRole("button", { name: "Remove Avatar" })).toBeTruthy();

		const tryAgain = () => {
			const button = screen.getByRole("button", { name: "Try again to load Avatar" });
			button.focus();
			fireEvent.click(button);
			expect(screen.getByRole("img").getAttribute("src")).toBe(SAVED);
			expect(screen.queryByText(text)).toBeNull();
			expect(document.activeElement).toBe(main);
		};
		tryAgain();
		fireEvent.error(screen.getByRole("img"));
		// In the field, and in the status line because the person asked.
		expect(screen.getAllByText(text)).toHaveLength(2);
		expect(status()).toBe(text);

		tryAgain();
		fireEvent.load(screen.getByRole("img"));
		expect(screen.queryByText(text)).toBeNull();
		expect(screen.getByRole("button", { name: "Crop Avatar" })).toBeTruthy();
		expect(status()).toBe("Image loaded");
	});

	it("stacks the picture above the buttons in a narrow field", () => {
		render(
			<ImageUploadField
				label="Logo"
				purpose="logo"
				aspectRatio="logo"
				value=""
				onUploadComplete={vi.fn()}
			/>,
		);
		expect(field().parentElement?.classList).toContain("@container/upload");
		expect(field().classList).toContain("@max-[15rem]/upload:flex-col");
		expect(field().classList).toContain("@max-[12rem]/upload:[&_button_svg]:hidden");
	});

	it("drops a picture that arrives after Remove, a new file or leaving", async () => {
		let answer: (response: Response) => void = () => {};
		vi.stubGlobal(
			"fetch",
			vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						answer = resolve;
					}),
			),
		);
		const arrive = () =>
			act(async () => {
				answer(new Response("picture"));
				await new Promise((resolve) => setTimeout(resolve, 20));
			});
		const crop = () => fireEvent.click(screen.getByRole("button", { name: "Crop Avatar" }));

		const { unmount } = render(<Harness />);
		crop();
		expect(screen.getByRole("button", { name: "Crop Avatar" }).getAttribute("aria-busy")).toBe(
			"true",
		);
		const remove = screen.getByRole<HTMLButtonElement>("button", { name: "Remove Avatar" });
		expect(remove.disabled).toBe(false);
		fireEvent.click(remove);
		expect(screen.queryByRole("button", { busy: true })).toBeNull();
		await arrive();
		expect(screen.queryByRole("button", { name: "confirm crop" })).toBeNull();
		unmount();

		// The new file's own dialog opens; the old picture doesn't take its place.
		const second = render(<Harness />);
		crop();
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		await screen.findByRole("button", { name: "confirm crop" });
		const made = vi.mocked(URL.createObjectURL).mock.calls.length;
		await arrive();
		expect(URL.createObjectURL).toHaveBeenCalledTimes(made);
		expect(screen.queryByRole("button", { busy: true })).toBeNull();
		second.unmount();

		const third = render(<Harness />);
		crop();
		third.unmount();
		await arrive();
		expect(URL.createObjectURL).toHaveBeenCalledTimes(made);
	});

	it("ends an upload under way when the form is discarded, also when the answer is there", async () => {
		const answers: Array<(response: Response) => void> = [];
		const signals: Array<AbortSignal | null | undefined> = [];
		vi.stubGlobal(
			"fetch",
			vi.fn((_url: string, { signal }: RequestInit) => {
				signals.push(signal);
				// The worst case: the answer is on its way already, so ending the request does not stop it.
				return new Promise<Response>((resolve) => answers.push(resolve));
			}),
		);
		const saves = vi.fn();
		function Page({ saved }: { saved: string }) {
			const [form, setForm] = useState({ name: "", photo: saved });
			const isDirty = form.name !== "" || form.photo !== saved;
			return (
				<DesignForm
					root={{ current: null }}
					bar={{
						isDirty,
						isSaving: false,
						onSave: () => saves(form),
						onDiscard: () => setForm({ name: "", photo: saved }),
					}}
				>
					<input
						aria-label="Name"
						value={form.name}
						onChange={({ target }) => setForm((now) => ({ ...now, name: target.value }))}
					/>
					<ImageUploadField
						label="Avatar"
						purpose="avatar"
						value={form.photo}
						onUploadComplete={(photo) => setForm((now) => ({ ...now, photo }))}
					/>
				</DesignForm>
			);
		}
		for (const saved of ["", SAVED]) {
			const index = answers.length;
			const { unmount } = render(<Page saved={saved} />);
			const name = (value: string) =>
				fireEvent.change(screen.getByLabelText("Name"), { target: { value } });
			name("Wolf");
			fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
			fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
			await screen.findByRole("button", { name: "Uploading…" });
			fireEvent.click(screen.getByRole("button", { name: "Discard" }));
			await act(async () => {
				answers[index]?.(
					new Response(JSON.stringify({ publicUrl: "/api/images/avatar/late.webp" })),
				);
				await new Promise((resolve) => setTimeout(resolve, 20));
			});
			expect(screen.queryByText("Image uploaded")).toBeNull();
			expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
			expect(
				screen.getByRole("button", { name: `${saved ? "Replace" : "Upload"} Avatar` }),
			).toBeTruthy();
			expect(screen.queryByRole("img")?.getAttribute("src") ?? "").toBe(saved);
			expect(unsavedEditSnapshot().dirty).toBe(false);
			expect(signals[index]?.aborted).toBe(true);
			name("Later");
			fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
			expect(saves).toHaveBeenLastCalledWith({ name: "Later", photo: saved });
			unmount();
		}
	});

	it("drops a picture being read for Crop when the form is discarded", async () => {
		let answer: (response: Response) => void = () => {};
		vi.stubGlobal(
			"fetch",
			vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						answer = resolve;
					}),
			),
		);
		render(
			<DesignForm
				root={{ current: null }}
				bar={{ isDirty: true, isSaving: false, onSave: vi.fn(), onDiscard: vi.fn() }}
			>
				<ImageUploadField
					label="Avatar"
					purpose="avatar"
					value={SAVED}
					onUploadComplete={vi.fn()}
				/>
			</DesignForm>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Crop Avatar" }));
		fireEvent.click(screen.getByRole("button", { name: "Discard" }));
		await act(async () => {
			answer(new Response("picture"));
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(screen.queryByRole("button", { name: "confirm crop" })).toBeNull();
		expect(screen.getByRole("button", { name: "Crop Avatar" })).toBeTruthy();
	});

	it("drops the local preview when the parent discards the upload", async () => {
		render(<Harness />);
		await uploadOnce();
		await waitFor(() => expect(status()).toBe("Image uploaded"));

		act(() => fireEvent.click(screen.getByRole("button", { name: "discard" })));
		expect(screen.getByRole("img").getAttribute("src")).toBe(SAVED);
		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-2");
	});

	it("shows the endpoint's reason when an upload is rejected", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(JSON.stringify({ error: "File content does not match its type." }), {
						status: 400,
					}),
			),
		);
		render(<Harness />);
		const input = screen.getByLabelText(/avatar/i, { selector: "input" });
		fireEvent.change(input, {
			target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
		});
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() =>
			expect(status()).toBe("Couldn't upload the image. File content does not match its type."),
		);
		expect(screen.getByRole("img").getAttribute("src")).toBe(SAVED);
	});

	it("doesn't show the words of a server fault", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify({ error: "Internal error" }), { status: 500 })),
		);
		render(<Harness />);
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(status()).toBe("Couldn't upload the image. Try again."));
	});

	it("says to wait after too many uploads", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response("Too many requests. Wait a minute and try again.", { status: 429 }),
			),
		);
		render(<Harness />);
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() =>
			expect(status()).toBe("Couldn't upload the image. Wait a minute and try again."),
		);
	});

	it("shows why when image storage isn't set up", async () => {
		const error = "Image storage isn't set up yet.";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify({ error }), { status: 503 })),
		);
		render(<Harness />);
		fireEvent.drop(field(), { dataTransfer: { files: [png()] } });
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(status()).toBe(`Couldn't upload the image. ${error}`));
	});

	it("doesn't open the cropper on an image the server no longer has", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("Not found", { status: 404 })),
		);
		render(<Harness />);
		fireEvent.click(screen.getByRole("button", { name: "Crop Avatar" }));
		await waitFor(() =>
			expect(status()).toBe("Couldn't open the image to crop it. Upload it again."),
		);
		expect(screen.queryByRole("button", { name: "confirm crop" })).toBeNull();
	});
});
