import ELK, { type ElkNode } from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js" with { type: "file" };
import type { VisibleEdge } from "../model/graph";

export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
	/** Shows its children inside. */
	open?: boolean;
	/**
	 * How a node fills its place in an open parent, sharing its borders: a
	 * full-width header bar (it has children) or a cell. Unset for a card or an
	 * open node that stands on its own.
	 */
	fit?: "bar" | "cell";
	/** A cell in the right-hand column. */
	right?: boolean;
	/** How many open nodes it is inside. */
	depth?: number;
	/** Touches a rounded bottom corner of the outermost open node. */
	corner?: "left" | "right" | "both";
}

export interface LayoutInput {
	/** Visible node ids, parents before children. */
	nodes: string[];
	parentOf: (id: string) => string | undefined;
	expanded: ReadonlySet<string>;
	/** Size of a node drawn as a card (collapsed or childless). */
	cardSize: (id: string) => { width: number; height: number };
	/** Whether a node has children, shown or not. */
	hasChildren: (id: string) => boolean;
	/** Width a node's header bar needs. */
	headerWidth: (id: string) => number;
	/** Width a cell would like; its text wraps when it gets less. */
	cellWidth: (id: string) => number;
	/** Height a cell needs at a given width. */
	cellHeight: (id: string, width: number) => number;
	edges: VisibleEdge[];
}

/** Height of the header bar of a node that has children. */
export const HEADER_HEIGHT = 44;
/** The border of an open node that stands on its own; nodes inside share it. */
const BORDER = 1;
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
 * Pairs cells into rows so that links never cross a neighbour: a cell that is
 * linked to goes left, one that links onwards goes right, and one that does both
 * gets a row of its own. The others fill the gaps, in order.
 */
export function cellRows(
	ids: string[],
	incoming: ReadonlySet<string>,
	outgoing: ReadonlySet<string>,
): string[][] {
	const rows: string[][] = [];
	const left: string[] = [];
	const right: string[] = [];
	const free: string[] = [];
	for (const id of ids) {
		if (incoming.has(id) && outgoing.has(id)) rows.push([id]);
		else if (incoming.has(id)) left.push(id);
		else if (outgoing.has(id)) right.push(id);
		else free.push(id);
	}
	while (left.length || right.length || free.length)
		rows.push(
			[
				left.shift() ?? free.shift(),
				right.shift() ?? free.shift(),
			].filter((id) => id !== undefined),
		);
	return rows;
}

/** What an open node holds, from top to bottom. */
interface Sections {
	cells: string[][];
	/** Children that link to each other: cards, with room for the links. */
	flow?: { nodes: ElkNode[]; width: number; height: number };
	bars: ElkNode[];
}

/**
 * Positions relative to each node's visible parent, like React Flow expects.
 *
 * Children fill the full width of an open node and share its borders, however
 * deep they are nested. Only children that link to each other are cards.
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
	const outgoing = new Set(input.edges.map((e) => e.from));
	const incoming = new Set(input.edges.map((e) => e.to));

	const boxes = new Map<string, Box>();
	const sections = new Map<string, Sections>();

	/** Places cards and open nodes with ELK; returns the size they take up. */
	const flow = async (
		kids: ElkNode[],
		edges: ElkNode["edges"],
		depth: number,
		padding?: number,
	) => {
		await Promise.all(kids.map((kid) => standalone(kid, depth)));
		const result = await run({
			id: "level",
			layoutOptions: {
				...LEVEL_OPTIONS,
				...(padding && {
					"elk.padding": `[top=${padding},left=${padding},bottom=${padding},right=${padding}]`,
				}),
			},
			children: kids.map(({ id }) => {
				const { width, height } = boxes.get(id)!;
				return { id, width, height };
			}),
			edges,
		});
		for (const { id, x = 0, y = 0 } of result.children ?? [])
			Object.assign(boxes.get(id)!, { x, y });
		return { width: result.width ?? 0, height: result.height ?? 0 };
	};

	/** Sizes a card, or an open node with its own border. */
	const standalone = async (node: ElkNode, depth: number) => {
		if (!node.children?.length) {
			const size = input.cardSize(node.id);
			boxes.set(node.id, { x: 0, y: 0, ...size, depth });
			return;
		}
		const width = (await measure(node, depth)) + 2 * BORDER;
		place(node, { x: 0, y: 0, width, height: 0, depth }, BORDER);
		round(node, "both");
	};

	/** Sorts an open node's children into sections; returns the width it needs. */
	const measure = async (node: ElkNode, depth: number): Promise<number> => {
		const kids = node.children ?? [];
		const linked = new Set(
			node.edges?.flatMap((e) => [...e.sources, ...e.targets]),
		);
		const loose = kids.filter((kid) => !linked.has(kid.id));
		const bars = loose.filter((kid) => input.hasChildren(kid.id));
		const cells = cellRows(
			loose.filter((kid) => !bars.includes(kid)).map((kid) => kid.id),
			incoming,
			outgoing,
		);
		const own: Sections = { cells, bars };
		sections.set(node.id, own);
		let width = input.headerWidth(node.id);
		for (const row of cells)
			// Both columns are equally wide.
			width = Math.max(
				width,
				row.length * Math.max(...row.map(input.cellWidth)),
			);
		if (linked.size) {
			const cards = kids.filter((kid) => linked.has(kid.id));
			const size = await flow(cards, node.edges, depth + 1, FLOW_PADDING);
			own.flow = { nodes: cards, ...size };
			width = Math.max(width, size.width);
		}
		const inside = await Promise.all(
			bars.map((bar) => measure(bar, depth + 1)),
		);
		return Math.ceil(Math.max(width, ...inside));
	};

	/** Stacks an open node's sections at its final width. */
	const place = (node: ElkNode, box: Box, border = 0) => {
		boxes.set(node.id, box);
		const { cells, flow, bars } = sections.get(node.id)!;
		box.open = !!node.children?.length;
		const depth = (box.depth ?? 0) + 1;
		const width = box.width - 2 * border;
		let y = border + HEADER_HEIGHT;
		for (const row of cells) {
			const half = Math.floor(width / 2);
			const widths = row.length > 1 ? [half, width - half] : [width];
			const height = Math.max(
				...row.map((id, i) => input.cellHeight(id, widths[i]!)),
			);
			row.forEach((id, i) =>
				boxes.set(id, {
					x: border + (i ? half : 0),
					y,
					width: widths[i]!,
					height,
					fit: "cell",
					right: i > 0,
					depth,
				}),
			);
			y += height;
		}
		if (flow) {
			for (const { id } of flow.nodes) boxes.get(id)!.y += y;
			y += flow.height;
		}
		for (const bar of bars) {
			const inner: Box = { x: border, y, width, height: 0, depth };
			inner.fit = "bar";
			place(bar, inner);
			y += inner.height;
		}
		box.height = y + border;
	};

	/** Marks what touches the rounded bottom corners of an open node. */
	const round = (node: ElkNode, corner: NonNullable<Box["corner"]>) => {
		boxes.get(node.id)!.corner = corner;
		const { cells, flow, bars } = sections.get(node.id)!;
		const bar = bars.at(-1);
		if (bar) round(bar, corner);
		else if (!flow && cells.length) {
			const [first, second] = cells.at(-1)!;
			boxes.get(first!)!.corner = second ? "left" : "both";
			if (second) boxes.get(second)!.corner = "right";
		}
	};

	await flow(root.children!, root.edges, 0);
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
