import {
	hasOneSigningItem,
	isCertificateMaterial,
	isPrivateKeyMaterial,
	normalizeSigningMaterial,
	PEM_MAX_LENGTH,
} from "@linkden/validators/wallet";

export type SigningMaterialKind = "certificate" | "privateKey";

const PEM_BEGIN = "-----BEGIN";

/** Checked before a file is read. PEM text has one byte for each character. */
export const SIGNING_FILE_MAX_BYTES = PEM_MAX_LENGTH;
const TOO_LARGE = "Too large for one certificate or key. Choose another file.";

/** base64 of raw bytes, chunked so a large file can't overflow the argument list. */
function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

/**
 * What the .pkpass signer reads from an uploaded file: PEM text as is
 * (.pem/.key/.crt, or a .cer that is really PEM), base64 of the bytes for a
 * binary DER certificate (.cer). Never base64-wrapped PEM, which the signer
 * cannot parse.
 */
export function signingMaterialFromBytes(bytes: Uint8Array): string {
	const text = new TextDecoder().decode(bytes);
	if (text.includes(PEM_BEGIN)) return text.trim();
	return bytesToBase64(bytes);
}

export type SigningMaterialResult = { ok: true; value: string } | { ok: false; error: string };

/**
 * Normalize uploaded or pasted material and check the signer can load it as
 * `kind`, using the same checks the server applies on save. Rejecting it here
 * gives the admin the reason next to the field instead of a failed save.
 */
export function acceptSigningMaterial(
	raw: string,
	kind: SigningMaterialKind,
): SigningMaterialResult {
	const value = normalizeSigningMaterial(raw);
	if (!value) return { ok: false, error: "That file is empty. Choose another one." };
	if (value.length > PEM_MAX_LENGTH) {
		return { ok: false, error: TOO_LARGE };
	}
	if (!hasOneSigningItem(value)) {
		return {
			ok: false,
			error: `This holds more than one certificate or key. Use a file with only the ${
				kind === "privateKey" ? "key" : "certificate"
			}.`,
		};
	}
	if (kind === "privateKey" && value.includes("Proc-Type:") && !value.includes("\n\n")) {
		return { ok: false, error: "This key lost its line breaks. Choose the file instead." };
	}
	if (kind === "privateKey") {
		return isPrivateKeyMaterial(value)
			? { ok: true, value }
			: {
					ok: false,
					error:
						"This isn't an RSA private key in PEM format. If you have a .p12 file, export the key from it as .pem first.",
				};
	}
	return isCertificateMaterial(value)
		? { ok: true, value }
		: { ok: false, error: "This isn't a certificate. Use a .pem, .cer or .crt file." };
}

/** Reads a chosen file. Never throws: a file that can't be read, such as one that was moved, is no usable file either. */
export async function readSigningFile(
	file: File,
	kind: SigningMaterialKind,
): Promise<SigningMaterialResult> {
	if (file.size > SIGNING_FILE_MAX_BYTES) return { ok: false, error: TOO_LARGE };
	try {
		const bytes = new Uint8Array(await file.arrayBuffer());
		return acceptSigningMaterial(signingMaterialFromBytes(bytes), kind);
	} catch {
		return { ok: false, error: "Couldn't read that file. Choose it again." };
	}
}

/** Whole PEM text. The page keeps it, but never puts it in a field, where it would lose its line breaks. */
export const isWholePem = (value: string, kind: SigningMaterialKind): boolean =>
	value.includes(PEM_BEGIN) && acceptSigningMaterial(value, kind).ok;
