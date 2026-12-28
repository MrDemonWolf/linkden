"use client";

import { env } from "@linkden/env/web";
import { ArrowUpRight, Copy, Share2 } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useId, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { InputGroup, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/use-media-query";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";

const NAME = "Share your page";

/**
 * The one share control: the page's address with Copy, the page itself, the
 * device's share sheet where there is one, and a QR code. An icon on a phone, the
 * word "Share" from 768px.
 */
export function SharePopover({ className }: { className?: string }) {
	const [open, setOpen] = useState(false);
	/** Undefined while it is drawn, null when that failed. */
	const [qr, setQr] = useState<string | null>();
	const address = useRef<HTMLInputElement>(null);
	const addressId = useId();
	const showsWord = useMediaQuery("(min-width: 768px)");
	const url = env.NEXT_PUBLIC_SITE_URL;
	const onOpenChange = (next: boolean) => {
		// A drawing that failed starts over. One that worked stays while it is drawn again.
		if (next) setQr((image) => image ?? undefined);
		setOpen(next);
	};

	useEffect(() => {
		if (!open) return;
		let isCurrent = true;
		QRCode.toDataURL(url, { margin: 1, width: 200 }).then(
			(image) => isCurrent && setQr(image),
			() => isCurrent && setQr(null),
		);
		return () => {
			isCurrent = false;
		};
	}, [open]);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(url);
			notify.success("Link copied");
		} catch {
			address.current?.select();
			notify.error("Couldn't copy. Select the address and copy it yourself.");
		}
	};

	const share = async () => {
		try {
			await navigator.share({ url });
		} catch (error) {
			// Closing the share sheet is not a failure.
			if ((error as Error).name === "AbortError") return;
			notify.error("Couldn't open sharing. Copy the link instead.");
		}
	};
	const canShare = typeof navigator !== "undefined" && !!navigator.share;

	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<Tooltip disabled={showsWord}>
				<TooltipTrigger
					render={
						<PopoverTrigger
							aria-label={NAME}
							render={
								<Button
									variant="outline"
									size="sm"
									className={cn(
										// Pixels, as the phone header's other buttons.
										"max-md:h-[44px]! max-md:min-h-[44px]! max-md:w-[44px] max-md:min-w-[44px]! max-md:border-transparent max-md:bg-transparent max-md:px-0",
										className,
									)}
								/>
							}
						/>
					}
				>
					<Share2 className="size-[20px] md:size-3.5" aria-hidden="true" />
					<span className="max-md:hidden">Share</span>
				</TooltipTrigger>
				<TooltipContent side="bottom">{NAME}</TooltipContent>
			</Tooltip>
			<PopoverContent align="end" sideOffset={8} className="w-72 gap-3 p-4">
				<PopoverTitle>{NAME}</PopoverTitle>
				<div className="flex flex-col gap-2">
					<label htmlFor={addressId} className="sr-only">
						Page address
					</label>
					<InputGroup>
						<InputGroupInput
							ref={address}
							id={addressId}
							value={url}
							readOnly
							onFocus={(event) => event.currentTarget.select()}
						/>
					</InputGroup>
					<Button onClick={copy}>
						<Copy aria-hidden="true" />
						Copy link
					</Button>
					<a
						href={url}
						target="_blank"
						rel="noopener noreferrer"
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						<ArrowUpRight aria-hidden="true" />
						View page
						<span className="sr-only"> (opens in new tab)</span>
					</a>
					{canShare && (
						<Button variant="outline" onClick={share}>
							<Share2 aria-hidden="true" />
							Share…
						</Button>
					)}
				</div>
				{qr === undefined && <Skeleton className="mx-auto size-50 rounded-lg" />}
				{qr && (
					<>
						<img
							src={qr}
							alt="QR code linking to your page"
							width={200}
							height={200}
							className="mx-auto rounded-lg bg-white p-2"
						/>
						<p className="text-center text-helper text-muted-foreground">
							Scan this code with a phone camera to open your page.
						</p>
					</>
				)}
				{/* Always here, so the words are read out when they arrive. */}
				<p role="status" className="text-center text-helper text-muted-foreground empty:sr-only">
					{qr === null ? "Couldn't make the QR code. Copy the link instead." : ""}
				</p>
			</PopoverContent>
		</Popover>
	);
}
