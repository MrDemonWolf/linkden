import Link from "next/link";
import type { ReactNode } from "react";

/** Lists on the landing page. The page itself holds the layout and the longer text. */

export const safeguards = [
	["One admin", "The first person to create an account owns the site. Nobody else can sign up."],
	[
		"Two-factor sign-in",
		"Add an authenticator app to your password, and keep the backup codes somewhere safe.",
	],
	[
		"Your own backups",
		"Download your content as a file and restore it later. Images and saved keys aren't in the file. LinkDen also tries to save a private copy of the whole database every night.",
	],
	[
		"Messages expire",
		"Inbox messages are deleted after 365 days. Nightly copies keep them for about 30 more. Emailed copies stay in your mailbox.",
	],
] as const;

export const suits = [
	{
		title: "LinkDen suits you if",
		items: [
			"You want your page in your own account",
			"You're fine running commands in a terminal",
			"You need one page that one person edits",
		],
	},
	{
		title: "Pick a hosted service if",
		items: [
			"You want to sign up and be done in minutes",
			"You need visit or click numbers",
			"Several people edit the page",
		],
	},
] as const;

export const requirements: readonly (readonly [string, ReactNode])[] = [
	[
		"A terminal, Git and OpenSSL",
		"You run a few commands and edit some settings files. A Mac already has OpenSSL. On Windows, use WSL, which gives you a Linux terminal.",
	],
	["Bun and Node.js 24", "Use the Bun version pinned in the repository."],
	[
		"Cloudflare",
		"An account with Workers, D1 and R2. It is the only supported host. Your own domain is optional.",
	],
	[
		"An Alchemy state store",
		<>
			Alchemy is the deploy tool. It keeps its records in{" "}
			<Link href="/docs/self-hosting/cloudflare#alchemy-state">a state store</Link>. A folder on
			your computer is enough.
		</>,
	],
];

interface Step {
	title: string;
	text: ReactNode;
	/** One entry per terminal, so nobody pastes a command that has to wait for another. */
	commands: readonly { label?: string; code: string; copyLabel: string }[];
	/** What to do once the commands run. */
	after?: ReactNode;
}

export const steps: readonly Step[] = [
	{
		title: "Get the code",
		text: "Clone the repository and install what it needs. If you already have a folder called linkden, start in another one.",
		commands: [
			{
				code: "git clone https://github.com/MrDemonWolf/linkden.git &&\n  cd linkden &&\n  bun install --frozen-lockfile",
				copyLabel: "Copy the commands for step 1",
			},
		],
	},
	{
		title: "Try it on your computer",
		text: (
			<>
				You can skip this step. It needs no Cloudflare account. First create the two local settings
				files from the{" "}
				<Link href="/docs/getting-started/installation#standalone-api-and-web">
					installation guide
				</Link>
				. Then run these three from the <code>linkden</code> folder.
			</>
		),
		commands: [
			{
				label: "Prepare the database",
				code: "bun run --cwd apps/server wrangler d1 migrations apply linkden-db --local",
				copyLabel: "Copy the database command",
			},
			{
				label: "Start the API and leave it running",
				code: "bun run dev:server",
				copyLabel: "Copy the API command",
			},
			{
				label: "In a second terminal, start the editor",
				code: "bun run dev:web",
				copyLabel: "Copy the editor command",
			},
		],
		after: (
			<>
				Open <code>http://localhost:3001</code> in your browser. You should see setup. When you're
				done, press Ctrl+C in both terminals.
			</>
		),
	},
	{
		title: "Add your settings",
		text: (
			<>
				Copy the example file. If you already have <code>packages/infra/.env</code>, the command
				leaves it as it is. Then add your Cloudflare token and account ID, your site address and two
				secrets. The <Link href="/docs/self-hosting/environment-variables">settings reference</Link>{" "}
				lists every value. Last,{" "}
				<Link href="/docs/self-hosting/cloudflare#alchemy-state">set up your state store</Link>. It
				can be on this computer or shared by several.
			</>
		),
		commands: [
			{
				code: "cp -n .env.example packages/infra/.env",
				copyLabel: "Copy the command for step 3",
			},
		],
	},
	{
		title: "Deploy, then claim your page",
		text: (
			<>
				<Link href="/docs/self-hosting/deploy#5-deploy">Check your Cloudflare account first</Link>.
				Deploying can take over Workers, a database, storage or a domain that another site already
				uses.
			</>
		),
		commands: [{ code: "bun run deploy", copyLabel: "Copy the command for step 4" }],
		after:
			"Open the site right away and create your account. Until you do, anyone who finds the address can claim it.",
	},
];

export const questions: readonly (readonly [string, ReactNode])[] = [
	[
		"Is it free?",
		"The software is free under the MIT license. Cloudflare, a domain, email delivery and an Apple Developer membership can cost money.",
	],
	[
		"Will the free Cloudflare plan be enough?",
		<>
			Not always. Drawing pages and signing Wallet passes can need more processing time than the
			free plan allows. The{" "}
			<Link href="/docs/self-hosting/cloudflare#workers-free-and-paid">Cloudflare guide</Link> has
			the limits to check.
		</>,
	],
	[
		"Do I need a domain?",
		"No. Without one, your page and editor run on a workers.dev address from Cloudflare.",
	],
	[
		"Can I host it somewhere other than Cloudflare?",
		"No. LinkDen runs on Cloudflare Workers, D1 and R2.",
	],
	[
		"Does it track visitors or count clicks?",
		"No, so there are no visit or click numbers for you either.",
	],
	[
		"Can I move from another service?",
		<>
			You can{" "}
			<Link href="/docs/guide/export-import#migrating-from-linkstack">
				import a LinkStack backup
			</Link>
			. From Linktree, Beacons or Stan Store,{" "}
			<Link href="/docs/guide/export-import#move-from-linktree">
				copy your links and paste them in
			</Link>
			.
		</>,
	],
];
