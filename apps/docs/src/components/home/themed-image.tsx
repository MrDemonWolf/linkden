import Image from "next/image";
import type { ThemedSource } from "./captures";

/**
 * One capture per docs color scheme. Both stay lazy so the browser skips
 * whichever one is `display: none`.
 */
export function ThemedImage({ source, alt }: { source: ThemedSource; alt: string }) {
	return (
		<>
			<Image src={source.light} alt={alt} className="dark:hidden" />
			<Image src={source.dark} alt={alt} className="hidden dark:block" />
		</>
	);
}
