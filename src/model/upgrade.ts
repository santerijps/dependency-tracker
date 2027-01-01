import { newId } from "./id";
import { builtInRelationships, CONTAINS, DEPENDS_ON } from "./relationships";
import type {
	GraphNode,
	Group,
	Level,
	Link,
	NodeType,
	Rule,
	RuleItem,
	RuleOutcome,
	Workspace,
} from "./types";

/** A node as saved before links had relationships, and before several types. */
export type OldNode = Omit<GraphNode, "typeIds"> & {
	typeIds?: string[];
	typeId?: string;
	parentId?: string;
};

export interface OldLink {
	id: string;
	from: string;
	to: string;
	needs: string;
	roughAccepted?: boolean;
	rules?: Rule[];
	fallback?: RuleOutcome;
}

/** A workspace of the first version of the app: nodes in their parents, and one kind of link. */
export interface OldWorkspace {
	id: string;
	name: string;
	nodes: Record<string, OldNode>;
	links: Record<string, OldLink>;
	types: Record<string, NodeType>;
}

export function isOld(saved: Workspace | OldWorkspace): saved is OldWorkspace {
	return !("relationships" in saved);
}

/** Brings a workspace up to date. */
export function upgradeWorkspace(old: OldWorkspace): Workspace {
	return uniquePropertyIds(linksForParents(old));
}

/** Parents and `requires` become links, and levels are suggested. */
export function linksForParents(old: OldWorkspace): Workspace {
	const nodes: Workspace["nodes"] = {};
	const links: Workspace["links"] = {};
	for (const { typeId, typeIds, parentId, ...node } of Object.values(
		old.nodes,
	)) {
		nodes[node.id] = {
			...node,
			typeIds: typeIds ?? (typeId ? [typeId] : []),
		};
		if (!parentId || !old.nodes[parentId]) continue;
		let id = `${parentId}--${node.id}--in`;
		if (old.links[id]) id = newId();
		links[id] = {
			id,
			relationshipId: CONTAINS,
			from: parentId,
			to: node.id,
			note: "",
		};
	}
	for (const { needs, ...link } of Object.values(old.links))
		links[link.id] = { ...link, relationshipId: DEPENDS_ON, note: needs };
	const { levels, types } = suggestLevels(old);
	return {
		id: old.id,
		name: old.name,
		levels,
		types,
		relationships: builtInRelationships(),
		nodes,
		links,
		views: [],
	};
}

/**
 * Each type goes to the depth where most of its nodes are, the higher one in a
 * tie. A level is named after the type with the most nodes on it.
 */
function suggestLevels(old: OldWorkspace): Pick<Workspace, "levels" | "types"> {
	const depthOf = (node: OldNode) => {
		const seen = new Set<string>();
		let at: OldNode | undefined = node;
		while (at?.parentId && !seen.has(at.id)) {
			seen.add(at.id);
			at = old.nodes[at.parentId];
			if (!at) return seen.size - 1;
		}
		return seen.size;
	};
	/** Type → depth → how many nodes it is the main type of. */
	const counts = new Map<string, Map<number, number>>();
	for (const node of Object.values(old.nodes)) {
		const main = (node.typeIds ?? [node.typeId]).find(
			(id) => id && old.types[id],
		);
		if (!main) continue;
		const depth = depthOf(node);
		const at = counts.get(main) ?? new Map<number, number>();
		at.set(depth, (at.get(depth) ?? 0) + 1);
		counts.set(main, at);
	}
	const byDepth = new Map<number, { typeId: string; nodes: number }[]>();
	for (const [typeId, at] of counts) {
		const [depth] = [...at].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]!;
		const nodes = [...at.values()].reduce((a, b) => a + b, 0);
		byDepth.set(depth, [...(byDepth.get(depth) ?? []), { typeId, nodes }]);
	}
	const levels: Level[] = [];
	const types = { ...old.types };
	for (const [, list] of [...byDepth].sort((a, b) => a[0] - b[0])) {
		const id = newId();
		const top = list.reduce((a, b) => (b.nodes > a.nodes ? b : a));
		levels.push({ id, name: old.types[top.typeId]!.name });
		for (const { typeId } of list)
			types[typeId] = { ...old.types[typeId]!, levelId: id };
	}
	return { levels, types };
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

	/** The new id of what something with these types calls `id`: the first type with it decides. */
	const renameFor =
		(owners: string[]) =>
		(id: string): string => {
			const owner = owners.find((t) =>
				ws.types[t]?.properties.some((p) => p.id === id),
			);
			return (owner && renamed.get(owner)?.get(id)) ?? id;
		};
	const nodes = Object.fromEntries(
		Object.entries(ws.nodes).map(([key, node]) => {
			const to = renameFor(node.typeIds);
			const values = Object.fromEntries(
				Object.entries(node.values).map(([id, v]) => [to(id), v]),
			);
			return [key, { ...node, values }];
		}),
	);
	type Rename = (id: string) => string;
	const renameRules = (
		rules: Rule[] | undefined,
		target: Rename,
		dependent: Rename,
	): Rule[] | undefined => {
		const item = (c: RuleItem): RuleItem => {
			if (c.kind === "progress") return c;
			if (c.kind === "group") return group(c);
			return {
				...c,
				propertyId: c.propertyId && target(c.propertyId),
				operand:
					c.operand.from === "dependent" && c.operand.propertyId
						? {
								from: "dependent",
								propertyId: dependent(c.operand.propertyId),
							}
						: c.operand,
			};
		};
		const group = (g: Group): Group => ({
			...g,
			items: g.items.map(item),
		});
		return rules?.map((r) => ({ ...r, when: group(r.when) }));
	};
	const links = Object.fromEntries(
		Object.entries(ws.links).map(([key, link]): [string, Link] => [
			key,
			link.rules
				? {
						...link,
						rules: renameRules(
							link.rules,
							renameFor(ws.nodes[link.to]?.typeIds ?? []),
							renameFor(ws.nodes[link.from]?.typeIds ?? []),
						),
					}
				: link,
		]),
	);
	const all = Object.keys(ws.types);
	const relationships = Object.fromEntries(
		Object.entries(ws.relationships).map(([key, r]) => [
			key,
			r.rules
				? {
						...r,
						rules: renameRules(
							r.rules,
							renameFor(r.toTypeIds ?? all),
							renameFor(r.fromTypeIds ?? all),
						),
					}
				: r,
		]),
	);
	return { ...ws, types, nodes, links, relationships };
}
