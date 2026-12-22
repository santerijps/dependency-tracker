import { describe, expect, test } from "bun:test";
import {
	endpointView,
	foldableKeys,
	hasFolded,
	specRows,
	type SpecField,
} from "../src/model/apiView";
import { emptyWorkspace } from "../src/model/edit";
import { importSpec, parseSpecText, readSpec } from "../src/model/openapi";
import type { JsonValue } from "../src/model/types";

/** Imports a spec with one operation and reads that node back. */
function view(op: object, schemas: object = {}, path = "/things") {
	const spec = readSpec({
		openapi: "3.1.0",
		info: { title: "T", version: "1" },
		paths: { [path]: { post: op } },
		components: { schemas },
	});
	const { ws, rows } = importSpec(emptyWorkspace("t"), spec);
	return endpointView(ws, ws.nodes[rows[0]!.nodeId]!)!;
}

function body(schema: JsonValue, schemas: object = {}): SpecField {
	const content = { "application/json": { schema } };
	return view({ requestBody: { content } }, schemas).request!;
}

const only = (schema: JsonValue) =>
	body({ type: "object", properties: { x: schema } }).children[0]!;

const text = { type: "string" };
const obj = (properties: { [key: string]: JsonValue }) => ({
	type: "object",
	properties,
});

describe("endpoint view", () => {
	test("Petstore: parameters, body and errors after successes", async () => {
		const spec = readSpec(
			await parseSpecText(
				await Bun.file(
					new URL("./fixtures/petstore.yaml", import.meta.url),
				).text(),
			),
		);
		const { ws, rows, rootId } = importSpec(emptyWorkspace("t"), spec);
		const [list, create] = rows.map((r) =>
			endpointView(ws, ws.nodes[r.nodeId]!)!,
		);
		expect(list).toMatchObject({ method: "GET", path: "/pets" });
		expect(list!.parameters.map((g) => g.title)).toEqual(["Query"]);
		expect(list!.request).toBeUndefined();
		expect(list!.responses[0]!.body).toMatchObject({
			type: "list of objects",
			notes: ["At most 100 items"],
		});
		expect(list!.errors.map((r) => r.status)).toEqual(["default"]);
		expect(
			create!.request!.children.map((f) => [f.name, f.type, f.required]),
		).toEqual([
			["id", "integer, int64", true],
			["name", "string", true],
			["tag", "string", false],
		]);
		// The API node itself has no schemas.
		expect(endpointView(ws, ws.nodes[rootId]!)).toBeUndefined();
	});

	test("parameters are grouped by place, path first", () => {
		const p = (name: string, place: string) => ({
			name,
			in: place,
			schema: text,
		});
		const v = view({
			parameters: [p("h", "header"), p("q", "query"), p("id", "path")],
		});
		expect(
			v.parameters.map((g) => [g.title, g.fields.map((f) => f.name)]),
		).toEqual([
			["Path", ["id"]],
			["Query", ["q"]],
			["Headers", ["h"]],
		]);
	});

	test("successes come first; a lone default is the response", () => {
		const r = { description: "" };
		const v = view({
			responses: { "404": r, "302": r, "201": r, "5XX": r, default: r },
		});
		expect(v.responses.map((x) => x.status)).toEqual(["201", "302"]);
		expect(v.errors.map((x) => x.status)).toEqual([
			"404",
			"5XX",
			"default",
		]);
		const lone = view({ responses: { default: r } });
		expect(lone.responses.map((x) => x.status)).toEqual(["default"]);
		expect(lone.errors).toEqual([]);
	});

	test("types in plain words", () => {
		const cases: [JsonValue, string][] = [
			[{ type: "string", format: "uuid" }, "string, uuid"],
			[{ type: "string", nullable: true }, "string or null"],
			[{ type: ["integer", "null"] }, "integer or null"],
			[{ type: "array", items: text }, "list of strings"],
			[
				{ type: "array", items: { type: "array", items: text } },
				"list of lists of strings",
			],
			[
				{ type: "array", items: { type: "string", format: "uuid" } },
				"list of strings, uuid",
			],
			[
				{ type: "object", additionalProperties: { type: "number" } },
				"map of numbers",
			],
			[{ anyOf: [text, { type: "null" }] }, "string or null"],
			[{ oneOf: [text, { type: "integer" }] }, "string or integer"],
			[{ enum: ["a", "b"] }, "string"],
			[{}, "anything"],
			[true, "anything"],
		];
		for (const [schema, type] of cases)
			expect(only(schema).type).toBe(type);
	});

	test("options, defaults and limits", () => {
		expect(only({ enum: ["a", "b", null] }).options).toEqual(["a", "b"]);
		expect(
			only({ type: "array", items: { enum: ["a", "b"] } }).options,
		).toEqual(["a", "b"]);
		expect(
			only({ type: "integer", minimum: 1, maximum: 100, default: 20 })
				.notes,
		).toEqual(["Default: 20", "From 1 to 100"]);
		expect(
			only({ type: "number", minimum: 0, exclusiveMinimum: true }).notes,
		).toEqual(["More than 0"]);
		expect(only({ type: "number", exclusiveMinimum: 0 }).notes).toEqual([
			"More than 0",
		]);
		expect(only({ type: "string", minLength: 1 }).notes).toEqual([
			"At least 1 character",
		]);
	});

	test("allOf is joined; oneOf objects become options", () => {
		const joined = body({
			allOf: [{ ...obj({ a: text }), required: ["a"] }, obj({ b: text })],
		});
		expect(joined.children.map((f) => [f.name, f.required])).toEqual([
			["a", true],
			["b", false],
		]);
		const either = only({
			oneOf: [
				{ title: "Card", ...obj({ last4: text }) },
				obj({ n: text }),
			],
		});
		expect(either.type).toBe("one of 2 options");
		expect(either.children.map((f) => f.name)).toEqual([
			"Card",
			"Option 2",
		]);
	});

	test("an object that contains itself stops at the repeat", () => {
		const ref = { $ref: "#/components/schemas/Category" };
		const root = body(ref, {
			Category: obj({
				name: text,
				children: { type: "array", items: ref },
			}),
		});
		const repeat = root.children[1]!;
		expect(repeat.type).toBe("list of Category");
		expect(repeat.children).toEqual([]);
		expect(repeat.notes[0]).toStartWith("Same as Category");
	});
});

describe("folding", () => {
	const wide = obj({ a: text, b: text, c: text, d: text });

	test("two levels open; deeper objects fold unless small", () => {
		const { children } = body(
			obj({
				order: obj({ address: wide, price: obj({ amount: text }) }),
			}),
		);
		const rows = specRows(children, new Set());
		expect(rows.map((r) => [r.field.name, r.depth, r.open])).toEqual([
			["order", 0, undefined],
			["address", 1, false],
			["price", 1, undefined],
			["amount", 2, undefined],
		]);
		expect(rows[3]!.inside).toEqual(["order", "price"]);
		expect(foldableKeys(children)).toEqual(["0.0"]);
		expect(specRows(children, new Set(["0.0"]))).toHaveLength(8);
		expect(specRows(children, "all")).toHaveLength(8);
	});

	test("a small object folds when it holds another object", () => {
		const { children } = body(obj({ a: obj({ b: obj({ c: wide }) }) }));
		expect(specRows(children, new Set()).map((r) => r.open)).toEqual([
			undefined,
			false,
		]);
		// Opening it shows the next one, still folded.
		expect(specRows(children, new Set(["0.0"])).map((r) => r.open)).toEqual(
			[undefined, true, false],
		);
	});

	test("nothing to fold in a flat or two-level body", () => {
		expect(hasFolded(body(wide).children)).toBe(false);
		expect(hasFolded(body(obj({ a: wide })).children)).toBe(false);
	});
});
