import type { GraphNode, RequiresLink, Workspace } from "./types";

export function newId(): string {
	return crypto.randomUUID();
}

export function emptyWorkspace(name: string): Workspace {
	return { id: newId(), name, nodes: {}, links: {}, types: {} };
}

/** The node and all its descendants. */
export function subtree(ws: Workspace, id: string): Set<string> {
	const out = new Set<string>([id]);
	let grew = true;
	while (grew) {
		grew = false;
		for (const node of Object.values(ws.nodes)) {
			if (node.parentId && out.has(node.parentId) && !out.has(node.id)) {
				out.add(node.id);
				grew = true;
			}
		}
	}
	return out;
}

export function addNode(
	ws: Workspace,
	fields: Partial<Omit<GraphNode, "id">> = {},
): [Workspace, string] {
	const id = newId();
	const node: GraphNode = {
		id,
		name: fields.name ?? "",
		description: fields.description ?? "",
		typeIds: fields.typeIds ?? [],
		parentId:
			fields.parentId && ws.nodes[fields.parentId]
				? fields.parentId
				: undefined,
		values: fields.values ?? {},
	};
	return [{ ...ws, nodes: { ...ws.nodes, [id]: node } }, id];
}

export function updateNode(
	ws: Workspace,
	id: string,
	patch: Partial<Omit<GraphNode, "id" | "parentId">>,
): Workspace {
	const node = ws.nodes[id];
	if (!node) return ws;
	return { ...ws, nodes: { ...ws.nodes, [id]: { ...node, ...patch } } };
}

/** Nodes that `id` may move under: anything outside its own subtree. */
export function canMoveTo(
	ws: Workspace,
	id: string,
	parentId: string | undefined,
): boolean {
	if (!parentId) return true;
	return !!ws.nodes[parentId] && !subtree(ws, id).has(parentId);
}

export function moveNode(
	ws: Workspace,
	id: string,
	parentId: string | undefined,
): Workspace {
	const node = ws.nodes[id];
	if (!node || !canMoveTo(ws, id, parentId)) return ws;
	return { ...ws, nodes: { ...ws.nodes, [id]: { ...node, parentId } } };
}

/** Deletes the node, its descendants and every link touching them. */
export function deleteNode(ws: Workspace, id: string): Workspace {
	const gone = subtree(ws, id);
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

export type AddLinkError = "self" | "duplicate" | "missing";

export function addLink(
	ws: Workspace,
	from: string,
	to: string,
	needs = "",
): [Workspace, string] | AddLinkError {
	if (!ws.nodes[from] || !ws.nodes[to]) return "missing";
	if (from === to) return "self";
	if (Object.values(ws.links).some((l) => l.from === from && l.to === to))
		return "duplicate";
	const id = newId();
	const link: RequiresLink = { id, from, to, needs };
	return [{ ...ws, links: { ...ws.links, [id]: link } }, id];
}

export function updateLink(
	ws: Workspace,
	id: string,
	patch: Partial<Omit<RequiresLink, "id">>,
): Workspace {
	const link = ws.links[id];
	if (!link) return ws;
	const next = { ...link, ...patch };
	if (!ws.nodes[next.from] || !ws.nodes[next.to] || next.from === next.to)
		return ws;
	// Moving an end makes it a new link: the rough marker no longer applies.
	if (patch.from || patch.to) next.roughAccepted = undefined;
	return { ...ws, links: { ...ws.links, [id]: next } };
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
		nodes[id] = {
			...n,
			id,
			parentId: n.parentId ? map(n.parentId) : undefined,
		};
	}
	const links: Workspace["links"] = {};
	for (const l of Object.values(ws.links)) {
		const id = newId();
		links[id] = { ...l, id, from: map(l.from), to: map(l.to) };
	}
	return {
		...structuredClone(ws),
		id: newId(),
		name,
		nodes,
		links,
	};
}
