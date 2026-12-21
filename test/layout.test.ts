import { describe, expect, test } from "bun:test";
import type { ElkNode } from "elkjs/lib/elk-api.js";
import { addLevelEdges, type LayoutInput } from "../src/layout/layout";
import type { VisibleEdge } from "../src/model/graph";

// root
// ├─ a (group): a1, a2
// ├─ b (group): b1 (group): b11
// └─ c
const parents: Record<string, string | undefined> = {
	a: undefined,
	a1: "a",
	a2: "a",
	b: undefined,
	b1: "b",
	b11: "b1",
	c: undefined,
};

function run(pairs: [string, string][]) {
	const root: ElkNode = { id: "root", children: [] };
	const elkNodes = new Map<string, ElkNode>(
		Object.keys(parents).map((id) => [id, { id }]),
	);
	const edges: VisibleEdge[] = pairs.map(([from, to]) => ({
		id: `${from}->${to}`,
		from,
		to,
		linkIds: [],
		rolledUp: false,
	}));
	const input: LayoutInput = {
		nodes: Object.keys(parents),
		parentOf: (id) => parents[id],
		expanded: new Set(["a", "b", "b1"]),
		cardSize: () => ({ width: 1, height: 1 }),
		edges,
	};
	addLevelEdges(input, root, elkNodes);
	const at = (id: string) =>
		(id === "root" ? root : elkNodes.get(id)!).edges?.map(
			(e) => `${e.sources[0]}->${e.targets[0]}`,
		) ?? [];
	return at;
}

describe("addLevelEdges", () => {
	test("keeps an edge between siblings in their group", () => {
		const at = run([["a1", "a2"]]);
		expect(at("a")).toEqual(["a1->a2"]);
		expect(at("root")).toEqual([]);
	});

	test("rolls an edge across groups up to the level that holds both", () => {
		const at = run([
			["a1", "b11"],
			["a2", "b11"],
			["b11", "c"],
		]);
		expect(at("root")).toEqual(["a->b", "b->c"]);
		expect(at("a")).toEqual([]);
		expect(at("b1")).toEqual([]);
	});

	test("ignores an edge between a node and its own ancestor", () => {
		const at = run([["b", "b11"]]);
		expect(at("root")).toEqual([]);
		expect(at("b")).toEqual([]);
	});
});
