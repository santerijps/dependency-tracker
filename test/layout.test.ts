import { describe, expect, test } from "bun:test";
import type { ElkNode } from "elkjs/lib/elk-api.js";
import {
	addLevelEdges,
	cellRows,
	HEADER_HEIGHT,
	layout,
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
		hasChildren: (id) => Object.values(parents).includes(id),
		headerWidth: () => 200,
		cellWidth: (id) => (id === "b11" ? 400 : 150),
		cellHeight: () => 60,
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
		hasChildren: (id) => Object.values(parents).includes(id),
		headerWidth: () => 200,
		cellWidth: (id) => (id === "b11" ? 400 : 150),
		cellHeight: () => 60,
		edges: pairs.map(([from, to]) => ({
			id: `${from}->${to}`,
			from,
			to,
			linkIds: [],
			rolledUp: false,
		})),
	});

	test("children keep the full width at every depth", async () => {
		const boxes = await layout(input([["a1", "b11"]]), sideBySide);
		// The deepest cell sets the width; only the outer node adds a border.
		expect(boxes.get("b")).toMatchObject({ width: 402, open: true });
		expect(boxes.get("b1")).toMatchObject({
			x: 1,
			y: 1 + HEADER_HEIGHT,
			width: 400,
			fit: "bar",
			depth: 1,
		});
		expect(boxes.get("b11")).toMatchObject({
			x: 0,
			y: HEADER_HEIGHT,
			width: 400,
			fit: "cell",
			depth: 2,
			corner: "both",
		});
	});

	test("cells share a row without gaps", async () => {
		const boxes = await layout(input([]), sideBySide);
		const [a1, a2] = [boxes.get("a1")!, boxes.get("a2")!];
		expect(a1).toMatchObject({ x: 1, width: 150, corner: "left" });
		expect(a2).toMatchObject({ x: 151, width: 150, corner: "right" });
		expect(a1.y).toBe(a2.y);
		expect(boxes.get("a")!.height).toBe(HEADER_HEIGHT + 60 + 2);
	});

	test("a closed top-level node is a card, a closed nested one a bar", async () => {
		const closed = { ...input([]), expanded: new Set(["b"]) };
		closed.nodes = ["a", "b", "b1", "c"];
		const boxes = await layout(closed, sideBySide);
		expect(boxes.get("a")).toMatchObject({ width: 100, height: 80 });
		expect(boxes.get("a")!.fit).toBeUndefined();
		expect(boxes.get("b1")).toMatchObject({
			fit: "bar",
			open: false,
			height: HEADER_HEIGHT,
		});
	});

	test("children that link to each other are cards below the header", async () => {
		const boxes = await layout(input([["a1", "a2"]]), sideBySide);
		const a1 = boxes.get("a1")!;
		expect(a1).toMatchObject({ width: 100, height: 80 });
		expect(a1.fit).toBeUndefined();
		expect(a1.y).toBe(1 + HEADER_HEIGHT + 60);
	});
});

describe("cellRows", () => {
	test("keeps the order when nothing is linked", () => {
		expect(cellRows(["1", "2", "3"], new Set(), new Set())).toEqual([
			["1", "2"],
			["3"],
		]);
	});

	test("puts linked cells where links don't cross a neighbour", () => {
		expect(
			cellRows(
				["1", "in", "out", "both", "2"],
				new Set(["in", "both"]),
				new Set(["out", "both"]),
			),
		).toEqual([["both"], ["in", "out"], ["1", "2"]]);
	});
});
