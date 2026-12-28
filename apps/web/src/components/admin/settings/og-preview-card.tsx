"use client";

import { ImageOff } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface OgPreviewCardProps {
	title: string;
	description: string;
	imageUrl: string;
	siteUrl: string;
}

/** The picture on the share card. `key` it by address: another one starts fresh. */
function SharePicture({ src, alt }: { src: string; alt: string }) {
	const frame = useRef<HTMLDivElement>(null);
	const [hasFailed, setHasFailed] = useState(false);
	const tryAgain = () => {
		// The button goes away with the message.
		frame.current?.focus();
		setHasFailed(false);
	};
	return (
		<div
			ref={frame}
			tabIndex={-1}
			className="flex aspect-[1200/630] w-full items-center justify-center border-b border-border bg-surface-2 focus-ring-inset"
		>
			{src !== "" && !hasFailed ? (
				<img
					src={src}
					alt={alt}
					width={1200}
					height={630}
					className="size-full object-cover"
					onError={() => setHasFailed(true)}
				/>
			) : (
				<div className="flex flex-col items-center gap-2 p-4 text-center text-helper text-muted-foreground">
					<ImageOff className="size-5" aria-hidden="true" />
					<p>The share image didn't load.</p>
					{src !== "" && (
						<Button variant="outline" size="sm" onClick={tryAgain}>
							Try again
						</Button>
					)}
				</div>
			)}
		</div>
	);
}

/** How the page looks before people open it: in search results, and as a shared link. */
export function OgPreviewCard({ title, description, imageUrl, siteUrl }: OgPreviewCardProps) {
	const domain = siteUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "");

	return (
		<div className="space-y-6">
			<section className="space-y-2">
				<h3 className="text-ui font-medium">In search results</h3>
				<div className="rounded-lg border border-border bg-card p-4">
					<p className="truncate text-helper text-muted-foreground" dir="ltr">
						{domain}
					</p>
					<p className="mt-1 truncate text-heading font-medium text-accent-foreground" dir="auto">
						{title}
					</p>
					<p
						className="mt-1 line-clamp-2 text-helper wrap-anywhere text-muted-foreground"
						dir="auto"
					>
						{description}
					</p>
				</div>
			</section>

			<section className="space-y-2">
				<h3 className="text-ui font-medium">When shared</h3>
				<div className="overflow-hidden rounded-lg border border-border bg-card">
					<SharePicture key={imageUrl} src={imageUrl} alt={`Share image for ${title}`} />
					<div className="p-4">
						<p className="truncate text-helper text-muted-foreground" dir="ltr">
							{domain}
						</p>
						<p className="mt-1 truncate text-ui font-medium" dir="auto">
							{title}
						</p>
						<p
							className="mt-1 line-clamp-2 text-helper wrap-anywhere text-muted-foreground"
							dir="auto"
						>
							{description}
						</p>
					</div>
				</div>
			</section>
		</div>
	);
}
