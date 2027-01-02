import type { Page } from "@playwright/test";

const CODES = {
	UNAUTHORIZED: { code: -32001, httpStatus: 401 },
	NOT_FOUND: { code: -32004, httpStatus: 404 },
	CONFLICT: { code: -32009, httpStatus: 409 },
	INTERNAL_SERVER_ERROR: { code: -32603, httpStatus: 500 },
};

/** Throw it from an answer: the editor gets it as the API's own error. */
export class ApiError extends Error {
	constructor(readonly code: keyof typeof CODES) {
		super(code);
	}
}

/** `real` asks the API, for an answer that changes only a part of it. */
type Answer = (input: unknown, real: () => Promise<unknown>) => unknown;

interface Call {
	procedure: string;
	input: unknown;
}

/**
 * Answers the named API procedures from the test. Every other read goes to the
 * API and every other write is refused, so nothing is saved. Call it after
 * devLogin. The answer is the list of writes the page has sent.
 */
export async function answerApi(page: Page, answers: Record<string, Answer>) {
	const writes: Call[] = [];
	await page.route("**/trpc/**", async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const names = url.pathname.split("/").pop()?.split(",") ?? [];
		const isRead = request.method() === "GET";
		if (isRead && !names.some((name) => answers[name])) return route.fallback();

		const isBatch = url.searchParams.has("batch");
		const sent = isRead
			? JSON.parse(url.searchParams.get("input") ?? "null")
			: request.postDataJSON();
		if (!isRead && names.some((name) => !answers[name])) {
			// Refused, but sent: a test that expects no write must see it.
			names.forEach((procedure, index) => {
				writes.push({ procedure, input: isBatch ? sent?.[index] : sent });
			});
			return route.abort();
		}
		// Asked once and only when somebody needs it: a list on its own answers at once.
		let asked: Promise<unknown[]> | undefined;
		const real = (index: number) => {
			asked ??= route
				.fetch()
				.then((response) => response.json())
				.then((body) => (isBatch ? body : [body]));
			return asked.then((all) => all[index]);
		};
		const results = await Promise.all(
			names.map(async (procedure, index) => {
				const answer = answers[procedure];
				if (!answer) return real(index);
				const input = isBatch ? sent?.[index] : sent;
				if (!isRead) writes.push({ procedure, input });
				try {
					const data = await answer(input, async () => {
						const body = (await real(index)) as { result: { data: unknown } };
						return body.result.data;
					});
					return { result: { data } };
				} catch (error) {
					if (!(error instanceof ApiError)) throw error;
					const { code, httpStatus } = CODES[error.code];
					return {
						error: {
							message: error.message,
							code,
							data: { code: error.code, httpStatus, path: procedure },
						},
					};
				}
			}),
		);
		const failed = results.find(
			(result) => result && typeof result === "object" && "error" in result,
		) as { error: { data: { httpStatus: number } } } | undefined;
		// The page may have gone while the answer was made.
		await route
			.fulfill({
				status: failed?.error.data.httpStatus ?? 200,
				json: isBatch ? results : results[0],
			})
			.catch(() => {});
	});
	return writes;
}

export interface TestBlock {
	id: string;
	type: string;
	title: string | null;
	url: string | null;
	position: number;
	isEnabled: boolean;
	status: string;
	config: string;
	[field: string]: unknown;
}

let made = 0;
export const testBlock = (block: Partial<TestBlock>): TestBlock => ({
	id: `test-${++made}`,
	type: "link",
	title: null,
	url: null,
	icon: null,
	embedType: null,
	embedUrl: null,
	socialIcons: null,
	position: 0,
	isEnabled: true,
	status: "published",
	scheduledStart: null,
	scheduledEnd: null,
	config: "{}",
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
	...block,
});

/** The block procedures over a list in memory, with the API's own answers. */
export function blocksInMemory(start: Partial<TestBlock>[]) {
	let rows = start.map((block, position) => testBlock({ position, ...block }));
	const sort = () => rows.sort((a, b) => a.position - b.position);
	const find = (id: string) => rows.find((row) => row.id === id);
	const answers: Record<string, Answer> = {
		"blocks.list": () => rows,
		"blocks.hasDraft": () => ({ hasDraft: rows.some((row) => row.status === "draft") }),
		"blocks.create": (input) => {
			const sent = input as Partial<TestBlock>;
			const { position } = sent;
			if (position !== undefined)
				for (const row of rows) if (row.position >= position) row.position++;
			const block = testBlock({
				status: "draft",
				position: Math.max(-1, ...rows.map((row) => row.position)) + 1,
				...sent,
			});
			rows.push(block);
			sort();
			return block;
		},
		"blocks.update": (input) => {
			const { id, base: _, ...data } = input as Partial<TestBlock> & { id: string };
			return Object.assign(find(id) as TestBlock, data);
		},
		"blocks.toggleEnabled": (input) => {
			const { id, isEnabled } = input as TestBlock;
			return Object.assign(find(id) as TestBlock, { isEnabled });
		},
		"blocks.reorder": (input) => {
			for (const { id, position } of input as TestBlock[])
				Object.assign(find(id) as TestBlock, { position });
			sort();
			return { success: true };
		},
		"blocks.delete": (input) => {
			const block = find((input as TestBlock).id) ?? null;
			rows = rows.filter((row) => row !== block);
			return { success: true, block };
		},
		"blocks.publishAll": (input) => {
			const ids = (input as { ids?: string[] } | null)?.ids;
			const drafts = rows.filter((row) => row.status === "draft" && (!ids || ids.includes(row.id)));
			for (const row of drafts) row.status = "published";
			return { success: true, published: drafts.length, skipped: 0 };
		},
	};
	return { answers, ids: () => rows.map((row) => row.id), rows: () => rows };
}
