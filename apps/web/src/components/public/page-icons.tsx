interface IconProps {
	className?: string;
	style?: React.CSSProperties;
}

/**
 * The page's own icons, copied from lucide's drawings: every lucide icon is a
 * client component, and the page is drawn without one. page-icons.test.ts
 * compares each with lucide's.
 */
function Icon({ className, style, children }: IconProps & { children: React.ReactNode }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			style={style}
			aria-hidden="true"
		>
			{children}
		</svg>
	);
}

export const ShareIcon = (props: IconProps) => (
	<Icon {...props}>
		<circle cx="18" cy="5" r="3" />
		<circle cx="6" cy="12" r="3" />
		<circle cx="18" cy="19" r="3" />
		<line x1="8.59" x2="15.42" y1="13.51" y2="17.49" />
		<line x1="15.41" x2="8.59" y1="6.51" y2="10.49" />
	</Icon>
);

export const LinkIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M9 17H7A5 5 0 0 1 7 7h2" />
		<path d="M15 7h2a5 5 0 1 1 0 10h-2" />
		<line x1="8" x2="16" y1="12" y2="12" />
	</Icon>
);

export const QrCodeIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect width="5" height="5" x="3" y="3" rx="1" />
		<rect width="5" height="5" x="16" y="3" rx="1" />
		<rect width="5" height="5" x="3" y="16" rx="1" />
		<path d="M21 16h-3a2 2 0 0 0-2 2v3" />
		<path d="M21 21v.01" />
		<path d="M12 7v3a2 2 0 0 1-2 2H7" />
		<path d="M3 12h.01" />
		<path d="M12 3h.01" />
		<path d="M12 16v.01" />
		<path d="M16 12h1" />
		<path d="M21 12v.01" />
		<path d="M12 21v-1" />
	</Icon>
);

export const GearIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
		<circle cx="12" cy="12" r="3" />
	</Icon>
);

export const ArrowIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M5 12h14" />
		<path d="m12 5 7 7-7 7" />
	</Icon>
);

export const PinIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
		<circle cx="12" cy="10" r="3" />
	</Icon>
);

export const OpenOutsideIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M15 3h6v6" />
		<path d="M10 14 21 3" />
		<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
	</Icon>
);

export const DownloadIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M12 15V3" />
		<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
		<path d="m7 10 5 5 5-5" />
	</Icon>
);

export const PauseIcon = (props: IconProps) => (
	<Icon {...props}>
		<rect x="14" y="3" width="5" height="18" rx="1" />
		<rect x="5" y="3" width="5" height="18" rx="1" />
	</Icon>
);

export const PlayIcon = (props: IconProps) => (
	<Icon {...props}>
		<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />
	</Icon>
);
