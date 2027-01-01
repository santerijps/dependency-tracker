import { describe, expect, test } from "bun:test";
import { emptyWorkspace } from "../src/model/edit";
import { homesOf, indexGraph } from "../src/model/graph";
import {
	SpecError,
	importSpec,
	mergeCandidates,
	parseSpecText,
	readSpec,
	type ApiSpec,
} from "../src/model/openapi";
import { sampleWorkspace } from "../src/model/sample";
import type { Workspace } from "../src/model/types";

const petstoreText = await Bun.file(
	new URL("./fixtures/petstore.yaml", import.meta.url),
).text();

async function petstore(): Promise<ApiSpec> {
	return readSpec(await parseSpecText(petstoreText));
}

function propId(ws: Workspace, typeName: string, prop: string): string {
	const type = Object.values(ws.types).find((t) => t.name === typeName)!;
	return type.properties.find((p) => p.name === prop)!.id;
}

describe("reading OpenAPI", () => {
	test("Petstore: three operations with resolved schemas", async () => {
		const spec = await petstore();
		expect(spec.title).toBe("Swagger Petstore");
		expect(spec.version).toBe("1.0.0");
		expect(spec.baseUrl).toBe("http://petstore.swagger.io/v1");
		expect(spec.operations.map((o) => `${o.method} ${o.path}`)).toEqual([
			"GET /pets",
			"POST /pets",
			"GET /pets/{petId}",
		]);
		const create = spec.operations[1]!;
		expect(create.summary).toBe("Create a pet");
		// $ref to Pet is inlined.
		expect(create.request).toMatchObject({
			type: "object",
			required: ["id", "name"],
		});
		const list = spec.operations[0]!;
		expect(list.parameters).toMatchObject({
			properties: { limit: { type: "integer", "x-in": "query" } },
		});
		expect(list.responses?.["200"]).toMatchObject({
			description: "A paged array of pets",
			schema: {
				type: "array",
				items: { properties: { name: { type: "string" } } },
			},
		});
		expect(spec.warnings).toEqual([]);
	});

	test("JSON works, and so do cycles and path-level parameters", async () => {
		const doc = {
			openapi: "3.1.0",
			info: { title: "Tree", version: "2" },
			paths: {
				"/nodes/{id}": {
					parameters: [
						{
							name: "id",
							in: "path",
							required: true,
							schema: { type: "string" },
						},
					],
					get: {
						responses: {
							"200": {
								description: "ok",
								content: {
									"application/json": {
										schema: {
											$ref: "#/components/schemas/Node",
										},
									},
								},
							},
						},
					},
				},
			},
			components: {
				schemas: {
					Node: {
						type: "object",
						properties: {
							children: {
								type: "array",
								items: { $ref: "#/components/schemas/Node" },
							},
						},
					},
				},
			},
		};
		const spec = readSpec(await parseSpecText(JSON.stringify(doc)));
		const op = spec.operations[0]!;
		expect(op.parameters).toMatchObject({ required: ["id"] });
		expect(op.responses?.["200"]).toMatchObject({
			schema: {
				properties: {
					children: { items: { $ref: "#/components/schemas/Node" } },
				},
			},
		});
		expect(spec.warnings).toEqual([
			"Recursive schemas are kept as $ref where they repeat.",
		]);
	});

	test("errors say what is wrong and where", async () => {
		const bad =
			"openapi: 3.0.0\npaths:\n  /a:\n    get:\n   responses: {}\n  : x";
		const err = await parseSpecText(bad).catch((e) => e);
		expect(err).toBeInstanceOf(SpecError);
		expect((err as SpecError).line).toBeGreaterThan(0);
		expect((err as SpecError).excerpt?.some((l) => l.bad)).toBe(true);
		expect(() => readSpec({ swagger: "2.0" })).toThrow(/Swagger 2.0/);
		expect(() => readSpec({ openapi: "2.5" })).toThrow(/Only OpenAPI 3.x/);
		expect(() => readSpec({ openapi: "3.0.0", paths: {} })).toThrow(
			/no operations/,
		);
		await expect(parseSpecText("  ")).rejects.toThrow(/empty/);
	});
});

describe("importing", () => {
	test("a new API node with one child per operation", async () => {
		const { ws, rootId, rows } = importSpec(
			emptyWorkspace("W"),
			await petstore(),
		);
		expect(ws.nodes[rootId]?.name).toBe("Swagger Petstore");
		const kids = Object.values(ws.nodes).filter(
			(n) => homesOf(indexGraph(ws), n.id)[0] === rootId,
		);
		expect(kids.map((k) => k.name).sort()).toEqual([
			"GET /pets",
			"GET /pets/{petId}",
			"POST /pets",
		]);
		expect(rows.every((r) => r.status === "new")).toBe(true);
		const req = propId(ws, "Endpoint", "Request schema");
		const post = kids.find((k) => k.name === "POST /pets")!;
		expect(post.values[req]).toMatchObject({ type: "object" });
		expect(post.description).toBe("Create a pet");
	});

	test("re-importing merges by method and path and keeps user edits", async () => {
		const spec = await petstore();
		const first = importSpec(emptyWorkspace("W"), spec);
		const post = Object.values(first.ws.nodes).find(
			(n) => n.name === "POST /pets",
		)!;
		const renamed = {
			...first.ws,
			nodes: {
				...first.ws.nodes,
				[post.id]: { ...post, name: "Create pet" },
			},
		};
		const changed: ApiSpec = {
			...spec,
			operations: [
				...spec.operations.slice(0, 2),
				{
					...spec.operations[2]!,
					responses: { "200": { description: "changed" } },
				},
				{ method: "DELETE", path: "/pets/{petId}", summary: "Delete" },
			],
		};
		const again = importSpec(renamed, changed, first.rootId);
		expect(again.rows.map((r) => r.status)).toEqual([
			"unchanged",
			"unchanged",
			"changed",
			"new",
		]);
		expect(again.rows[2]?.changes).toEqual(["responses"]);
		expect(again.ws.nodes[post.id]?.name).toBe("Create pet");
		expect(
			Object.values(again.ws.nodes).filter(
				(n) => homesOf(indexGraph(again.ws), n.id)[0] === first.rootId,
			),
		).toHaveLength(4);
		// Types are reused, not duplicated.
		expect(
			Object.values(again.ws.types).filter((t) => t.name === "Endpoint"),
		).toHaveLength(1);
	});

	test("merges into the sample's Payments API and its Endpoint type", () => {
		const ws = sampleWorkspace();
		const spec: ApiSpec = {
			openapi: "3.0.3",
			title: "Payments API",
			version: "3.3",
			description: "",
			warnings: [],
			operations: [
				{
					method: "POST",
					path: "/payments",
					summary: "Create a payment",
				},
				{
					method: "POST",
					path: "/payments/{id}/capture",
					summary: "Capture",
				},
			],
		};
		expect(mergeCandidates(ws, spec)[0]).toBe("payments");
		const { ws: next, rows, missing } = importSpec(ws, spec, "payments");
		expect(rows.map((r) => r.status)).toEqual(["unchanged", "new"]);
		expect(next.nodes["pay-create"]?.name).toBe("Create payment");
		expect(missing.sort()).toEqual(["pay-get", "pay-refund"]);
		expect(next.types.endpoint?.properties.map((p) => p.name)).toContain(
			"Responses",
		);
	});
});
