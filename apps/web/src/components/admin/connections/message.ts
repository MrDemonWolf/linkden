import { saveFailure } from "@/components/admin/settings/mutation-error";
import type { trpcClient } from "@/utils/trpc";

/** One row of `forms.list`, and the answer of `forms.get`. */
export type InboxMessage = Awaited<ReturnType<typeof trpcClient.forms.list.query>>[number];

/** Characters that turn the order of the text after them around. No name needs one. */
const DIRECTION_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/g;

/** Who wrote it, for a title or a label. */
export const senderName = (message: { name: string }): string =>
	message.name.replace(DIRECTION_CONTROLS, "").trim() || "Anonymous";

/** The same inside one of our sentences: a right-to-left name keeps to its own place. */
export const senderInSentence = (message: { name: string }): string =>
	`\u2068${senderName(message)}\u2069`;

/** What an Inbox action says when it fails. An ended session has its own words. */
export const failureText = (error: unknown, sentence: string): string =>
	saveFailure(error).signIn ? "You're signed out." : sentence;
