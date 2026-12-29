import {
	ArrowRight,
	Download,
	ExternalLink,
	Link2,
	MapPin,
	Pause,
	Play,
	QrCode,
	Settings,
	Share2,
} from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AdminBadge } from "../admin-badge";
import { LocationBlock } from "../location-block";
import * as icons from "../page-icons";

const originals = {
	ShareIcon: Share2,
	LinkIcon: Link2,
	QrCodeIcon: QrCode,
	GearIcon: Settings,
	ArrowIcon: ArrowRight,
	PinIcon: MapPin,
	OpenOutsideIcon: ExternalLink,
	DownloadIcon: Download,
	PauseIcon: Pause,
	PlayIcon: Play,
};
const drawing = (Icon: React.ComponentType) =>
	renderToStaticMarkup(<Icon />).replace(/^<svg[^>]*>/, "");

it("an icon beside words is 16px", () => {
	const block = { id: "l", title: "Chicago" };
	const html = renderToStaticMarkup(
		<>
			<LocationBlock block={block} config={{ linkType: "google" }} />
			<AdminBadge />
		</>,
	);
	const drawn = html.match(/<svg[^>]*>/g)!;
	expect(drawn).toHaveLength(3);
	for (const svg of drawn) expect(svg).toMatch(/class="[^"]*\bh-4 w-4\b/);
});

it.each(Object.entries(icons))("%s equals lucide's drawing", (name, Icon) => {
	expect(drawing(Icon)).toBe(drawing(originals[name as keyof typeof originals]));
});
