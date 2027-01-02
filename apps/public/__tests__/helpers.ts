import type { createTestDb } from "../../../packages/db/src/testing";
import { type PublicationDatabase, verifyPublishedSite } from "../publish";

type TestClient = Awaited<ReturnType<typeof createTestDb>>["client"];

/** Real SQLite behind the publication contract. Wrap it to inject faults. */
export function libsqlPublicationDatabase(client: TestClient): PublicationDatabase {
	return {
		async query(statement) {
			const result = await client.execute({ sql: statement.sql, args: statement.params });
			return { rows: result.rows.map((row) => ({ ...row })), changes: result.rowsAffected };
		},
		async batch(statements) {
			const results = await client.batch(
				statements.map((statement) => ({ sql: statement.sql, args: statement.params })),
				"write",
			);
			return results.map((result) => ({
				rows: result.rows.map((row) => ({ ...row })),
				changes: result.rowsAffected,
			}));
		},
	};
}

/** The real verifier, whose deadline passes during the second retry delay instead of after 120 s. */
export const verifyWithShortDeadline: typeof verifyPublishedSite = (snapshot, manifest) => {
	const deadline = new AbortController();
	let waits = 0;
	return verifyPublishedSite(snapshot, manifest, fetch, {
		deadline: deadline.signal,
		wait: async () => {
			if (++waits === 2) deadline.abort();
		},
	});
};
