"use client";

import { useState } from "react";
import { type SocialLive, SocialTab } from "@/components/admin/builder/social-tab";
import { usePreviewSlot } from "@/components/admin/preview-slot";

/** Page → Social links: the icons under the bio, with unsaved edits in the preview. */
export default function LinksSocialPage() {
	const [live, setLive] = useState<SocialLive[] | null>(null);
	usePreviewSlot({ overrides: live ? { socialNetworks: live } : undefined });
	return <SocialTab onLiveChange={setLive} />;
}
