import { newId } from "./id";
import type {
	GraphNode,
	LineColor,
	Link,
	Relationship,
	Workspace,
} from "./types";

export const CONTAINS = "contains";
export const DEPENDS_ON = "depends-on";
export const RELATES_TO = "relates-to";

export const LINE_COLORS: LineColor[] = [
	"grey",
	"blue",
	"purple",
	"teal",
	"pink",
	"brown",
	"olive",
	"indigo",
];

const BUILT_IN: Relationship[] = [
	{
		id: CONTAINS,
		name: "contains",
		backwards: "part of",
		blocks: false,
		hides: true,
		counts: true,
		line: { color: "grey", style: "solid" },
	},
	{
		id: DEPENDS_ON,
		name: "depends on",
		backwards: "needed by",
		blocks: true,
		hides: false,
		counts: false,
		line: { color: "blue", style: "solid" },
	},
	{
		id: RELATES_TO,
		name: "relates to",
		backwards: "relates to",
		bothWays: true,
		blocks: false,
		hides: false,
		counts: false,
		line: { color: "purple", style: "dotted" },
	},
];

export function builtInRelationships(): Record<string, Relationship> {
	return Object.fromEntries(
		BUILT_IN.map((r) => [r.id, { ...r, line: { ...r.line } }]),
	);
}

export function isBuiltIn(id: string): boolean {
	return BUILT_IN.some((r) => r.id === id);
}

/** The built-in ones, then the user's own in the order they were made. */
export function relationshipList(ws: Workspace): Relationship[] {
	const own = Object.values(ws.relationships).filter((r) => !isBuiltIn(r.id));
	return [...BUILT_IN.flatMap((r) => ws.relationships[r.id] ?? []), ...own];
}

/** What a built-in one always does, whatever a file says. */
export function fixedParts(
	id: string,
): Pick<Relationship, "blocks" | "hides" | "counts" | "bothWays"> | undefined {
	const found = BUILT_IN.find((r) => r.id === id);
	return (
		found && {
			blocks: found.blocks,
			hides: found.hides,
			counts: found.counts,
			bothWays: found.bothWays,
		}
	);
}

export type Switch = "blocks" | "hides" | "counts";

/** The link's relationship does this. */
export function does(ws: Workspace, link: Link, what: Switch): boolean {
	return ws.relationships[link.relationshipId]?.[what] === true;
}

/** "contains", or "part of" when read from the second node. */
export function wording(rel: Relationship | undefined, back = false): string {
	if (!rel) return "is linked to";
	return (back && !rel.bothWays ? rel.backwards : rel.name) || "Unnamed";
}

/** What a relationship does, in a few words. */
export function effects(rel: Relationship): string {
	const out = [
		rel.blocks && "can block",
		rel.hides && "hides when closed",
		rel.counts && "counts towards progress",
	].filter((x) => x !== false);
	return out.join(", ") || "only shown";
}

function fitsTypes(node: GraphNode | undefined, allowed?: string[]): boolean {
	return !allowed || !!node?.typeIds.some((id) => allowed.includes(id));
}

const list = (ws: Workspace, ids: string[]) =>
	ids.map((id) => ws.types[id]?.name || "Untitled type").join(" or ") ||
	"no type";

/** Why these two nodes' types can't be linked this way; undefined when they can. */
export function typeProblem(
	ws: Workspace,
	rel: Relationship,
	from: string,
	to: string,
): string | undefined {
	const a = ws.nodes[from];
	const b = ws.nodes[to];
	const fits = (x?: GraphNode, y?: GraphNode) =>
		fitsTypes(x, rel.fromTypeIds) && fitsTypes(y, rel.toTypeIds);
	if (fits(a, b) || (rel.bothWays && fits(b, a))) return undefined;
	if (!fitsTypes(a, rel.fromTypeIds))
		return `only from ${list(ws, rel.fromTypeIds ?? [])}`;
	return `only to ${list(ws, rel.toTypeIds ?? [])}`;
}

/** Nodes that form a circle through the links that pass the test, in order; none: undefined. */
export function findCircle(
	links: Iterable<Link>,
	test: (link: Link) => boolean,
): string[] | undefined {
	const out = new Map<string, string[]>();
	for (const l of links) {
		if (!test(l)) continue;
		const list = out.get(l.from);
		if (list) list.push(l.to);
		else out.set(l.from, [l.to]);
	}
	const done = new Set<string>();
	for (const start of out.keys()) {
		if (done.has(start)) continue;
		const path: { id: string; next: number }[] = [{ id: start, next: 0 }];
		const on = new Set([start]);
		while (path.length) {
			const at = path[path.length - 1]!;
			const to = out.get(at.id)?.[at.next++];
			if (to === undefined) {
				path.pop();
				on.delete(at.id);
				done.add(at.id);
			} else if (on.has(to)) {
				const ids = path.map((p) => p.id);
				return ids.slice(ids.indexOf(to));
			} else if (!done.has(to)) {
				path.push({ id: to, next: 0 });
				on.add(to);
			}
		}
	}
	return undefined;
}

/** The ways in which circles aren't allowed, as tests for findCircle. */
function rulesOfCircles(
	ws: Workspace,
	rel: Relationship,
): { what: string; test: (l: Link) => boolean }[] {
	const out: { what: string; test: (l: Link) => boolean }[] = [];
	if (rel.hides)
		out.push({
			what: "a node would be inside itself",
			test: (l) => does(ws, l, "hides"),
		});
	if (rel.counts)
		out.push({
			what: "a node would count towards its own progress",
			test: (l) => does(ws, l, "counts"),
		});
	if (rel.blocks && rel.noCircles)
		out.push({
			what: `“${rel.name}” may not go in a circle`,
			test: (l) => l.relationshipId === rel.id,
		});
	return out;
}

/** A circle that this relationship doesn't allow, in the links as they are. */
export function circleOf(ws: Workspace, rel: Relationship): Circle | undefined {
	for (const { what, test } of rulesOfCircles(ws, rel)) {
		const ids = findCircle(Object.values(ws.links), test);
		if (ids) return { ids, what };
	}
	return undefined;
}

export interface Circle {
	/** Node ids in order; the last is linked to the first. */
	ids: string[];
	what: string;
}

/** The circle that this link, new or changed, would close where none may be. */
export function circleWith(ws: Workspace, link: Link): Circle | undefined {
	const rel = ws.relationships[link.relationshipId];
	if (!rel) return undefined;
	const links = [
		...Object.values(ws.links).filter((l) => l.id !== link.id),
		link,
	];
	for (const { what, test } of rulesOfCircles(ws, rel)) {
		const back = pathBetween(links, test, link.to, link.from);
		if (back) return { ids: [link.from, ...back.slice(0, -1)], what };
	}
	return undefined;
}

/** The shortest way from one node to another, both included. */
function pathBetween(
	links: Link[],
	test: (l: Link) => boolean,
	from: string,
	to: string,
): string[] | undefined {
	const came = new Map<string, string | undefined>([[from, undefined]]);
	const next = new Map<string, string[]>();
	for (const l of links) {
		if (!test(l)) continue;
		const list = next.get(l.from);
		if (list) list.push(l.to);
		else next.set(l.from, [l.to]);
	}
	for (const at of came.keys()) {
		if (at === to) {
			const path: string[] = [];
			for (let id: string | undefined = at; id; id = came.get(id))
				path.unshift(id);
			return path;
		}
		for (const id of next.get(at) ?? [])
			if (!came.has(id)) came.set(id, at);
	}
	return undefined;
}

/** "Checkout → Payments → Checkout" */
export function circleText(ws: Workspace, ids: string[]): string {
	const name = (id: string) => ws.nodes[id]?.name || "Untitled";
	const shown = ids.length > 6 ? [...ids.slice(0, 5), undefined] : ids;
	return [...shown, ids[0]]
		.map((id) => (id === undefined ? "…" : name(id)))
		.join(" → ");
}

// ——— Editing ———

export function addRelationship(
	ws: Workspace,
	name: string,
): [Workspace, string] {
	const id = newId();
	const used = new Set(
		Object.values(ws.relationships).map((r) => r.line.color),
	);
	const rel: Relationship = {
		id,
		name,
		backwards: "",
		blocks: false,
		hides: false,
		counts: false,
		line: {
			color: LINE_COLORS.find((c) => !used.has(c)) ?? "purple",
			style: "solid",
		},
	};
	return [{ ...ws, relationships: { ...ws.relationships, [id]: rel } }, id];
}

/**
 * Changes a relationship. A change that would leave a circle where none may be
 * isn't made; the circle is returned instead.
 */
export function updateRelationship(
	ws: Workspace,
	id: string,
	patch: Partial<Omit<Relationship, "id">>,
): Workspace | Circle {
	const rel = ws.relationships[id];
	if (!rel) return ws;
	const next: Relationship = { ...rel, ...patch, ...fixedParts(id) };
	// Neither node is first, so there is nothing for the switches to work on.
	if (next.bothWays) next.blocks = next.hides = next.counts = false;
	if (!next.blocks) {
		next.noCircles = undefined;
		next.rules = undefined;
		next.fallback = undefined;
	}
	const out = { ...ws, relationships: { ...ws.relationships, [id]: next } };
	return circleOf(out, next) ?? out;
}

/** Deletes the relationship and its links. Built-in ones stay. */
export function deleteRelationship(ws: Workspace, id: string): Workspace {
	if (!ws.relationships[id] || isBuiltIn(id)) return ws;
	const relationships = { ...ws.relationships };
	delete relationships[id];
	return {
		...ws,
		relationships,
		links: Object.fromEntries(
			Object.entries(ws.links).filter(([, l]) => l.relationshipId !== id),
		),
		views: ws.views.map((v) => ({
			...v,
			hiddenRelationshipIds: v.hiddenRelationshipIds.filter(
				(r) => r !== id,
			),
		})),
	};
}

export function linksOf(ws: Workspace, relationshipId: string): Link[] {
	return Object.values(ws.links).filter(
		(l) => l.relationshipId === relationshipId,
	);
}
