import { DEFAULT_RETENTION } from "@linkden/validators/retention";
import { EMAIL_SERVICE_IDS, EMAIL_SERVICES } from "@/app/admin/settings/email/email-services";

// Starting points for the owner's own legal texts: the owner's words to visitors,
// not LinkDen's voice. Every square bracket is a note to the owner. A line that
// starts with Check says when to keep it. Facts about the software in here have to
// follow the code: retention, the daily job, cookies, what a message stores.

/** Each service LinkDen can send with, as the owner can leave it in the sentence. */
const SERVICE_CHOICES = EMAIL_SERVICE_IDS.map((id) => {
	const { name, policyFacts, policyUrl } = EMAIL_SERVICES[id];
	return `${name}, ${policyFacts} (${policyUrl})`;
}).join("; or ");

export const PRIVACY_POLICY_TEMPLATE = `Last updated: [Add today's date]

This page is run by [Add your name] in [Add your country]. In this text, "the owner" means that person or organization. To ask about your data, write to [Add a contact address].

Visits
LinkDen, the software behind this page, doesn't record visits or link clicks.
[Check: keep this line only if this site counted visits in the past. Not sure? Keep it] Older versions of the software could record visits and link clicks. Such a record has the time, and can have the country, the page or site people came from, and browser details. Once a record is more than ${DEFAULT_RETENTION.analyticsDays} days old, the next daily cleanup deletes it.
This page runs on Cloudflare. To deliver the page and keep it secure, Cloudflare handles your IP address and the details of each request. See https://www.cloudflare.com/privacypolicy/

If you send a message
If this site has a contact form, it asks for your first name, last name and email address, and you can add a message. Some forms also ask where you met the owner. The owner gets what you send, with the form's name if it has one, and can use it to reply.
LinkDen doesn't save your IP address with your message.
Messages can be kept in this site's inbox, with the time they arrived. Once a message there is more than ${DEFAULT_RETENTION.contactsDays} days old, the next daily cleanup deletes it. The owner can delete it sooner.
[Check: keep this line only if messages are emailed to you] Messages are emailed to the owner, with your name and email address, through [Add the one you use: ${SERVICE_CHOICES}]. If an email can't be sent, the message is kept in the inbox. The owner keeps emailed messages for [Add how long you keep them].
[Check: keep this line only if your form has a spam check] The form uses a spam check from [Add the name of the service]. It loads in your browser, that service sees your IP address, and it may set cookies.

Content from other sites
Pictures, videos, music and other content on this page can come from other sites. So can the small icon in the browser tab and pictures in the page's design. When any of it loads, those sites see your IP address and browser details. Videos and other players may also set cookies.
[Check: keep this line only if the privacy banner is on and your page has an embed, such as a video] Videos, music, embedded maps and other players from other sites wait until you choose to load them. Pictures don't wait for a choice.
Links, including links to maps, contact other sites only when you open them. Those sites have their own privacy policies.

What is saved in your browser
If you switch between light and dark, a cookie remembers your choice for one year.
If you make a choice in the privacy banner, your browser remembers it. You may be asked again after 12 months.
Your browser may keep a copy of this page, which can let it open when you're offline.
LinkDen doesn't use any of these for ads or to follow you.

Signing in
Only the owner can sign in to this site. Signing in sets cookies. The site can store the IP address and browser details of each sign-in. They are deleted when the owner signs out, or by the next daily cleanup after the sign-in expires.

Backups
[Check: keep this line unless Settings, Data says nightly copies are off] LinkDen tries to save a copy of this site's data, including messages, in the owner's Cloudflare account every day. Each copy is deleted about 30 days after it's made. Until then, it can still hold a message that was deleted from the inbox.
[Check: keep this line only if you download backups or copy the database yourself] The owner also makes copies by hand, such as downloaded backups. They can include messages, and are kept for [Add how long you keep them].

Your data
To ask what the owner has saved about you, or to ask for it to be deleted, use the contact address above.
[Add the legal reason you keep messages, if your law asks for one, or delete this line]
[Add the rights people have under your privacy law, or delete this line]

About the software
This page is made with LinkDen, which is free software. The LinkDen project doesn't run this page. Messages sent here go to the owner, not to the project.`;

export const TERMS_TEMPLATE = `Last updated: [Add today's date]

This page is run by [Add your name] in [Add your country]. In this text, "the owner" means that person or organization.

What this page is
This page shows links, contact details and other things the owner chose to share. It can change or go offline at any time.

Links and content from other sites
This page may link to other sites or show content from them. The owner may not run those sites, and they have their own terms.

Sending a message
If this site has a contact form, use it to write to the owner. Don't use it for spam, threats or anything illegal. The owner can delete a message and may not reply.

Words and pictures
[Check: keep this line only if it is true for your page. If not, delete it and its heading] The words and pictures on this page belong to the owner or are used with permission. Ask the owner before you use them.

What the owner promises
[Check: this line is optional. Keep it only if you know it works under your law. Not sure? Delete it and its heading] This page is offered as it is. The owner doesn't promise that it is always correct or available.

Which law applies
The law of [Add the country or state, or delete this line and its heading] applies.

Contact
To ask about these terms, write to [Add a contact address].

About the software
This page is made with LinkDen, which is free software. The LinkDen project doesn't run this page and isn't responsible for what is on it.`;

/**
 * A part still to finish: a bracket that opens with Add or Check, also without its
 * closing one, or a closed one that lost its first bracket. It can run over line
 * breaks, up to the next blank line.
 */
const PART = /\[?\b(?:Add|Check)\b(?:[^[\]\n]|\n(?!\r?\n))*\]|\[(?:Add|Check)\b/g;

export const countBlanks = (text: string): number => text.match(PART)?.length ?? 0;

/** Square brackets beside the parts to finish. They can be a reference, such as [1]. */
export const hasOtherBrackets = (text: string): boolean => /[[\]]/.test(text.replace(PART, ""));

export interface LegalDocument {
	kind: "privacy" | "terms";
	text: string;
}

const NAMES = {
	privacy: { have: "Your privacy policy has", still: "Your privacy policy still has" },
	terms: { have: "Your terms have", still: "Your terms still have" },
};

/** The question before a save that shows brackets to people. `documents` holds only those that do. */
export function unfinishedText(
	documents: readonly LegalDocument[],
	mode: "direct" | "static" | undefined,
): string {
	const sentences = documents.map(({ kind, text }) => {
		const parts = countBlanks(text);
		if (parts === 0) return `${NAMES[kind].still} square brackets.`;
		return `${NAMES[kind].have} ${parts} ${parts === 1 ? "part" : "parts"} left to finish.`;
	});
	let place = "people who open the text see the brackets.";
	if (documents.every(({ kind }) => kind === "terms")) {
		place = "people see the brackets on the sign-in page.";
	} else if (mode === "direct") {
		place = "people see the brackets on your page and on the sign-in page.";
	} else if (mode === "static") {
		place =
			"people see the brackets on the sign-in page at once, and on your page after you publish.";
	}
	return [...sentences, `If you save now, ${place}`].join(" ");
}
