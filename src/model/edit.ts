import { type GraphIndex, goesWith, indexGraph } from "./graph";
import { newId } from "./id";
import {
	builtInRelationships,
	type Circle,
	circleWith,
	CONTAINS,
	does,
	typeProblem,
} from "./relationships";
import type { GraphNode, Link, Workspace } from "./types";

export { newId };

export function emptyWorkspace(name: string): Workspace {
	return {
		id: newId(),
		name,
		levels: [],
		types: {},
		relationships: builtInRelationships(),
		nodes: {},
		links: {},
		views: [],
	};
}

/** Adds a node, and a `contains` link to it when it has a home. */
export function addNode(
	ws: Workspace,
	fields: Partial<Omit<GraphNode, "id">> = {},
	homeId?: string,
): [Workspace, string] {
	const id = newId();
	const node: GraphNode = {
		id,
		name: fields.name ?? "",
		description: fields.description ?? "",
		typeIds: fields.typeIds ?? [],
		values: fields.values ?? {},
	};
	const next = { ...ws, nodes: { ...ws.nodes, [id]: node } };
	if (!homeId || !ws.nodes[homeId]) return [next, id];
	return [putLink(next, newLink(CONTAINS, homeId, id)), id];
}

export function updateNode(
	ws: Workspace,
	id: string,
	patch: Partial<Omit<GraphNode, "id">>,
): Workspace {
	const node = ws.nodes[id];
	if (!node) return ws;
	return { ...ws, nodes: { ...ws.nodes, [id]: { ...node, ...patch } } };
}

/** Deletes the node, what is inside it with no other home, and all their links. */
export function deleteNode(
	ws: Workspace,
	id: string,
	idx: GraphIndex = indexGraph(ws),
): Workspace {
	const { gone } = goesWith(idx, id);
	const nodes = Object.fromEntries(
		Object.entries(ws.nodes).filter(([k]) => !gone.has(k)),
	);
	const links = Object.fromEntries(
		Object.entries(ws.links).filter(
			([, l]) => !gone.has(l.from) && !gone.has(l.to),
		),
	);
	return { ...ws, nodes, links };
}

// ——— Links ———

function newLink(
	relationshipId: string,
	from: string,
	to: string,
	note = "",
): Link {
	return { id: newId(), relationshipId, from, to, note };
}

function putLink(ws: Workspace, link: Link): Workspace {
	return { ...ws, links: { ...ws.links, [link.id]: link } };
}

export type LinkProblem =
	| { kind: "missing" }
	| { kind: "self" }
	| { kind: "duplicate"; linkId: string }
	| { kind: "types"; why: string }
	| { kind: "circle"; circle: Circle };

/** Why the link, new or changed, can't be made; undefined when it can. */
export function linkProblem(
	ws: Workspace,
	link: Link,
): LinkProblem | undefined {
	const rel = ws.relationships[link.relationshipId];
	const { from, to } = link;
	if (!rel || !ws.nodes[from] || !ws.nodes[to]) return { kind: "missing" };
	if (from === to) return { kind: "self" };
	const same = Object.values(ws.links).find(
		(l) =>
			l.id !== link.id &&
			l.relationshipId === rel.id &&
			((l.from === from && l.to === to) ||
				(rel.bothWays && l.from === to && l.to === from)),
	);
	if (same) return { kind: "duplicate", linkId: same.id };
	const why = typeProblem(ws, rel, from, to);
	if (why) return { kind: "types", why };
	const circle = circleWith(ws, link);
	return circle && { kind: "circle", circle };
}

export function addLink(
	ws: Workspace,
	relationshipId: string,
	from: string,
	to: string,
	note = "",
): [Workspace, string] | LinkProblem {
	const link = newLink(relationshipId, from, to, note);
	return linkProblem(ws, link) ?? [putLink(ws, link), link.id];
}

/** Changes a link; when its new ends or relationship don't fit, it stays as it is. */
export function updateLink(
	ws: Workspace,
	id: string,
	patch: Partial<Omit<Link, "id">>,
): Workspace {
	const link = ws.links[id];
	if (!link) return ws;
	const next = { ...link, ...patch };
	if (patch.from || patch.to || patch.relationshipId) {
		if (linkProblem(ws, next)) return ws;
		// Moving an end makes it a new link: the rough marker no longer applies.
		next.roughAccepted = undefined;
		if (!does(ws, next, "blocks")) {
			next.rules = undefined;
			next.fallback = undefined;
		}
	}
	return putLink(ws, next);
}

export function deleteLink(ws: Workspace, id: string): Workspace {
	if (!ws.links[id]) return ws;
	const links = { ...ws.links };
	delete links[id];
	return { ...ws, links };
}

/** A copy with fresh ids, so it can live next to the original. */
export function duplicateWorkspace(ws: Workspace, name: string): Workspace {
	const ids = new Map<string, string>();
	const map = (id: string) => {
		let next = ids.get(id);
		if (!next) {
			next = newId();
			ids.set(id, next);
		}
		return next;
	};
	const nodes: Workspace["nodes"] = {};
	for (const n of Object.values(ws.nodes)) {
		const id = map(n.id);
		nodes[id] = { ...n, id };
	}
	const links: Workspace["links"] = {};
	for (const l of Object.values(ws.links)) {
		const id = newId();
		links[id] = { ...l, id, from: map(l.from), to: map(l.to) };
	}
	return { ...structuredClone(ws), id: newId(), name, nodes, links };
}
