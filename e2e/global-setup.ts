import { type FullConfig, request } from "@playwright/test";

/**
 * With PW_SEED_ADMIN=1, makes the admin the signed-in specs need on an empty
 * local stack (DEV_LOGIN=true). Once, before any worker starts, so they don't
 * race for it. Never by default: it would claim the admin of a developer's own
 * database.
 */
export default async function globalSetup(config: FullConfig) {
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	if (process.env.PW_SEED_ADMIN !== "1") return;
	const { origin, hostname } = new URL(config.projects[0]?.use.baseURL as string);
	if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname))
		throw new Error(`PW_SEED_ADMIN=1 only works on this machine, not on ${origin}`);
	const api = await request.newContext({ baseURL: origin });
	const answer = await api.post("/api/auth/dev-login", { headers: { origin }, data: {} });
	if (answer.status() !== 200)
		throw new Error(`Dev login answered ${answer.status()}. Is DEV_LOGIN=true set?`);
	await api.dispose();
}
