import { levelOf } from "./levels";
import type { Link, Workspace } from "./types";

/** Who is linked to whom, for the links that hide, count or anything at all. */
export interface GraphIndex {
	/** Node id → the nodes it is part of, each once. */
	homes: Map<string, string[]>;
	/** Node id → what it contains, each once. */
	kids: Map<string, string[]>;
	/** Node id → the nodes that count towards its progress. */
	counted: Map<string, string[]>;
	out: Map<string, Link[]>;
	into: Map<string, Link[]>;
	level: Map<string, number>;
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
	const list = map.get(key);
	if (!list) map.set(key, [value]);
	else if (!list.includes(value)) list.push(value);
}

export function indexGraph(ws: Workspace): GraphIndex {
	const idx: GraphIndex = {
		homes: new Map(),
		kids: new Map(),
		counted: new Map(),
		out: new Map(),
		into: new Map(),
		level: new Map(),
	};
	for (const node of Object.values(ws.nodes))
		idx.level.set(node.id, levelOf(ws, node));
	for (const link of Object.values(ws.links)) {
		if (!ws.nodes[link.from] || !ws.nodes[link.to]) continue;
		push(idx.out, link.from, link);
		push(idx.into, link.to, link);
		const rel = ws.relationships[link.relationshipId];
		if (rel?.hides) {
			push(idx.kids, link.from, link.to);
			push(idx.homes, link.to, link.from);
		}
		if (rel?.counts) push(idx.counted, link.from, link.to);
	}
	return idx;
}

export function homesOf(idx: GraphIndex, id: string): string[] {
	return idx.homes.get(id) ?? [];
}

export function kidsOf(idx: GraphIndex, id: string): string[] {
	return idx.kids.get(id) ?? [];
}

function reach(map: Map<string, string[]>, id: string): Set<string> {
	// A set can grow while it is read, which also guards against circles.
	const out = new Set([id]);
	for (const at of out) for (const next of map.get(at) ?? []) out.add(next);
	return out;
}

/** The node and everything inside it, each once. */
export function inside(idx: GraphIndex, id: string): Set<string> {
	return reach(idx.kids, id);
}

/** Everything the node is inside of, at any depth, without itself. */
export function around(idx: GraphIndex, id: string): Set<string> {
	const out = reach(idx.homes, id);
	out.delete(id);
	return out;
}

/** One way down to the node, from the top, without the node itself. */
export function wayTo(idx: GraphIndex, id: string): string[] {
	const out: string[] = [];
	const seen = new Set([id]);
	let at = homesOf(idx, id)[0];
	while (at && !seen.has(at)) {
		out.unshift(at);
		seen.add(at);
		at = homesOf(idx, at)[0];
	}
	return out;
}

/** What goes when a node is deleted: it, and what is inside it with no home left. */
export function goesWith(
	idx: GraphIndex,
	id: string,
): { gone: Set<string>; kept: Set<string> } {
	const all = inside(idx, id);
	const gone = new Set([id]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const node of all)
			if (
				!gone.has(node) &&
				homesOf(idx, node).every((h) => gone.has(h))
			) {
				gone.add(node);
				grew = true;
			}
	}
	return { gone, kept: new Set([...all].filter((n) => !gone.has(n))) };
}

/** A link is rough when either end contains something it could be refined to. */
export function isRough(
	idx: GraphIndex,
	link: { from: string; to: string },
): boolean {
	return kidsOf(idx, link.from).length > 0 || kidsOf(idx, link.to).length > 0;
}
