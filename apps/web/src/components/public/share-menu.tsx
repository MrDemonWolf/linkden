import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Menu } from "@base-ui/react/menu";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Toaster, toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { palette } from "./page-colors";
import { LinkIcon, QrCodeIcon, ShareIcon } from "./page-icons";
import { pageLocale, pagePortal } from "./use-lazy-part";
import { usePageColorMode } from "./use-page-color-mode";

export interface ShareMenuProps {
	/** The owner's name, for the device's share sheet. */
	title: string;
	open: boolean;
	/** Opened with the keyboard: the item that gets focus. */
	focus: "first" | "last" | null;
	onClose: () => void;
	buttonRef: RefObject<HTMLButtonElement | null>;
}

const surface: React.CSSProperties = {
	backgroundColor: palette.card,
	color: palette.cardFg,
	borderColor: palette.border,
};
// The highlight fill alone is invisible on the presets where `muted` equals
// `card` (most dark ones), so the roving focus also draws a 2px outline.
const itemClass =
	"flex min-h-11 cursor-default select-none items-center gap-2 rounded-lg px-3 text-small outline-none data-[highlighted]:bg-(--ld-muted) data-[highlighted]:outline-solid data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2";
const itemStyle: React.CSSProperties = { outlineColor: palette.ring };

/** The page's own address. The one in the bar may hold a click code of the app the visitor came from. */
const pageAddress = () => `${window.location.origin}/`;

/** Base UI's popup focuses itself; a keyboard press wants an item (SPEC 5.13). */
function FocusOnOpen({ target }: { target: RefObject<HTMLElement | null> | null }) {
	useEffect(() => target?.current?.focus({ preventScroll: true }), [target]);
	return null;
}

/** The share menu with its two dialogs and the page's toasts. Stays mounted once loaded. */
export function ShareMenu({ title, open, focus, onClose, buttonRef }: ShareMenuProps) {
	const [dialog, setDialog] = useState<"qr" | "link" | null>(null);
	const firstRef = useRef<HTMLDivElement>(null);
	const lastRef = useRef<HTMLDivElement>(null);
	const mode = usePageColorMode();
	const canShare = !!navigator.share;
	const closeDialog = () => setDialog(null);
	useBackToClose(dialog !== null, closeDialog);

	const share = async () => {
		const url = pageAddress();
		if (canShare) {
			try {
				await navigator.share({ title, url });
				return;
			} catch (err) {
				// Closed by the visitor: nothing to say.
				if ((err as Error).name === "AbortError") return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			toast.success("Link copied");
		} catch {
			// No clipboard (some browsers inside other apps): show the address instead.
			setDialog("link");
		}
	};

	return (
		<DirectionProvider direction={pageLocale().dir}>
			<Menu.Root
				open={open}
				onOpenChange={(next, details) => {
					if (next) return;
					// A second press on Share: its own click closes the menu.
					if (
						details.reason === "outside-press" &&
						buttonRef.current?.contains(details.event.target as Node)
					) {
						details.cancel();
						return;
					}
					onClose();
				}}
			>
				<Menu.Portal container={pagePortal()}>
					<Menu.Positioner
						anchor={buttonRef}
						side="bottom"
						align="end"
						sideOffset={8}
						className="z-50"
					>
						<Menu.Popup
							lang="en"
							aria-labelledby={buttonRef.current?.id}
							// A dialog that opens from the menu keeps the focus it took.
							finalFocus={dialog ? false : buttonRef}
							className="max-h-(--available-height) max-w-(--available-width) min-w-[min(11rem,var(--available-width))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border p-1 shadow-card focus-ring-inset data-[open]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[open]:fade-in-0 duration-150"
							style={
								{
									...surface,
									"--ld-muted": palette.muted,
									outlineColor: palette.ring,
								} as React.CSSProperties
							}
						>
							<Menu.Item ref={firstRef} className={itemClass} style={itemStyle} onClick={share}>
								{canShare ? <ShareIcon className="h-4 w-4" /> : <LinkIcon className="h-4 w-4" />}
								<span dir="ltr" className="min-w-0">
									{canShare ? "Share…" : "Copy link"}
								</span>
							</Menu.Item>
							<Menu.Item
								ref={lastRef}
								className={itemClass}
								style={itemStyle}
								onClick={() => setDialog("qr")}
							>
								<QrCodeIcon className="h-4 w-4" />
								<span className="min-w-0">QR code</span>
							</Menu.Item>
							<FocusOnOpen
								target={focus === "first" ? firstRef : focus === "last" ? lastRef : null}
							/>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>

			<PageDialog
				open={dialog === "qr"}
				onClose={closeDialog}
				openerRef={buttonRef}
				title="Scan with a phone camera to open this page"
			>
				<QrCode />
			</PageDialog>
			<PageDialog
				open={dialog === "link"}
				onClose={closeDialog}
				openerRef={buttonRef}
				title="Copy this link"
			>
				<input
					readOnly
					dir="ltr"
					aria-label="Link"
					defaultValue={pageAddress()}
					onFocus={(e) => e.currentTarget.select()}
					className="min-h-11 w-full rounded-md border px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
					style={{
						backgroundColor: palette.fieldFill,
						borderColor: palette.fieldEdge,
						color: palette.cardFg,
						outlineColor: palette.fieldFocus,
					}}
				/>
			</PageDialog>

			{/* Outside `.ld-page`, which would place the fixed toasts against itself. */}
			{createPortal(
				<div lang="en">
					<Toaster
						theme={mode}
						// Above the privacy banner while that shows.
						offset={{ bottom: "calc(var(--ld-consent-h, 0px) + 24px)" }}
						mobileOffset={{ bottom: "calc(var(--ld-consent-h, 0px) + 16px)" }}
						toastOptions={{ style: { fontSize: "0.875rem" } }}
						style={
							{
								fontFamily: "inherit",
								"--border-radius": "0.75rem",
								"--normal-bg": palette.card,
								"--normal-text": palette.cardFg,
								"--normal-border": palette.border,
							} as React.CSSProperties
						}
					/>
				</div>,
				pagePortal() ?? document.body,
			)}
		</DirectionProvider>
	);
}

/** A small dialog in the page's colors. Focus starts on its field, or on Close. */
function PageDialog({
	open,
	onClose,
	openerRef,
	title,
	children,
}: {
	open: boolean;
	onClose: () => void;
	openerRef: RefObject<HTMLElement | null>;
	title: string;
	children: ReactNode;
}) {
	return (
		<Dialog open={open} onOpenChange={(next) => !next && onClose()}>
			<DialogContent
				lang="en"
				container={pagePortal()}
				finalFocus={openerRef}
				className="max-w-[min(20rem,calc(100%-32px))] sm:max-w-xs [&_[data-slot=dialog-close]]:outline-current [&_[data-slot=dialog-close]]:hover:text-current [&_[data-slot=dialog-close]]:focus-visible:-outline-offset-2"
				// In px: a corner that grows with the text cuts the ring of Close.
				style={{ ...surface, borderRadius: 28 }}
			>
				<DialogTitle
					className="pe-[max(2.5rem,calc(3.5rem-16px))]"
					style={{ color: palette.cardFg }}
				>
					{title}
				</DialogTitle>
				{children}
			</DialogContent>
		</Dialog>
	);
}

/** The code, made in the browser. The address under it works when the code doesn't. */
function QrCode() {
	const [code, setCode] = useState<{ src: string } | "making" | "failed">("making");
	const address = window.location.origin;
	useEffect(() => {
		let gone = false;
		// The encoder loads on demand: almost no visitor opens the QR code.
		import("qrcode")
			.then((m) => m.toDataURL(address, { margin: 1, width: 240 }))
			.then(
				(src) => !gone && setCode({ src }),
				() => !gone && setCode("failed"),
			);
		return () => {
			gone = true;
		};
	}, [address]);

	return (
		<>
			<div
				className="mx-auto flex aspect-square w-[min(240px,100%,calc(100dvh-32px))] items-center justify-center rounded-lg bg-white p-[8px] text-center text-small text-black"
				role="status"
			>
				{code === "making" ? (
					<span dir="ltr">Making the code…</span>
				) : code === "failed" ? (
					<span dir="ltr">Couldn't make the QR code. Use the address below.</span>
				) : (
					<img
						src={code.src}
						alt="QR code linking to this page"
						width={240}
						height={240}
						className="block aspect-square h-auto w-full"
					/>
				)}
			</div>
			<p
				dir="ltr"
				className="text-center text-small select-all [overflow-wrap:anywhere]"
				style={{ color: palette.mutedFg }}
			>
				{address}
			</p>
		</>
	);
}
