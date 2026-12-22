import ELK, { type ElkNode } from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js" with { type: "file" };
import type { VisibleEdge } from "../model/graph";

export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
	/** An open node, and whether its children are a list of rows or a flow of cards. */
	open?: "list" | "flow";
	/** A full-width row in its parent's list, instead of a card of its own. */
	row?: boolean;
	/** How many lists deep the row is; 0 for a card or an open node of its own. */
	depth?: number;
}

export interface LayoutInput {
	/** Visible node ids, parents before children. */
	nodes: string[];
	parentOf: (id: string) => string | undefined;
	expanded: ReadonlySet<string>;
	/** Size of a node drawn as a card (collapsed or childless). */
	cardSize: (id: string) => { width: number; height: number };
	/** Width a node needs as a row, or as the header of an open node. */
	rowWidth?: (id: string, depth: number) => number;
	edges: VisibleEdge[];
}

/** Height of a row, and of an open node's header, which is the same row. */
export const ROW_HEIGHT = 52;
/** Space for the border of an open node that stands on its own. */
const BORDER = 1;
/** Keeps the last row clear of the rounded corners. */
const LIST_BOTTOM = 7;
const FLOW_PADDING = 16;

/** Each group is laid out on its own: much faster than one layout across levels, and compact. */
const LEVEL_OPTIONS: Record<string, string> = {
	"elk.algorithm": "layered",
	"elk.direction": "RIGHT",
	"elk.edgeRouting": "POLYLINE",
	// Stack unlinked siblings in one column, as before, instead of packing them in rows.
	"elk.separateConnectedComponents": "false",
	"elk.spacing.nodeNode": "36",
	"elk.layered.spacing.nodeNodeBetweenLayers": "170",
	"elk.spacing.componentComponent": "48",
	"elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
	"elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
};

let elk: InstanceType<typeof ELK> | undefined;

/**
 * Give each level the edges that matter to it: an edge between nodes in different
 * groups becomes an edge between their ancestors in the group that holds both.
 */
export function addLevelEdges(
	input: LayoutInput,
	root: ElkNode,
	elkNodes: Map<string, ElkNode>,
): void {
	const chain = (id: string): string[] => {
		const out = [id];
		for (
			let p = input.parentOf(id);
			p && elkNodes.has(p);
			p = input.parentOf(p)
		)
			out.unshift(p);
		return out;
	};
	const seen = new Set<string>();
	for (const e of input.edges) {
		const a = chain(e.from);
		const b = chain(e.to);
		let i = 0;
		while (i < a.length && i < b.length && a[i] === b[i]) i++;
		const from = a[i];
		const to = b[i];
		if (!from || !to) continue; // one end contains the other
		const owner = i > 0 ? elkNodes.get(a[i - 1]!)! : root;
		const id = `${from}->${to}`;
		if (seen.has(id)) continue;
		seen.add(id);
		(owner.edges ??= []).push({ id, sources: [from], targets: [to] });
	}
}

/** Runs ELK on one level. */
async function runElk(graph: ElkNode): Promise<ElkNode> {
	elk ??= new ELK({ workerUrl });
	return elk.layout(graph);
}

/**
 * Positions relative to each node's visible parent, like React Flow expects.
 *
 * An open node whose children don't depend on each other lists them as rows
 * that span its full width, however deep they are nested. Children with links
 * between them are laid out as a flow of cards, so the links have room.
 */
export async function layout(
	input: LayoutInput,
	run: (graph: ElkNode) => Promise<ElkNode> = runElk,
): Promise<Map<string, Box>> {
	const nodes = new Map<string, ElkNode>();
	const root: ElkNode = { id: "root", children: [] };
	for (const id of input.nodes) {
		const node: ElkNode = { id, children: [] };
		nodes.set(id, node);
		const parentId = input.parentOf(id);
		const parent = parentId ? nodes.get(parentId) : undefined;
		(parent ?? root).children!.push(node);
	}
	addLevelEdges(input, root, nodes);

	const boxes = new Map<string, Box>();
	const openAs = (node: ElkNode): Box["open"] => {
		if (!input.expanded.has(node.id) || !node.children?.length)
			return undefined;
		return node.edges?.length ? "flow" : "list";
	};

	/** Places a level's children with ELK; returns the size they take up. */
	const flow = async (node: ElkNode, padding?: string) => {
		const kids = node.children ?? [];
		await Promise.all(kids.map((kid) => measure(kid, 0, false)));
		const result = await run({
			id: node.id,
			layoutOptions: {
				...LEVEL_OPTIONS,
				...(padding && { "elk.padding": padding }),
			},
			children: kids.map(({ id }) => {
				const { width, height } = boxes.get(id)!;
				return { id, width, height };
			}),
			edges: node.edges,
		});
		for (const { id, x = 0, y = 0 } of result.children ?? [])
			Object.assign(boxes.get(id)!, { x, y });
		return { width: result.width ?? 0, height: result.height ?? 0 };
	};

	/** Finds the size a node needs, after everything inside it. */
	const measure = async (node: ElkNode, depth: number, row: boolean) => {
		const { id, children = [] } = node;
		const open = openAs(node);
		const box: Box = { x: 0, y: 0, width: 0, height: 0, open, row, depth };
		boxes.set(id, box);
		if (!open && !row) {
			Object.assign(box, input.cardSize(id));
			return;
		}
		const border = row ? 0 : BORDER;
		box.width = Math.ceil(input.rowWidth?.(id, depth) ?? 0) + 2 * border;
		box.height = ROW_HEIGHT;
		if (!open) return;
		if (open === "list") {
			await Promise.all(
				children.map((kid) => measure(kid, depth + 1, true)),
			);
			for (const kid of children) {
				const { width, height } = boxes.get(kid.id)!;
				box.width = Math.max(box.width, width + 2 * border);
				box.height += height;
			}
			if (!row) box.height += LIST_BOTTOM;
		} else {
			const p = FLOW_PADDING;
			const size = await flow(
				node,
				`[top=${ROW_HEIGHT + p},left=${p},bottom=${p},right=${p}]`,
			);
			box.width = Math.max(box.width, size.width);
			box.height = size.height;
		}
	};

	/** Stacks the rows of a list and stretches them to its width. */
	const stretch = (node: ElkNode) => {
		const box = boxes.get(node.id);
		if (box?.open === "list") {
			const border = box.row ? 0 : BORDER;
			let y = ROW_HEIGHT;
			for (const kid of node.children ?? []) {
				const kidBox = boxes.get(kid.id)!;
				kidBox.x = border;
				kidBox.y = y;
				kidBox.width = box.width - 2 * border;
				y += kidBox.height;
			}
		}
		node.children?.forEach(stretch);
	};

	await flow(root);
	stretch(root);
	return boxes;
}

let running = false;
let queued:
	| { input: LayoutInput; resolve: (b: Map<string, Box> | undefined) => void }
	| undefined;

/**
 * Like `layout`, but never queues more than one: while a layout runs, a newer
 * request replaces any waiting one, and the replaced one resolves to undefined.
 */
export function layoutLatest(
	input: LayoutInput,
): Promise<Map<string, Box> | undefined> {
	return new Promise((resolve) => {
		queued?.resolve(undefined);
		queued = { input, resolve };
		if (!running) void drain();
	});
}

async function drain(): Promise<void> {
	running = true;
	while (queued) {
		const { input, resolve } = queued;
		queued = undefined;
		try {
			resolve(await layout(input));
		} catch {
			resolve(undefined);
		}
	}
	running = false;
}
