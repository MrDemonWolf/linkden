import { auth, getSessionQuery } from "@linkden/auth";
import type { Context as HonoContext } from "hono";

/** The signing values in effect (saved in the admin, else from the environment). */
export interface WalletSigningMaterial {
	signerCertPem?: string;
	signerKeyPem?: string;
	wwdrCertPem?: string;
	teamIdentifier?: string;
	passTypeIdentifier?: string;
}

/** Why the signer refuses an item. Codes only, never material or text read from it. */
export interface WalletSigningProblems {
	signerCert?: "unreadable" | "expired" | "notYet";
	signerKey?: "unreadable" | "password" | "otherCertificate";
	wwdrCert?: "unreadable" | "expired" | "otherIssuer";
	teamId?: "otherTeam";
	passTypeId?: "otherPassType";
}

/** The API Worker's check: it has the certificate library, this package doesn't. Must not throw. */
export type CheckWalletSigning = (material: WalletSigningMaterial) => WalletSigningProblems;

export type CreateContextOptions = {
	context: HonoContext;
	checkWalletSigning?: CheckWalletSigning;
};

export async function createContext({ context, checkWalletSigning }: CreateContextOptions) {
	const session = await auth.api.getSession({
		headers: context.req.raw.headers,
		// Mutations (POST) skip the cookie cache so a revoked session is
		// rejected immediately; queries (GET) may use it.
		query: getSessionQuery(context.req.method),
	});

	return {
		session,
		headers: context.req.raw.headers,
		checkWalletSigning,
	};
}

/** The signer's check stays optional: only the API Worker passes one. */
export type Context = Omit<Awaited<ReturnType<typeof createContext>>, "checkWalletSigning"> &
	Pick<CreateContextOptions, "checkWalletSigning">;
