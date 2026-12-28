import type { PublicationConfiguration } from "./publication";

/** Owner-facing reasons, shared with the publication router. */
export const PUBLISHING_NOT_SET_UP =
	"Publishing isn't set up on this server. See the hosting guide.";
export const PUBLISHING_INCOMPLETE =
	"Publishing is on, but some server settings are missing. See the hosting guide.";

const SOURCE_ID = /^[a-f0-9]{40}$/;

export function publicationBindingValue(bindings: object, key: string): string {
	const entry: unknown = Reflect.get(bindings, key);
	return typeof entry === "string" ? entry : "";
}

function publicOrigin(bindings: object): string | null {
	try {
		const url = new URL(publicationBindingValue(bindings, "PUBLIC_SITE_URL"));
		return url.protocol === "https:" &&
			!url.username &&
			!url.password &&
			url.pathname === "/" &&
			!url.search &&
			!url.hash
			? url.origin
			: null;
	} catch {
		return null;
	}
}

/** Opt-in server bindings only; neither a request nor saved settings choose a deployment target. */
export function publicationConfiguration(bindings: object): PublicationConfiguration {
	const enabled = publicationBindingValue(bindings, "PUBLICATION_ENABLED");
	if (enabled !== "true") {
		// Outside split serving the live page renders saved content directly, except draft blocks.
		// Only the documented values count; anything else could be a mistyped split or opt-in.
		const direct =
			["", "legacy"].includes(publicationBindingValue(bindings, "LINKDEN_SERVING_MODE")) &&
			["", "false"].includes(enabled);
		return {
			enabled: false,
			mode: direct ? "direct" : "static",
			unavailableReason: direct
				? "Your page updates as soon as you save. Drafts stay off your page until you add them."
				: PUBLISHING_NOT_SET_UP,
		};
	}
	const targetId = publicationBindingValue(bindings, "PUBLICATION_TARGET");
	const rendererSourceId = publicationBindingValue(bindings, "PUBLICATION_RENDERER_SOURCE_ID");
	const origin = publicOrigin(bindings);
	if (
		!["staging", "production"].includes(targetId) ||
		!SOURCE_ID.test(rendererSourceId) ||
		!origin ||
		!publicationBindingValue(bindings, "PUBLICATION_GITHUB_TOKEN")
	) {
		return {
			enabled: false,
			mode: "static",
			unavailableReason: PUBLISHING_INCOMPLETE,
		};
	}
	return {
		enabled: true,
		targetId,
		publicOrigin: origin,
		rendererSourceId,
		...(publicationBindingValue(bindings, "PUBLICATION_SCHEDULER_ENABLED") === "true"
			? { schedulerEnabled: true }
			: {}),
	};
}
