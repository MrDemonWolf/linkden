import path from "node:path";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

// Every file that took over 20 s in CI run 52469845098, in seconds. Only used to
// balance --shard: a stale number makes a shard slower, it cannot drop a test.
const SLOW: Record<string, number> = {
	"apps/web/src/app/admin/links/page.test.tsx": 84,
	"apps/web/src/app/admin/links/page-answers.test.tsx": 83,
	"apps/web/src/components/admin/builder/__tests__/social-tab.test.tsx": 133,
	"apps/public/__tests__/og.test.ts": 132,
	"apps/web/src/app/admin/design/branding/__tests__/page.test.tsx": 95,
	"apps/web/src/app/admin/inbox/__tests__/page.test.tsx": 86,
	"apps/web/src/components/admin/builder/__tests__/block-edit-panel.test.tsx": 92,
	"apps/web/src/app/admin/settings/wallet/__tests__/page.test.tsx": 63,
	"apps/web/src/app/admin/inbox/__tests__/page-actions.test.tsx": 37,
	"apps/web/src/app/admin/settings/__tests__/settings-ui.test.tsx": 34,
	"apps/web/src/components/admin/builder/__tests__/block-edit-sheet.test.tsx": 31,
	"apps/web/src/app/admin/settings/data/__tests__/page.test.tsx": 28,
	"apps/web/src/components/admin/__tests__/admin-shell-session.test.tsx": 21,
};
// The average of all other files: about 1 s of tests and 1 s of loading.
const OTHER = 2;

// Vitest splits by file count, which gives some shards far more work than others.
class WeightedSequencer extends BaseSequencer {
	async shard(files: TestSpecification[]) {
		const { root, shard } = this.ctx.config;
		if (!shard) return files;
		const weighed = files
			.map((spec) => {
				const file = path.relative(root, spec.moduleId);
				return { spec, file, weight: SLOW[file] ?? OTHER };
			})
			// By name too, so that every runner works out the same split.
			.sort((a, b) => b.weight - a.weight || (a.file < b.file ? -1 : 1));
		const shards = Array.from({ length: shard.count }, () => ({
			total: 0,
			specs: [] as TestSpecification[],
		}));
		for (const { spec, weight } of weighed) {
			const lightest = shards.reduce((min, next) => (next.total < min.total ? next : min));
			lightest.total += weight;
			lightest.specs.push(spec);
		}
		return shards[shard.index - 1]!.specs;
	}
}

export default defineConfig({
	plugins: [react()],
	test: {
		environment: "jsdom",
		setupFiles: ["./vitest.setup.ts"],
		// Only with --shard: a custom sequencer would turn off --sequence.shuffle.
		sequence: process.argv.some((arg) => arg.startsWith("--shard"))
			? { sequencer: WeightedSequencer }
			: {},
		include: ["**/__tests__/**/*.test.{ts,tsx}", "**/*.test.{ts,tsx}"],
		// e2e/ is Playwright's — run via `bun run test:e2e`, never by Vitest.
		// .claude/ holds agent worktrees (stale branch copies of the whole repo);
		// without this they would run alongside the real suite against the root
		// aliases and inflate or break the local run.
		// tmp/ likewise contains ignored local artifacts and disposable app copies.
		exclude: [
			...configDefaults.exclude,
			"**/.claude/**",
			"**/.next/**",
			"**/.wrangler/**",
			"**/.alchemy/**",
			"tmp/**",
			"e2e/**",
		],
		coverage: {
			provider: "v8",
			reporter: ["text", "html", "lcov"],
			// Scope coverage to the logic the unit/integration suite owns. Components
			// and pages are left out. The editor's own logic files are in: they hold
			// what the owner has not saved yet.
			// The routers, the tRPC auth middleware (packages/api/src/index.ts), the
			// auth options, the edge proxy and web lib helpers are in scope because
			// that is where the scoped AGENTS.md invariants live.
			include: [
				"packages/api/src/index.ts",
				"packages/api/src/utils/**",
				"packages/api/src/routers/**",
				"packages/api/src/context.ts",
				"packages/auth/src/auth-options.ts",
				"packages/auth/src/dev-login.ts",
				"packages/auth/src/local-url.ts",
				"packages/validators/src/**",
				"packages/db/src/database-dump.ts",
				"packages/db/src/live-links.ts",
				"packages/db/src/retention.ts",
				"packages/db/src/settings-read.ts",
				"packages/db/src/testing.ts",
				"packages/env/src/web.ts",
				"packages/email/src/**",
				"apps/server/src/lib/**",
				// The Worker entry: routes, middleware order and gates
				// (apps/server/src/__tests__/routes.test.ts).
				"apps/server/src/index.ts",
				"apps/web/src/proxy.ts",
				"apps/web/src/lib/**",
				"apps/web/src/hooks/*.ts",
				"apps/web/src/components/admin/builder/*.ts",
				"apps/web/src/app/admin/inbox/*.ts",
				// The publisher and its way back. build.ts, run.ts and the og files need Bun or a child process.
				"apps/public/{cloudflare,media,publication-preflight,publish,recover,runner-config,security,stage}.ts",
				"packages/db/src/publication.ts",
				"packages/infra/split-alias-guard.ts",
				// Pure halves of the ops tooling (the I/O halves need wrangler / Bun).
				"packages/infra/deploy-config.ts",
				"scripts/lib/reset-sql.ts",
			],
			exclude: [
				"**/node_modules/**",
				"**/.claude/**",
				"**/.next/**",
				"**/dist/**",
				"**/.wrangler/**",
				"**/migrations/**",
				"**/*.config.*",
				"**/*.test.{ts,tsx}",
				"**/__tests__/**",
				// Pure re-export barrels only — not every index.ts (the tRPC
				// middleware in packages/api/src/index.ts must stay measured).
				"packages/validators/src/index.ts",
				"packages/email/src/index.ts",
				"packages/api/src/routers/index.ts",
			],
			// A ratchet floor to prevent regressions — raise as coverage grows.
			// The global floor covers everything above; the per-glob floors pin the
			// modules that guard production invariants so one well-tested area
			// cannot hide another sliding to zero.
			thresholds: {
				statements: 85,
				branches: 80,
				functions: 85,
				lines: 85,
				"packages/api/src/utils/**": { statements: 85, branches: 75, functions: 85, lines: 85 },
				"packages/api/src/routers/**": { statements: 80, branches: 70, functions: 80, lines: 80 },
				"packages/validators/src/**": { statements: 85, branches: 80, functions: 85, lines: 85 },
				"apps/server/src/lib/**": { statements: 80, branches: 75, functions: 80, lines: 80 },
				"apps/web/src/lib/**": { statements: 85, branches: 80, functions: 85, lines: 85 },
				"apps/web/src/hooks/*.ts": { statements: 94, branches: 90, functions: 94, lines: 95 },
				"apps/web/src/components/admin/builder/*.ts": {
					statements: 94,
					branches: 90,
					functions: 93,
					lines: 95,
				},
				"apps/web/src/app/admin/inbox/*.ts": {
					statements: 95,
					branches: 91,
					functions: 95,
					lines: 96,
				},
				"apps/server/src/lib/upload-validation.ts": {
					statements: 90,
					branches: 90,
					functions: 90,
					lines: 90,
				},
				"packages/db/src/database-dump.ts": {
					statements: 90,
					branches: 90,
					functions: 90,
					lines: 90,
				},
				"packages/db/src/retention.ts": { statements: 90, branches: 90, functions: 90, lines: 90 },
				"apps/public/publish.ts": { statements: 88, branches: 85, functions: 87, lines: 90 },
				// CI judges the merged report of four shards. Only one shard runs this file, and the
				// merge then reads it lower than one run does (functions 80% against 100%). Set a
				// floor from the merged numbers: `vitest run --coverage --merge-reports=<blobs>`.
				"apps/public/recover.ts": { statements: 84, branches: 84, functions: 75, lines: 84 },
				"apps/public/cloudflare.ts": { statements: 94, branches: 92, functions: 95, lines: 94 },
				"packages/infra/split-alias-guard.ts": {
					statements: 95,
					branches: 95,
					functions: 60,
					lines: 95,
				},
				"packages/infra/deploy-config.ts": {
					statements: 90,
					branches: 90,
					functions: 90,
					lines: 90,
				},
				"scripts/lib/reset-sql.ts": { statements: 90, branches: 90, functions: 90, lines: 90 },
			},
		},
	},
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "apps/web/src"),
			"@linkden/validators": path.resolve(__dirname, "packages/validators/src"),
			"cloudflare:workers": path.resolve(__dirname, "test-stubs/cloudflare-workers.ts"),
		},
	},
});
