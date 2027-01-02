"use client";

import { useEffect } from "react";
import { retireLegacyPublicWorker } from "./public/retire-service-worker";

/** The pre-0.6 registration: LinkDen's own /sw.js at scope /admin. Any other worker belongs to another app. */
function isLegacyAdminWorker({ scope, active, waiting, installing }: ServiceWorkerRegistration) {
	const workers = [active, waiting, installing].filter((worker) => worker != null);
	return (
		new URL(scope).pathname === "/admin" &&
		workers.length > 0 &&
		workers.every((worker) => new URL(worker.scriptURL).pathname === "/sw.js")
	);
}

/**
 * Registers the site-wide service worker (public/sw.js) at scope "/".
 * Production only: a dev service worker caches stale HMR chunks.
 */
export function SwRegister() {
	useEffect(() => {
		if (process.env.NODE_ENV !== "production") {
			void retireLegacyPublicWorker();
			return;
		}
		if (!("serviceWorker" in navigator)) return;
		const sw = navigator.serviceWorker;
		// `?v=` (version.json via next.config.ts) is part of the script URL, so
		// every release installs a fresh worker whose cache name carries it —
		// the previous release's static chunks are dropped on activate.
		const version = encodeURIComponent(process.env.NEXT_PUBLIC_APP_VERSION ?? "0");
		const register = () => {
			sw.register(`/sw.js?v=${version}`, { scope: "/" })
				// Drop only the pre-0.6 admin registration, so one root worker controls every page.
				.then(() => sw.getRegistrations())
				.then((all) =>
					Promise.allSettled(all.filter(isLegacyAdminWorker).map((old) => old.unregister())),
				)
				.catch(() => {});
		};
		// Installing fetches the offline page and its files, so it waits its turn.
		if (document.readyState === "complete") {
			register();
			return;
		}
		window.addEventListener("load", register, { once: true });
		return () => window.removeEventListener("load", register);
	}, []);
	return null;
}
