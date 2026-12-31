import {
	Component,
	type ComponentType,
	type ReactNode,
	type RefObject,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
} from "react";
import { english } from "./page-direction";

/**
 * The box every menu, dialog, banner and toast of the page opens in. The
 * `--pt-*` colors have a value only inside `.ld-theme`. Never null: Base UI
 * would then wait and draw nothing.
 */
export function pagePortal(): HTMLElement | undefined {
	return typeof document === "undefined"
		? undefined
		: (document.getElementById("ld-portal") ?? undefined);
}

/** The page's `lang` and `dir`, for a part that is drawn only in the browser. */
export function pageLocale(): { lang: string | undefined; dir: "ltr" | "rtl" } {
	const page = pagePortal()?.closest<HTMLElement>("[dir]");
	return { lang: page?.lang || undefined, dir: page?.dir === "rtl" ? "rtl" : "ltr" };
}

interface LazyState<P> {
	Part: ComponentType<P> | null;
	status: "idle" | "loading" | "failed";
	/** Failed loads somebody waited for. */
	failures: number;
	open: boolean;
}

/**
 * A part that downloads when it is needed (SPEC 5.13). `preload` only fetches;
 * `press` also opens it, and moving on before it arrives calls the opening
 * off. A failed load is asked for again on the next press: React.lazy would
 * remember the failure for good. Safari's engine still remembers one case, seen
 * on the static page: a file that arrived while a file it imports did not.
 * Then only a reload of the page helps.
 */
export function useLazyPart<P>(
	load: () => Promise<{ default: ComponentType<P> }>,
	openerRef: RefObject<HTMLElement | null>,
	{
		always = false,
		onArrive,
	}: {
		/** Wanted from the first effect on: a form on the page. */
		always?: boolean;
		/** Runs just before the loaded part is drawn. */
		onArrive?: () => void;
	} = {},
) {
	const [state, setState] = useState<LazyState<P>>({
		Part: null,
		status: always ? "loading" : "idle",
		failures: 0,
		open: false,
	});
	const wanted = useRef(always);
	const inFlight = useRef(false);
	const mounted = useRef(false);
	const arrive = useRef(onArrive);
	useEffect(() => {
		arrive.current = onArrive;
	});

	const fetchPart = () => {
		if (state.Part || inFlight.current) return;
		inFlight.current = true;
		load().then(
			(part) => {
				inFlight.current = false;
				if (!mounted.current) return;
				arrive.current?.();
				setState((s) => ({ ...s, Part: part.default, status: "idle" }));
			},
			() => {
				inFlight.current = false;
				if (!mounted.current) return;
				// A failure nobody waits for stays silent: nothing changes on the page.
				const waited = wanted.current;
				if (!waited) return;
				if (!always) wanted.current = false;
				setState((s) => ({ ...s, status: "failed", open: false, failures: s.failures + 1 }));
			},
		);
	};

	const press = () => {
		if (!always) wanted.current = true;
		setState((s) => ({ ...s, open: true, status: s.Part ? "idle" : "loading" }));
		fetchPart();
	};
	const close = () => {
		if (!always) wanted.current = false;
		setState((s) => ({ ...s, open: false, status: "idle" }));
	};

	const start = useEffectEvent(() => {
		if (always) fetchPart();
	});
	useEffect(() => {
		mounted.current = true;
		start();
		return () => {
			mounted.current = false;
		};
	}, []);

	const waiting = !always && state.open && !state.Part;
	const callOff = useEffectEvent(close);
	useEffect(() => {
		if (!waiting) return;
		const outside = (e: Event) => {
			if (!openerRef.current?.contains(e.target as Node)) callOff();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") callOff();
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("focusin", outside);
		document.addEventListener("click", outside);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("focusin", outside);
			document.removeEventListener("click", outside);
		};
	}, [waiting, openerRef]);

	return { ...state, preload: fetchPart, press, close };
}

/** The one line for a part that didn't load. `what` reads as in "the share menu". */
export function PartFailed({ what, failures }: { what: string; failures: number }) {
	const again = failures > 1;
	// A reload would lose a message somebody started in a form on this page.
	const started = again && document.querySelector("[data-ld-form-ready]");
	return (
		<span {...english}>
			{`Couldn't load ${what}. Check your connection, then ${again ? "reload this page." : "try again."}${started ? " If you've started a message, send or copy it first." : ""}`}
		</span>
	);
}

/** Draws `fallback` when something inside fails to load or draw. */
export class PartBoundary extends Component<
	{ fallback: ReactNode; children: ReactNode },
	{ failed: boolean }
> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}
