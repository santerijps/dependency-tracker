import { describe, expect, test } from "bun:test";
import type { ElkNode } from "elkjs/lib/elk-api.js";
import {
	addLevelEdges,
	layout,
	ROW_HEIGHT,
	type LayoutInput,
} from "../src/layout/layout";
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

describe("layout", () => {
	/** Stands in for ELK: puts a level's nodes side by side, 10 apart. */
	const sideBySide = async (graph: ElkNode): Promise<ElkNode> => {
		let x = 10;
		const children = graph.children!.map((n) => {
			const at = { ...n, x, y: 60 };
			x += n.width! + 10;
			return at;
		});
		return { ...graph, children, width: x, height: 200 };
	};
	const input = (pairs: [string, string][]): LayoutInput => ({
		nodes: Object.keys(parents),
		parentOf: (id) => parents[id],
		expanded: new Set(["a", "b", "b1"]),
		cardSize: () => ({ width: 100, height: 80 }),
		rowWidth: (id, depth) => (id === "b11" ? 400 : 200) + depth * 16,
		edges: pairs.map(([from, to]) => ({
			id: `${from}->${to}`,
			from,
			to,
			linkIds: [],
			rolledUp: false,
		})),
	});

	test("rows keep the panel's full width at every depth", async () => {
		const boxes = await layout(input([["a1", "b11"]]), sideBySide);
		const b = boxes.get("b")!;
		const b1 = boxes.get("b1")!;
		const b11 = boxes.get("b11")!;
		// The deepest row sets the width: 400 plus two indents, plus the border.
		expect(b.width).toBe(434);
		expect(b1).toMatchObject({ x: 1, width: 432, row: true, depth: 1 });
		expect(b11).toMatchObject({ x: 0, width: 432, row: true, depth: 2 });
		expect(b11.y).toBe(ROW_HEIGHT);
		expect(b1.height).toBe(2 * ROW_HEIGHT);
	});

	test("rows are stacked without gaps", async () => {
		const boxes = await layout(input([]), sideBySide);
		expect(boxes.get("a")!.open).toBe("list");
		expect(boxes.get("a1")!.y).toBe(ROW_HEIGHT);
		expect(boxes.get("a2")!.y).toBe(2 * ROW_HEIGHT);
	});

	test("children that link to each other stay cards", async () => {
		const boxes = await layout(input([["a1", "a2"]]), sideBySide);
		expect(boxes.get("a")!.open).toBe("flow");
		expect(boxes.get("a1")).toMatchObject({
			width: 100,
			height: 80,
			row: false,
		});
		expect(boxes.get("b")!.open).toBe("list");
	});
});
