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

let elk: InstanceType<typeof ELK> | undefined;

/** Positions relative to each node's visible parent, like React Flow expects. */
export async function layout(input: LayoutInput): Promise<Map<string, Box>> {
	elk ??= new ELK({ workerUrl });
	const elkNodes = new Map<string, ElkNode>();
	const root: ElkNode = {
		id: "root",
		children: [],
		layoutOptions: {
			"elk.algorithm": "layered",
			"elk.direction": "RIGHT",
			"elk.hierarchyHandling": "INCLUDE_CHILDREN",
			"elk.spacing.nodeNode": "36",
			"elk.layered.spacing.nodeNodeBetweenLayers": "170",
			"elk.spacing.componentComponent": "48",
			"elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
			"elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
		},
		edges: input.edges.map((e) => ({
			id: e.id,
			sources: [e.from],
			targets: [e.to],
		})),
	};
	for (const id of input.nodes) {
		const isGroup = input.expanded.has(id);
		const node: ElkNode = isGroup
			? {
					id,
					children: [],
					layoutOptions: {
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
