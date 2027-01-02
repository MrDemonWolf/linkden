/**
 * Request metadata from headers Cloudflare sets at the edge, which the client
 * can't forge. CAPTCHA uses the IP address. Country, user agent and Referer are
 * not collected.
 */
export function requestMeta(headers: Headers): { ip: string } {
	return { ip: headers.get("cf-connecting-ip") ?? "" };
}
