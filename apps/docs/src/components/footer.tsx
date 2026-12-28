import Link from "next/link";

const repository = "https://github.com/MrDemonWolf/linkden";

const columns = [
	[
		"Product",
		[
			["Why LinkDen", "/#features"],
			["Themes", "/#themes"],
			["Changelog", "/docs/changelog"],
		],
	],
	[
		"Docs",
		[
			["Deploy your page", "/docs/self-hosting/deploy"],
			["Add blocks", "/docs/guide/blocks"],
			["Troubleshooting", "/docs/self-hosting/troubleshooting"],
			["API reference", "/docs/reference/api"],
		],
	],
	[
		"Project",
		[
			["Source on GitHub", repository],
			["Report a problem", `${repository}/issues`],
			["Design system", "/docs/design-system"],
			["License", `${repository}/blob/main/LICENSE`],
		],
	],
] as const;

export function Footer() {
	return (
		<footer className="ld-footer">
			<div className="ld-wrap">
				<nav aria-label="Footer">
					{columns.map(([title, links]) => (
						<div key={title}>
							<h2 id={`footer-${title}`}>{title}</h2>
							<ul aria-labelledby={`footer-${title}`}>
								{links.map(([text, href]) => (
									<li key={href}>
										<Link href={href}>{text}</Link>
									</li>
								))}
							</ul>
						</div>
					))}
				</nav>
				<div className="ld-footer-legal">
					<p>
						&copy; {new Date().getFullYear()}{" "}
						<a href="https://www.mrdemonwolf.com">MrDemonWolf, Inc.</a>
					</p>
					<Link href="/docs/privacy-policy">Privacy policy</Link>
					<Link href="/docs/terms-of-service">Terms of service</Link>
				</div>
			</div>
		</footer>
	);
}
