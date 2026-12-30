import { glassStyle } from "./page-colors";
import { GearIcon } from "./page-icons";

/**
 * Cookie-gated editor shortcut. The admin route checks authorization on entry;
 * rendering the profile never probes a session.
 */
export function AdminBadge() {
	return (
		<a
			href="/admin"
			className="inline-flex min-h-11 items-center gap-2 rounded-md px-4 whitespace-nowrap text-micro font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
			style={glassStyle()}
		>
			<GearIcon className="h-4 w-4" />
			Editor
		</a>
	);
}
