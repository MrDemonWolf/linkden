import { afterEach, describe, expect, it, vi } from "vitest";
import {
	normalizeWallet,
	parseStoredFields,
	parseWallet,
	readRows,
	templateFields,
	type WalletForm,
	walletChanges,
	writeRows,
	writeTemplate,
} from "../wallet-form";
import {
	PASS_FIELD_LABEL_MAX,
	PASS_FIELD_VALUE_MAX,
	placeErrors,
	tabOf,
	walletErrors,
} from "../wallet-validation";

const field = (key: string, label = key, value = "") => ({ key, label, value });
const formWith = (config: Record<string, string>): WalletForm => parseWallet(config);
const places = (latitude: string, longitude: string) => ({
	...formWith({}),
	places: [{ latitude, longitude, relevantText: "" }],
});

describe("parseStoredFields", () => {
	it("returns [] for stored JSON that isn't an array (corrupt backup)", () => {
		for (const raw of ["{}", "null", '"text"', "42", "not json", undefined]) {
			expect(parseStoredFields(raw, 20, "back")).toEqual([]);
		}
	});

	it("drops malformed rows, caps the count and fills a blank key", () => {
		const raw = JSON.stringify([
			{ key: "", label: "About", value: "Hi" },
			{ label: "no key" },
			{ key: "b", label: "B", value: "x" },
			{ key: "c", label: "C", value: "y" },
		]);
		expect(parseStoredFields(raw, 2, "back")).toEqual([
			{ key: "back1", label: "About", value: "Hi" },
			{ key: "b", label: "B", value: "x" },
		]);
	});
});

describe("walletErrors", () => {
	it("is empty for a valid design", () => {
		const form = {
			...formWith({
				wallet_back_fields: JSON.stringify([field("a", "A", "x".repeat(PASS_FIELD_VALUE_MAX))]),
				wallet_background_color: "#abc",
			}),
			places: [{ latitude: "37.7", longitude: "-122.4", relevantText: "" }],
		};
		expect(walletErrors(form)).toEqual({});
	});

	it("names the field of an over-long label or text", () => {
		const base = formWith({ wallet_back_fields: JSON.stringify([field("a"), field("b")]) });
		const [first, second] = readRows(base, "back");
		if (!first || !second) throw new Error("two rows expected");
		const form = {
			...base,
			...writeRows(base, "back", [
				{ ...first, label: "L".repeat(PASS_FIELD_LABEL_MAX + 1) },
				{ ...second, value: "x".repeat(PASS_FIELD_VALUE_MAX + 1) },
			]),
		} as WalletForm;
		expect(Object.keys(walletErrors(form))).toEqual(["row.back.label.0:a", "row.back.value.0:b"]);
	});

	it("reports a wrong color and a group with too many fields", () => {
		const base = formWith({});
		const rows = ["a", "b"].map((key) => ({ ...field(key), id: `0:${key}` }));
		const form = {
			...base,
			...writeRows(base, "primary", rows),
			labelColor: "teal",
		} as WalletForm;
		expect(walletErrors(form)).toEqual({
			"order.primary": "Only 1 field fits here. Delete 1.",
			labelColor: "Enter a color code, like #0FACED, or pick a color with the square.",
		});
	});

	it("names a blank coordinate, and gives the range for a wrong one", () => {
		expect(walletErrors(places("10", "200"))).toEqual({
			"places.0.longitude": "Enter a longitude from -180 to 180.",
		});
		expect(walletErrors(places(" ", ""))).toEqual({
			"places.0.latitude": "Enter a latitude.",
			"places.0.longitude": "Enter a longitude.",
		});
	});

	describe("the date", () => {
		afterEach(() => vi.unstubAllEnvs());
		it("must exist where the person is: clocks that go forward skip an hour", () => {
			vi.stubEnv("TZ", "America/Los_Angeles");
			const errorsOf = (relevantDate: string) => walletErrors({ ...formWith({}), relevantDate });
			expect(errorsOf("2027-03-14T02:30")).toEqual({
				relevantDate: "The clocks skip this time that day. Choose another time.",
			});
			for (const date of ["nonsense", "0202-03-14T03:30", "12027-03-14T03:30"]) {
				expect(errorsOf(date)).toEqual({ relevantDate: "Enter a year with four digits." });
			}
			expect(errorsOf("2027-03-14T03:30")).toEqual({});
			expect(errorsOf("")).toEqual({});
			expect(tabOf("relevantDate")).toBe("when");
		});
	});

	it("shows the first template tile for a stored one it doesn't know", () => {
		expect(formWith({ wallet_template_preset: "gone" }).templatePreset).toBe("contact-card");
	});

	it("flags each bad coordinate separately", () => {
		expect(placeErrors({ latitude: "91", longitude: "-181", relevantText: "" })).toEqual({
			latitude: "Enter a latitude from -90 to 90.",
			longitude: "Enter a longitude from -180 to 180.",
		});
		expect(placeErrors({ latitude: "0", longitude: "0", relevantText: "" })).toEqual({});
	});

	it("knows the tab of every field", () => {
		const tabs = Object.fromEntries(
			["organizationName", "row.back.label.0:iconUrl", "logoUrl", "places.0.latitude"].map(
				(name) => [name, tabOf(name)],
			),
		);
		expect(tabs).toMatchObject({
			organizationName: "details",
			logoUrl: "images",
			"places.0.latitude": "when",
		});
		expect(tabOf("labelColor")).toBe("colors");
		expect(tabOf("backgroundColor")).toBe("background");
	});
});

describe("the request", () => {
	const saved = formWith({
		wallet_organization_name: "Studio",
		wallet_back_fields: JSON.stringify([field("a", "A", "1"), field("a", "A", "2")]),
	});

	it("is nothing when nothing changed, and keeps fields that repeat a key", () => {
		expect(walletChanges(saved, saved)).toBeNull();
		expect(readRows(saved, "back").map((row) => row.id)).toEqual(["0:a", "1:a"]);
	});

	it("sends only what changed, with short colors and spaces tidied", () => {
		const form = normalizeWallet({ ...saved, labelColor: " abc " });
		expect(walletChanges(form, saved)).toEqual({ labelColor: "#AABBCC" });
	});

	it("empties an organization or description that is only spaces", () => {
		const form = normalizeWallet({ ...saved, organizationName: "  ", passDescription: "  " });
		expect(form).toMatchObject({ organizationName: "", passDescription: "" });
	});

	it("replaces only the fields when a template is chosen", () => {
		const form = {
			...saved,
			...writeTemplate(saved, templateFields("access-pass")),
		} as WalletForm;
		const changes = walletChanges(form, saved);
		expect(Object.keys(changes ?? {}).sort()).toEqual([
			"auxiliaryFields",
			"backFields",
			"headerFields",
			"primaryFields",
			"secondaryFields",
			"templatePreset",
		]);
		expect(changes?.backFields).toEqual([
			{ key: "rules", label: "Rules", value: "Pass must be presented on entry." },
		]);
	});
});
