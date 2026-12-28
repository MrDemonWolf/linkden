interface OgTemplate {
	id: string;
	name: string;
	description: string;
}

export const OG_TEMPLATES: OgTemplate[] = [
	{
		id: "minimal",
		name: "Minimal",
		description: "Clean light background with centered text",
	},
	{
		id: "gradient",
		name: "Gradient",
		description: "Gradient in your primary color",
	},
	{
		id: "bold",
		name: "Bold",
		description: "Dark background with a bar in your primary color",
	},
	{
		id: "profile",
		name: "Profile",
		description: "White card with your photo or initials",
	},
	{
		id: "doorway",
		name: "Doorway",
		description: "Your photo or initials in an arch, on your primary color",
	},
];
