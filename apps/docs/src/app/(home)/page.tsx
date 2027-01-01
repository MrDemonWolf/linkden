import {
	AlignLeft,
	ArrowDown,
	Code,
	Contact,
	Image as ImageIcon,
	Link as LinkIcon,
	MapPin,
	Minus,
	Type,
	Users,
} from "lucide-react";
import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { captures } from "../../components/home/captures";
import { Command } from "../../components/home/command";
import { questions, requirements, safeguards, steps, suits } from "../../components/home/content";
import { ThemePicker } from "../../components/home/theme-picker";
import { ThemedImage } from "../../components/home/themed-image";
import { SoftwareJsonLd } from "../../components/seo/json-ld";
import { currentRelease } from "../../lib/release";
import { homeCard, shareImage, siteDescription, siteTitle } from "../../lib/site";

export const metadata: Metadata = {
	title: { absolute: siteTitle },
	description: siteDescription,
	alternates: { canonical: "/" },
	openGraph: {
		type: "website",
		locale: "en_US",
		siteName: "LinkDen",
		url: "/",
		title: siteTitle,
		description: siteDescription,
		images: [shareImage],
	},
	twitter: {
		card: "summary_large_image",
		title: siteTitle,
		description: siteDescription,
		images: [shareImage],
	},
};

/** The ground of the home nav: navy in light mode, the page's own in dark. */
export const viewport: Viewport = {
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#0A1633" },
		{ media: "(prefers-color-scheme: dark)", color: "#0D1017" },
	],
};

const blocks = [
	[LinkIcon, "Link", "A button, a thumbnail or a featured image card"],
	[Type, "Heading", "A title for the blocks below it"],
	[Code, "Embed", "YouTube, Spotify, SoundCloud or your own iframe"],
	[Users, "Contact form", "Visitors send you a message"],
	[Contact, "Contact card", "Visitors save your details to their phone"],
	[MapPin, "Location", "An address with a map link"],
	[ImageIcon, "Image", "A picture with a description and a caption"],
	[AlignLeft, "Text", "Up to 2,000 characters"],
	[Minus, "Divider", "A line, dots or some space"],
] as const;

function PrimaryAction() {
	return (
		<Link href="/docs/self-hosting/deploy" className="ld-action ld-action-primary">
			Deploy your page
		</Link>
	);
}

export default function HomePage() {
	const { version, date } = currentRelease();
	return (
		<div id="nd-page" className="ld-home">
			<SoftwareJsonLd />
			<section id="main-content" tabIndex={-1} aria-labelledby="home-title" className="ld-hero">
				<div className="ld-wrap">
					<div className="ld-hero-copy">
						<h1 id="home-title">{homeCard.title}</h1>
						<p className="ld-hero-lead">
							LinkDen is a free, open source page for your links, contact form and contact card. You
							host it in your own Cloudflare account, and it doesn't record visits or clicks.
						</p>
						<div className="ld-actions">
							<PrimaryAction />
							<Link
								href="/docs/getting-started/installation"
								className="ld-action ld-action-secondary"
							>
								Try it on your computer
							</Link>
						</div>
						<p className="ld-hero-needs">
							Both need a terminal. Only deploying needs a Cloudflare account. LinkDen is free;
							Cloudflare may charge for what you use.
						</p>
					</div>
					<div className="ld-door ld-hero-door">
						<div className="ld-door-page">
							<p className="ld-address" aria-hidden="true">
								links.
								<wbr />
								example.com
							</p>
							<div className="ld-hero-page">
								<Image
									src={captures.heroPage}
									loading="eager"
									fetchPriority="high"
									alt="Sample LinkDen page for a designer named Rowan Ellis, with a banner, avatar, short bio, social icons and a featured project."
								/>
							</div>
						</div>
					</div>
					<div className="ld-hero-more">
						<p>
							<Link href="/docs/guide/export-import#move-from-linktree">
								Moving from another service? Bring your links
							</Link>
						</p>
						<p>
							Version {version}
							{date ? `, released ${date}` : ""}. MIT licensed.{" "}
							<a href="https://github.com/MrDemonWolf/linkden">Source on GitHub</a>
						</p>
					</div>
				</div>
			</section>

			<section id="features" aria-labelledby="features-title" className="ld-wrap ld-section">
				<div className="ld-intro">
					<h2 id="features-title">Why host your own</h2>
				</div>
				<div className="ld-reasons">
					<div>
						<h3>Your account</h3>
						<p>
							Your words live in your own database (D1) and your images in your own storage (R2).
						</p>
					</div>
					<div>
						<h3>No visit or click tracking</h3>
						<p>
							Your page doesn't record visits or clicks. By default, videos, maps and other embeds
							wait until the visitor says yes.
						</p>
					</div>
					<div>
						<h3>Yours to change</h3>
						<p>
							The code is MIT licensed. Edit it, use your own domain, and put your own name in the
							footer.
						</p>
					</div>
				</div>
			</section>

			<section aria-labelledby="blocks-title" className="ld-wrap ld-section">
				<div className="ld-intro">
					<h2 id="blocks-title">See it before you save it</h2>
					<p>
						Add blocks and drag them into order. The preview shows your page with your drafts and
						the changes you haven't saved.
					</p>
				</div>
				<div className="ld-build">
					<div className="ld-shot ld-shot-blocks ld-wide-only">
						<ThemedImage
							source={captures.blockEditor}
							alt="A link open in the LinkDen editor, with fields for its title, address, description and card style. The preview beside it shows the page with that link outlined and the changes not saved yet."
						/>
					</div>
					<div className="ld-shot ld-shot-phone ld-narrow-only">
						<ThemedImage
							source={captures.previewSheet}
							alt="The page preview opened over the LinkDen editor on a phone."
						/>
					</div>
					<ul className="ld-blocks">
						{blocks.map(([Icon, name, detail]) => (
							<li key={name}>
								<Icon aria-hidden="true" />
								<div>
									<strong>{name}</strong>
									<span>{detail}</span>
								</div>
							</li>
						))}
					</ul>
				</div>
			</section>

			<section id="themes" aria-labelledby="themes-title" className="ld-wrap ld-section">
				<div className="ld-intro">
					<h2 id="themes-title">Make it yours</h2>
					<p>
						Pick one of 8 themes, or use your own colors. Each theme has light and dark colors, and
						visitors can switch between them. Try them all on this sample page.
					</p>
				</div>
				<ThemePicker />
				<p className="ld-after">
					Then change the colors, add a banner or write your own CSS.{" "}
					<Link href="/docs/guide/appearance">Read the design guide</Link>
				</p>
			</section>

			<section aria-labelledby="people-title" className="ld-wrap ld-section">
				<div className="ld-intro">
					<h2 id="people-title">Let people reach you</h2>
				</div>
				<div className="ld-people">
					<div>
						<div>
							<h3>Messages land in your inbox</h3>
							<p>
								By default, the contact form saves to an inbox in the editor. Spam protection and
								email alerts are optional and use your own keys.{" "}
								<Link href="/docs/guide/contact-form">Set up the contact form</Link>
							</p>
						</div>
						<div className="ld-stage">
							<ThemedImage
								source={captures.inbox}
								alt="A message in the LinkDen inbox, with the sender, where they met the page owner, the message, and buttons to reply or delete."
							/>
						</div>
					</div>
					<div>
						<div>
							<h3>Your details, ready to save</h3>
							<p>
								Visitors can save your contact card. With your own Apple signing keys you can also
								sign a Wallet pass, download it from the editor and share it yourself. It has no
								public link.{" "}
								<Link href="/docs/guide/apple-wallet">See what an Apple Wallet pass needs</Link>
							</p>
						</div>
						<div className="ld-stage ld-stage-pass">
							<Image
								src={captures.walletPass}
								alt="Wallet pass design for a sample studio, with the name Rowan Ellis, a role, a phone number and a QR code."
							/>
						</div>
					</div>
				</div>
			</section>

			<section id="self-hosting" aria-labelledby="hosting-title" className="ld-band">
				<div className="ld-wrap">
					<div className="ld-intro">
						<h2 id="hosting-title">Where everything lives</h2>
						<p>
							There is no LinkDen service in the middle and no LinkDen account to sign up for.
							Cloudflare runs it, under your login. Email, spam protection and embeds use other
							services only if you add them.
						</p>
					</div>
					<div className="ld-hosting">
						<div className="ld-map">
							<p className="ld-map-visitor">A visitor, or you</p>
							<ArrowDown aria-hidden="true" />
							<div className="ld-map-account">
								<p>Your Cloudflare account</p>
								<div>
									<strong>Web Worker</strong>
									<span>Shows your page and the editor</span>
								</div>
								<ArrowDown aria-hidden="true" />
								<div>
									<strong>API Worker</strong>
									<span>Handles sign-in, saving and messages</span>
								</div>
								<ArrowDown aria-hidden="true" />
								<div className="ld-map-stores">
									<div>
										<strong>D1</strong>
										<span>Blocks, settings, messages</span>
									</div>
									<div>
										<strong>R2</strong>
										<span>Uploaded images, nightly copies</span>
									</div>
								</div>
							</div>
						</div>
						<dl className="ld-safeguards">
							{safeguards.map(([term, detail]) => (
								<div key={term}>
									<dt>{term}</dt>
									<dd>{detail}</dd>
								</div>
							))}
						</dl>
					</div>
				</div>
			</section>

			<section aria-labelledby="suits-title" className="ld-wrap ld-section">
				<div className="ld-intro">
					<h2 id="suits-title">Is it right for you?</h2>
				</div>
				<div className="ld-suits">
					{suits.map(({ title, items }) => (
						<div key={title}>
							<h3>{title}</h3>
							<ul>
								{items.map((item) => (
									<li key={item}>{item}</li>
								))}
							</ul>
						</div>
					))}
				</div>
			</section>

			<section id="deploy" aria-labelledby="deploy-title" className="ld-wrap ld-section">
				<div className="ld-intro">
					<h2 id="deploy-title">Set it up</h2>
					<p>
						The first time takes some work. You need these four things to deploy, and only the first
						two to try it on your computer.
					</p>
				</div>
				<dl className="ld-needs">
					{requirements.map(([term, detail]) => (
						<div key={term}>
							<dt>{term}</dt>
							<dd>{detail}</dd>
						</div>
					))}
				</dl>
				<ol className="ld-steps">
					{steps.map((step) => (
						<li key={step.title}>
							<div>
								<h3>{step.title}</h3>
								<p>{step.text}</p>
							</div>
							<div className="ld-commands">
								{step.commands.map((command) => (
									<Command key={command.code} {...command} />
								))}
								{step.after ? <p>{step.after}</p> : null}
							</div>
						</li>
					))}
				</ol>
				<p className="ld-after">
					The <Link href="/docs/self-hosting/deploy">deploy guide</Link> explains each value. The{" "}
					<Link href="/docs/self-hosting/cloudflare">Cloudflare guide</Link> covers upgrades and
					going back to an older version.
				</p>
			</section>

			<section id="faq" aria-labelledby="faq-title" className="ld-wrap ld-section ld-faq">
				<div className="ld-intro">
					<h2 id="faq-title">Common questions</h2>
					<p>
						More answers are in the <Link href="/docs/reference/faq">full FAQ</Link>.
					</p>
				</div>
				<div>
					{questions.map(([question, answer]) => (
						<details key={question}>
							<summary>{question}</summary>
							<p>{answer}</p>
						</details>
					))}
				</div>
			</section>

			<section aria-labelledby="start-title" className="ld-closing">
				<div className="ld-wrap">
					<div>
						<h2 id="start-title">Ready to move in?</h2>
						<p>The guide takes you from the code to your page.</p>
						<PrimaryAction />
					</div>
					<div className="ld-door ld-closing-door" aria-hidden="true" />
				</div>
			</section>
		</div>
	);
}
