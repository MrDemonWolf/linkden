"use client";

import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { UserRound } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef } from "react";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import { SectionCard } from "@/components/admin/section-header";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLiveChange } from "@/hooks/use-live-change";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { authClient } from "@/lib/auth-client";

// The limits the server enforces.
const NAME_MAX = SETTING_REGISTRY.profile_name?.maxLength ?? 50;
const BIO_MAX = SETTING_REGISTRY.bio?.maxLength ?? 300;
/** Counts as the server and the counter do, so most emoji are two. Zod's `max` takes them as one. */
const lengthError = (text: string, max: number) =>
	text.length > max ? `Shorten this to ${max} characters or fewer.` : undefined;

export interface ProfileLive {
	name: string;
	bio: string | null;
	image: string | null;
}

interface ProfileForm {
	photo: string;
	name: string;
	bio: string;
}

const parse = (settings: Record<string, string>): ProfileForm => ({
	photo: settings.avatar_url ?? "",
	name: settings.profile_name ?? "",
	bio: settings.bio ?? "",
});

const serialize = ({ photo, name, bio }: ProfileForm) => [
	{ key: "avatar_url" as const, value: photo },
	{ key: "profile_name" as const, value: name },
	{ key: "bio" as const, value: bio },
];

/** Only spaces is empty: a page with a blank name would show no name at all. */
const orEmpty = (text: string) => (text.trim() ? text : "");
const normalize = (form: ProfileForm): ProfileForm => ({
	...form,
	name: orEmpty(form.name),
	bio: orEmpty(form.bio),
});

function validate({ name, bio }: ProfileForm): Record<string, string> {
	const errors: Record<string, string> = {};
	const nameError = lengthError(name, NAME_MAX);
	const bioError = lengthError(bio, BIO_MAX);
	if (nameError) errors.name = nameError;
	if (bioError) errors.bio = bioError;
	return errors;
}

export function ProfileTab({
	onLiveChange,
}: {
	/** What is on screen now, for the live preview (`overrides.profile`). */
	onLiveChange?: (profile: ProfileLive | null) => void;
}) {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm<ProfileForm>({ parse, serialize, normalize, validate, root });
	const accountName = authClient.useSession().data?.user.name ?? "";
	const { state, setState, touch, visibleErrors } = form;

	const live = useMemo(
		() =>
			state && {
				name: orEmpty(state.name) || accountName,
				bio: orEmpty(state.bio) || null,
				image: state.photo || null,
			},
		[state, accountName],
	);
	useLiveChange(live, onLiveChange);

	if (!state) {
		return <DesignLoading name="profile" isError={form.isError} refetch={() => form.refetch()} />;
	}

	const update = (patch: Partial<ProfileForm>) =>
		setState((current) => (current ? { ...current, ...patch } : current));

	return (
		<DesignForm
			root={root}
			bar={{
				isDirty: form.isDirty,
				isSaving: form.isSaving,
				errorCount: form.errorCount,
				saveError: form.saveError,
				changedElsewhere: form.changedElsewhere,
				announce: form.blurError,
				onSave: form.save,
				onDiscard: form.discard,
			}}
		>
			<SectionCard icon={UserRound} title="Your profile">
				<div className="space-y-4">
					<ImageUploadField
						id="profile-photo"
						label="Photo"
						hint="With no photo, your page shows your initials."
						value={state.photo}
						purpose="avatar"
						aspectRatio="square"
						onUploadComplete={(photo) => update({ photo })}
					/>
					{/* The line is about the name, so it stands closer to that field than to Bio. */}
					<div className="space-y-2">
						<FormField
							id="profile-name"
							label="Name"
							hint={`Up to ${NAME_MAX} characters. If you leave this blank, your page shows your account name.`}
							error={visibleErrors.name}
							counter={{ value: state.name, max: NAME_MAX }}
							onBlur={() => touch("name", "Name")}
						>
							{(control) => (
								<Input
									{...control}
									name="name"
									autoComplete="name"
									dir="auto"
									value={state.name}
									onChange={(e) => update({ name: e.target.value })}
								/>
							)}
						</FormField>
						<p className="text-helper text-muted-foreground">
							To show a check mark by your name, go to{" "}
							<Link
								href="/admin/design"
								className="rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75"
							>
								Theme
							</Link>
							.
						</p>
					</div>
					<FormField
						id="profile-bio"
						label="Bio"
						hint={`Up to ${BIO_MAX} characters.`}
						error={visibleErrors.bio}
						counter={{ value: state.bio, max: BIO_MAX }}
						onBlur={() => touch("bio", "Bio")}
					>
						{(control) => (
							<Textarea
								{...control}
								name="bio"
								rows={3}
								dir="auto"
								placeholder="Designer and illustrator in Leeds"
								value={state.bio}
								onChange={(e) => update({ bio: e.target.value })}
							/>
						)}
					</FormField>
				</div>
			</SectionCard>
		</DesignForm>
	);
}
