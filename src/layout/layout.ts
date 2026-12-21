import ELK, { type ElkNode } from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js" with { type: "file" };
import type { VisibleEdge } from "../model/graph";

export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface LayoutInput {
	/** Visible node ids, parents before children. */
	nodes: string[];
	parentOf: (id: string) => string | undefined;
	expanded: ReadonlySet<string>;
	/** Size of a node drawn as a card (collapsed or childless). */
	cardSize: (id: string) => { width: number; height: number };
	/** Width an expanded node needs for its header to fit. */
	groupWidth?: (id: string) => number;
	edges: VisibleEdge[];
}

/** Height of an expanded node's header bar; children are laid out below it. */
export const GROUP_HEADER = 44;

/** Applied at every level: ELK does not pass options down to groups laid out on their own. */
const LEVEL_OPTIONS: Record<string, string> = {
	"elk.algorithm": "layered",
	"elk.direction": "RIGHT",
	// Each group is laid out on its own, which is many times faster than
	// one layout across levels and keeps large graphs compact.
	"elk.hierarchyHandling": "SEPARATE_CHILDREN",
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

/** Positions relative to each node's visible parent, like React Flow expects. */
export async function layout(input: LayoutInput): Promise<Map<string, Box>> {
	elk ??= new ELK({ workerUrl });
	const elkNodes = new Map<string, ElkNode>();
	const root: ElkNode = {
		id: "root",
		children: [],
		layoutOptions: LEVEL_OPTIONS,
	};
	for (const id of input.nodes) {
		const isGroup = input.expanded.has(id);
		const node: ElkNode = isGroup
			? {
					id,
					children: [],
					layoutOptions: {
						...LEVEL_OPTIONS,
						"elk.padding": `[top=${GROUP_HEADER + 16},left=16,bottom=16,right=16]`,
						"elk.nodeSize.constraints": "MINIMUM_SIZE",
						"elk.nodeSize.minimum": `(${Math.max(340, Math.ceil(input.groupWidth?.(id) ?? 0))}, 120)`,
					},
				}
			: { id, ...input.cardSize(id) };
		elkNodes.set(id, node);
		const parentId = input.parentOf(id);
		const parent = parentId ? elkNodes.get(parentId) : undefined;
		(parent ?? root).children!.push(node);
	}
	addLevelEdges(input, root, elkNodes);
	// A group with no visible children still needs a size.
	for (const id of input.expanded) {
		const node = elkNodes.get(id);
		if (node && !node.children?.length)
			Object.assign(node, input.cardSize(id), { children: undefined });
	}
	const result = await elk.layout(root);
	const boxes = new Map<string, Box>();
	const walk = (node: ElkNode) => {
		for (const child of node.children ?? []) {
			boxes.set(child.id, {
				x: child.x ?? 0,
				y: child.y ?? 0,
				width: child.width ?? 0,
				height: child.height ?? 0,
			});
			walk(child);
		}
	};
	walk(result);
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
