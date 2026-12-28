"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@linkden/ui";
import { User } from "lucide-react";
import { useState } from "react";
import { letterInitials } from "@/lib/format";
import { cn } from "@/lib/utils";

interface OwnerAvatarProps {
	/** undefined: not known yet, so no letters. "" or null: no photo. */
	src: string | null | undefined;
	name?: string | null;
	/** Used when `name` holds no letter or number. */
	fallbackName?: string | null;
	size?: "default" | "lg";
	className?: string;
}

/** The signed-in owner's photo, or their initials. Decorative: the name is in the text or button name beside it. */
function OwnerAvatar({ src, name, fallbackName, size = "default", className }: OwnerAvatarProps) {
	const letters = letterInitials(name) || letterInitials(fallbackName);
	const large = size === "lg";
	const [failed, setFailed] = useState<string | null>();
	return (
		<Avatar
			aria-hidden="true"
			className={cn(
				"bg-[image:var(--avatar-fill)] text-avatar-foreground forced-colors:bg-none",
				"after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border after:border-avatar-ring",
				large ? "size-10" : "size-8",
				className,
			)}
		>
			{/* Always rendered: with no src Base UI reports an error, which brings the
			    letters back when a photo is removed. */}
			<AvatarImage
				src={src || undefined}
				alt=""
				className="object-cover"
				onLoadingStatusChange={(status) => status === "error" && setFailed(src)}
			/>
			{src !== undefined && (
				<AvatarFallback
					delay={src && failed !== src ? 400 : 0}
					className={cn(
						"whitespace-nowrap bg-transparent font-display font-bold text-avatar-foreground",
						large ? "text-ui" : "text-caption",
					)}
				>
					{letters || <User className={large ? "size-5!" : "size-4!"} />}
				</AvatarFallback>
			)}
		</Avatar>
	);
}

export type { OwnerAvatarProps };
export { Avatar, AvatarFallback, AvatarImage, OwnerAvatar };
