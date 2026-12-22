import type { Clause, GraphNode, Group, Workspace } from "./types";

/** A node as saved before nodes could have several types. */
export type SavedNode = Omit<GraphNode, "typeIds"> & {
	typeIds?: string[];
	typeId?: string;
};

/** Brings a saved workspace up to date with the current model. */
export function upgradeWorkspace(
	saved: Omit<Workspace, "nodes"> & { nodes: Record<string, SavedNode> },
): Workspace {
	const nodes: Workspace["nodes"] = {};
	for (const { typeId, typeIds, ...node } of Object.values(saved.nodes))
		nodes[node.id] = {
			...node,
			typeIds: typeIds ?? (typeId ? [typeId] : []),
		};
	return uniquePropertyIds({ ...saved, nodes });
}

/**
 * Gives every property an id of its own. Types from a file may use the same one,
 * such as "status", which would mix up their values on a node that has both. The
 * first type keeps the id; values and rules follow the others to their new ids.
 */
export function uniquePropertyIds(ws: Workspace): Workspace {
	const taken = new Set(
		Object.values(ws.types).flatMap((t) => t.properties.map((p) => p.id)),
	);
	const seen = new Set<string>();
	/** Type id → old property id → new one. */
	const renamed = new Map<string, Map<string, string>>();
	const types = { ...ws.types };
	for (const type of Object.values(ws.types)) {
		const ids = new Map<string, string>();
		for (const { id } of type.properties) {
			if (!seen.has(id) || ids.has(id)) continue;
			let next = `${type.id}-${id}`;
			for (let n = 2; taken.has(next); n++)
				next = `${type.id}-${id}-${n}`;
			taken.add(next);
			ids.set(id, next);
		}
		for (const { id } of type.properties) seen.add(id);
		if (!ids.size) continue;
		renamed.set(type.id, ids);
		const to = (id: string) => ids.get(id) ?? id;
		types[type.id] = {
			...type,
			properties: type.properties.map((p) => ({ ...p, id: to(p.id) })),
			statusPropertyId:
				type.statusPropertyId && to(type.statusPropertyId),
		};
	}
	if (!renamed.size) return ws;

	/** The new id of what a node, or a rule about it, calls `id`: its first type with it decides. */
	const renameFor = (nodeId: string) => {
		const owners = ws.nodes[nodeId]?.typeIds ?? [];
		return (id: string): string => {
			const owner = owners.find((t) =>
				ws.types[t]?.properties.some((p) => p.id === id),
			);
			return (owner && renamed.get(owner)?.get(id)) ?? id;
		};
	};
	const nodes = Object.fromEntries(
		Object.entries(ws.nodes).map(([key, node]) => {
			const to = renameFor(node.id);
			const values = Object.fromEntries(
				Object.entries(node.values).map(([id, v]) => [to(id), v]),
			);
			return [key, { ...node, values }];
		}),
	);
	const links = Object.fromEntries(
		Object.entries(ws.links).map(([key, link]) => {
			if (!link.rules) return [key, link];
			const target = renameFor(link.to);
			const dependent = renameFor(link.from);
			const clause = (c: Clause): Clause => ({
				...c,
				propertyId: c.propertyId && target(c.propertyId),
				operand:
					c.operand.from === "dependent" && c.operand.propertyId
						? {
								from: "dependent",
								propertyId: dependent(c.operand.propertyId),
							}
						: c.operand,
			});
			const group = (g: Group): Group => ({
				...g,
				items: g.items.map((i) =>
					i.kind === "group" ? group(i) : clause(i),
				),
			});
			const rules = link.rules.map((r) => ({
				...r,
				when: group(r.when),
			}));
			return [key, { ...link, rules }];
		}),
	);
	return { ...ws, types, nodes, links };
}
