import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Options = {
	id?: string | number;
	duration?: number;
	action?: { label: string; onClick: () => void };
	onDismiss?: () => void;
};

// Stands in for Sonner: remembers what is open and calls onDismiss as it does.
const fake = vi.hoisted(() => {
	const open = new Map<string | number, { kind: string; text: string; options: Options }>();
	let next = 0;
	const show = (kind: string) => (text: string, options: Options) => {
		next += 1;
		const id = options.id ?? next;
		open.set(id, { kind, text, options });
		return id;
	};
	const dismiss = (id: string | number) => {
		const toast = open.get(id);
		open.delete(id);
		toast?.options.onDismiss?.();
	};
	return { open, show, dismiss };
});
vi.mock("sonner", () => ({
	toast: {
		success: fake.show("success"),
		info: fake.show("info"),
		error: fake.show("error"),
		dismiss: fake.dismiss,
	},
}));

import { notify, SAVED_TOAST_ID } from "../notify";

const shown = () => [...fake.open.values()].map((toast) => toast.text);
const only = () => {
	const [toast] = [...fake.open.values()];
	if (!toast) throw new Error("no toast is open");
	return toast;
};
const pass = (ms: number) => vi.advanceTimersByTime(ms);

let toaster: HTMLElement;

beforeEach(() => {
	vi.useFakeTimers();
	toaster = document.createElement("ol");
	toaster.setAttribute("data-sonner-toaster", "");
	toaster.innerHTML = "<button>in toast</button>";
	document.body.appendChild(toaster);
});
afterEach(() => {
	for (const id of [...fake.open.keys()]) fake.dismiss(id);
	document.body.replaceChildren();
	vi.useRealTimers();
});

describe("how long a toast stays", () => {
	it("gives a short success or info toast 4 seconds", () => {
		notify.success("Block hidden");
		notify.info("Nothing to do");
		pass(3_500);
		expect(shown()).toEqual(["Block hidden", "Nothing to do"]);
		pass(500);
		expect(shown()).toEqual([]);
	});

	it.each([
		["over 40 characters", () => notify.success("a".repeat(41))],
		["with an action", () => notify.success("Saved", { action: { label: "Go", onClick() {} } })],
	])("gives a toast %s 10 seconds", (_name, open) => {
		open();
		pass(9_500);
		expect(shown()).toHaveLength(1);
		pass(500);
		expect(shown()).toHaveLength(0);
	});

	it("never closes a toast early, wherever the shared clock stands", () => {
		notify.success("First");
		pass(249);
		notify.success("a".repeat(41));
		pass(9_999);
		expect(shown()).toHaveLength(1);
		pass(251);
		expect(shown()).toEqual([]);
	});

	it("keeps an error until it is dismissed", () => {
		const retry = vi.fn();
		notify.error("Couldn't hide this block.", { retry, id: "row" });
		pass(120_000);
		expect(shown()).toHaveLength(1);
		expect(only().options.action?.label).toBe("Try again");
		only().options.action?.onClick();
		expect(retry).toHaveBeenCalledOnce();
		notify.dismiss("row");
		expect(shown()).toEqual([]);
	});

	it("never lets Sonner count by itself", () => {
		notify.success("Saved");
		expect(only().options.duration).toBe(Number.POSITIVE_INFINITY);
	});
});

describe("stopping the countdown", () => {
	it("waits while the toaster has focus, then gives 4 seconds more", () => {
		notify.success("Saved");
		pass(3_000);
		toaster.querySelector("button")?.focus();
		pass(60_000);
		expect(shown()).toEqual(["Saved"]);
		toaster.querySelector("button")?.blur();
		pass(3_500);
		expect(shown()).toEqual(["Saved"]);
		pass(1_000);
		expect(shown()).toEqual([]);
	});

	it("waits for the pointer too, and goes on with what was left when that is more", () => {
		let isHovered = false;
		const query = document.querySelector.bind(document);
		const spy = vi
			.spyOn(document, "querySelector")
			.mockImplementation((selector: string) =>
				selector.includes(":hover") ? (isHovered ? toaster : null) : query(selector),
			);
		notify.success("Saved", { action: { label: "Go", onClick() {} } });
		pass(1_000);
		isHovered = true;
		pass(30_000);
		isHovered = false;
		pass(8_500);
		expect(shown()).toEqual(["Saved"]);
		pass(1_000);
		expect(shown()).toEqual([]);
		spy.mockRestore();
	});

	it("stops without an error when the document is gone, as at the end of a test file", () => {
		notify.success("Saved");
		const page = globalThis.document;
		vi.stubGlobal("document", undefined);
		try {
			expect(() => pass(1_000)).not.toThrow();
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.stubGlobal("document", page);
		}
	});
});

describe("notify.saved", () => {
	it("replaces the last one and asks to publish only when that works", () => {
		notify.saved("Block hidden", { canPublish: false });
		expect(shown()).toEqual(["Block hidden"]);
		notify.saved("Block shown", { canPublish: true });
		expect([...fake.open.keys()]).toEqual([SAVED_TOAST_ID]);
		expect(shown()).toEqual(["Block shown. Publish to update your page."]);
	});

	it("starts a new countdown when it replaces one", () => {
		notify.success("One", { id: SAVED_TOAST_ID });
		pass(3_000);
		notify.success("Two", { id: SAVED_TOAST_ID });
		pass(3_000);
		expect(shown()).toEqual(["Two"]);
		pass(1_000);
		expect(shown()).toEqual([]);
	});
});

describe("notify.undo", () => {
	it("is still there after 60 seconds and runs once on a double press", () => {
		const onUndo = vi.fn();
		notify.undo("Changes discarded", onUndo);
		pass(60_000);
		expect(shown()).toEqual(["Changes discarded"]);
		const { action } = only().options;
		expect(action?.label).toBe("Undo");
		action?.onClick();
		action?.onClick();
		expect(onUndo).toHaveBeenCalledOnce();
	});

	it("goes when the returned function is called, and does nothing after that", () => {
		const onUndo = vi.fn();
		const remove = notify.undo("Changes discarded", onUndo);
		const { action } = only().options;
		remove();
		remove();
		expect(shown()).toEqual([]);
		action?.onClick();
		expect(onUndo).not.toHaveBeenCalled();
	});

	it("tells its caller once when the person dismisses it, and only then", () => {
		const onDismiss = vi.fn();
		const undone = notify.undo("One", vi.fn(), onDismiss);
		only().options.action?.onClick();
		undone();
		only().options.onDismiss?.();
		fake.open.clear();
		notify.undo("Two", vi.fn(), onDismiss)();
		expect(shown()).toEqual([]);
		expect(onDismiss).not.toHaveBeenCalled();

		notify.undo("Three", vi.fn(), onDismiss);
		const { options } = only();
		options.onDismiss?.();
		options.onDismiss?.();
		expect(onDismiss).toHaveBeenCalledOnce();
	});

	it.each(["removed", "dismissed", "undone"])(
		"lets go of what both callbacks held once it is %s, because Sonner keeps every toast",
		async (ending) => {
			setFlagsFromString("--expose-gc");
			const collect = runInNewContext("gc") as () => void;
			const keptBySonner: unknown[] = [];
			// Made in their own functions, so that neither callback can keep the other's object.
			const holder = () => {
				const dropped = { signerKey: "a private key" };
				return { callback: () => void String(dropped.signerKey), held: new WeakRef(dropped) };
			};
			const start = () => {
				const undo = holder();
				const dismiss = holder();
				const remove = notify.undo("Changes discarded", undo.callback, dismiss.callback);
				const { options } = only();
				keptBySonner.push(options);
				if (ending === "removed") remove();
				if (ending === "dismissed") options.onDismiss?.();
				if (ending === "undone") options.action?.onClick();
				fake.open.clear();
				return { undo: undo.held, dismiss: dismiss.held };
			};
			const held = start();
			vi.useRealTimers();
			await new Promise((resolve) => setTimeout(resolve, 20));
			collect();
			expect(keptBySonner).toHaveLength(1);
			expect(held.undo.deref()).toBeUndefined();
			expect(held.dismiss.deref()).toBeUndefined();
		},
	);
});
