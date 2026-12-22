import type { GraphNode, Workspace } from "./types";

/** Child ids per parent id, and the top-level node ids. */
export interface GraphIndex {
	roots: string[];
	children: Map<string, string[]>;
}

export function indexGraph(ws: Workspace): GraphIndex {
	const roots: string[] = [];
	const children = new Map<string, string[]>();
	for (const node of Object.values(ws.nodes)) {
		if (node.parentId && ws.nodes[node.parentId]) {
			const list = children.get(node.parentId);
			if (list) list.push(node.id);
			else children.set(node.parentId, [node.id]);
		} else {
			roots.push(node.id);
		}
	}
	return { roots, children };
}

export function childrenOf(idx: GraphIndex, id: string): string[] {
	return idx.children.get(id) ?? [];
}

/** Ancestor ids from the top level down, not including the node itself. */
export function ancestors(ws: Workspace, id: string): string[] {
	const out: string[] = [];
	const seen = new Set<string>([id]);
	let parentId = ws.nodes[id]?.parentId;
	while (parentId && ws.nodes[parentId] && !seen.has(parentId)) {
		out.unshift(parentId);
		seen.add(parentId);
		parentId = ws.nodes[parentId]?.parentId;
	}
	return out;
}

export function isAncestor(
	ws: Workspace,
	ancestorId: string,
	id: string,
): boolean {
	return ancestors(ws, id).includes(ancestorId);
}

/**
 * Nodes on the canvas: top-level nodes, plus the children of every visible expanded node.
 * Parents come before their children.
 */
export function visibleNodes(
	idx: GraphIndex,
	expanded: ReadonlySet<string>,
): string[] {
	const out: string[] = [];
	const visit = (id: string) => {
		out.push(id);
		if (expanded.has(id))
			for (const child of childrenOf(idx, id)) visit(child);
	};
	for (const id of idx.roots) visit(id);
	return out;
}

/** The node itself if it is visible, otherwise its nearest visible ancestor. */
export function representative(
	ws: Workspace,
	visible: ReadonlySet<string>,
	id: string,
): string | undefined {
	let current: GraphNode | undefined = ws.nodes[id];
	const seen = new Set<string>();
	while (current && !seen.has(current.id)) {
		if (visible.has(current.id)) return current.id;
		seen.add(current.id);
		current = current.parentId ? ws.nodes[current.parentId] : undefined;
	}
	return undefined;
}

/** A `requires` edge as drawn: one real link, or several rolled up between visible ancestors. */
export interface VisibleEdge {
	id: string;
	from: string;
	to: string;
	linkIds: string[];
	rolledUp: boolean;
}

export function edgeId(from: string, to: string): string {
	return `${from}->${to}`;
}

export function visibleEdges(
	ws: Workspace,
	visible: ReadonlySet<string>,
): VisibleEdge[] {
	const byPair = new Map<string, VisibleEdge>();
	for (const link of Object.values(ws.links)) {
		const from = representative(ws, visible, link.from);
		const to = representative(ws, visible, link.to);
		if (!from || !to || from === to) continue;
		const id = edgeId(from, to);
		let edge = byPair.get(id);
		if (!edge) {
			edge = { id, from, to, linkIds: [], rolledUp: false };
			byPair.set(id, edge);
		}
		edge.linkIds.push(link.id);
		if (link.from !== from || link.to !== to) edge.rolledUp = true;
	}
	for (const edge of byPair.values())
		if (edge.linkIds.length > 1) edge.rolledUp = true;
	return [...byPair.values()];
}

/** The expanded set needed to show both ends of every given link. */
export function revealLinks(
	ws: Workspace,
	expanded: ReadonlySet<string>,
	linkIds: string[],
): Set<string> {
	const next = new Set(expanded);
	for (const linkId of linkIds) {
		const link = ws.links[linkId];
		if (!link) continue;
		for (const id of [
			...ancestors(ws, link.from),
			...ancestors(ws, link.to),
		])
			next.add(id);
	}
	return next;
}

/** A link is rough when either end has children it could be refined to. */
export function isRough(
	idx: GraphIndex,
	link: { from: string; to: string },
): boolean {
	return (
		childrenOf(idx, link.from).length > 0 ||
		childrenOf(idx, link.to).length > 0
	);
}

/** Ids of the drawn links that start or end at a node, or at anything inside it. */
export function attachedEdges(
	ws: Workspace,
	edges: VisibleEdge[],
	id: string,
): Set<string> {
	const within = (end: string) => end === id || isAncestor(ws, id, end);
	return new Set(
		edges.filter((e) => within(e.from) || within(e.to)).map((e) => e.id),
	);
}
