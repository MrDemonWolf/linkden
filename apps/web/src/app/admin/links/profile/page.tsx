"use client";

import { useState } from "react";
import { type ProfileLive, ProfileTab } from "@/components/admin/builder/profile-tab";
import { usePreviewSlot } from "@/components/admin/preview-slot";

/** Page → Profile: photo, name and bio, with unsaved edits in the preview. */
export default function LinksProfilePage() {
	const [live, setLive] = useState<ProfileLive | null>(null);
	usePreviewSlot({ overrides: live ? { profile: live } : undefined });
	return <ProfileTab onLiveChange={setLive} />;
}
