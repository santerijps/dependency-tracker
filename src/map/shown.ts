import { type GraphIndex, homesOf, inside, kidsOf } from "../model/graph";
import { chosenLevels, levelId } from "../model/levels";
import {
	type GraphNode,
	type LevelChoice,
	type Link,
	type LinkState,
	NO_LEVEL,
	type Workspace,
} from "../model/types";
import { type Evaluation, worst } from "../model/status";

export type LineMode = "auto" | "all" | "blocked" | "selected";

/** What the map shows: everything that the menus and the cards' buttons change. */
export interface Choice {
	levels: LevelChoice;
	hiddenTypeIds: string[];
	hiddenRelationshipIds: string[];
	/** Nodes whose contents are shown whatever the levels say. */
	opened: string[];
	closed: string[];
	/** Nodes brought up by hand that no home could show. */
	extra: string[];
	/** Show only these and what they are linked to, whatever the levels say. */
	only?: string[];
	lines: LineMode;
}

/** All links between two shown nodes, with those that make one the other's home apart. */
export interface Line {
	id: string;
	/** From a home to what is in it. */
	home: boolean;
	from: string;
	to: string;
	links: Link[];
	/** An end has moved up from a hidden node. */
	moved: boolean;
	/** The worst state of its links that can block. */
	state?: LinkState;
	/** Has an arrow at `to`, and at `from`. */
	there: boolean;
	back: boolean;
}

/** Neighbouring levels of which nothing is shown. */
export interface Strip {
	/** Positions of the levels, in order. */
	levels: number[];
	hidden: number;
	blocked: number;
}

export interface Shown {
	nodes: GraphNode[];
	ids: ReadonlySet<string>;
	lines: Line[];
	/** The shown homes of a node; for a hidden home, the nearest shown ones above it. */
	homes: Map<string, string[]>;
	/** How many hidden nodes are inside each shown one. */
	hidden: Map<string, number>;
	/** How many of those are blocked. */
	hiddenBlocked: Map<string, number>;
	/** Links with no shown node at the other end. */
	lost: Map<string, number>;
	blockedOutOfSight: number;
	/** Nodes whose button opens them. */
	openable: ReadonlySet<string>;
	/** Nodes with contents that only the type filter hides. */
	filtered: ReadonlySet<string>;
	/** Nodes whose button closes them. */
	closable: ReadonlySet<string>;
	strips: Strip[];
}

/** The positions of the levels that the choice shows. */
const levelsOf = (ws: Workspace, c: Choice) => chosenLevels(ws, c.levels);

/** The type that names a node and decides its level. */
export function mainTypeId(ws: Workspace, node: GraphNode): string | undefined {
	return node.typeIds.find((id) => ws.types[id]);
}

const unique = <T>(list: T[]): T[] =>
	list.length > 1 ? [...new Set(list)] : list;

function count(map: Map<string, number>, id: string): void {
	map.set(id, (map.get(id) ?? 0) + 1);
}

/** The top level, and what has no level; a single node at the top is opened. */
export function startChoice(ws: Workspace, idx: GraphIndex): Choice {
	const none = ws.levels.length;
	const choice: Choice = {
		levels: { downTo: ws.levels[0]?.id ?? NO_LEVEL },
		hiddenTypeIds: [],
		hiddenRelationshipIds: [],
		opened: [],
		// Without levels to go by, what is inside something starts hidden.
		closed: Object.keys(ws.nodes).filter(
			(id) => idx.level.get(id) === none && kidsOf(idx, id).length,
		),
		extra: [],
		lines: "auto",
	};
	const levels = levelsOf(ws, choice);
	const top = Object.keys(ws.nodes).filter(
		(id) => levels.has(idx.level.get(id)!) && !homesOf(idx, id).length,
	);
	const [only] = top;
	if (only && top.length === 1) {
		choice.opened = [only];
		choice.closed = choice.closed.filter((id) => id !== only);
	}
	return choice;
}

/** Keeps of a stored choice what still exists. */
export function cleanChoice(ws: Workspace, c: Choice): Choice {
	const nodes = (ids: string[]) => ids.filter((id) => ws.nodes[id]);
	const only = c.only && nodes(c.only);
	const isLevel = (id: string) =>
		id === NO_LEVEL || ws.levels.some((l) => l.id === id);
	return {
		levels:
			"only" in c.levels
				? { only: c.levels.only.filter(isLevel) }
				: isLevel(c.levels.downTo)
					? c.levels
					: { downTo: levelId(ws, 0) },
		hiddenTypeIds: c.hiddenTypeIds.filter((id) => ws.types[id]),
		hiddenRelationshipIds: c.hiddenRelationshipIds.filter(
			(id) => ws.relationships[id],
		),
		opened: nodes(c.opened),
		closed: nodes(c.closed),
		extra: nodes(c.extra),
		only: only?.length ? only : undefined,
		lines: c.lines,
	};
}

interface End {
	link: Link;
	from: string;
	to: string;
}

/**
 * The chosen nodes, their homes, what they contain, and what they or anything
 * inside them is linked to. Links from inside come from many places, so their
 * other ends are shown on the level of the chosen node.
 */
function aroundOnly(
	ws: Workspace,
	idx: GraphIndex,
	c: Choice,
	only: ReadonlySet<string>,
) {
	const typeHidden = typeFilter(ws, c);
	const hiddenRels = new Set(c.hiddenRelationshipIds);
	const closed = new Set(c.closed);
	const opened = new Set(c.opened);
	const ids = new Set(only);
	const ends = new Map<string, End>();
	const lost = new Map<string, number>();
	const isHome = (l: Link) => ws.relationships[l.relationshipId]?.hides;
	const put = (link: Link, from: string, to: string, chosen: string) => {
		const other = from === chosen ? to : from;
		if (!only.has(other) && typeHidden(other)) {
			if (!isHome(link)) count(lost, chosen);
			return;
		}
		ids.add(other);
		// Two chosen nodes that are linked give the same line twice.
		ends.set(`${link.id} ${from} ${to}`, { link, from, to });
	};
	/** The node, or the nodes on or just below a level that it is inside. */
	const upTo = (level: number) => {
		const known = new Map<string, string[]>();
		const up = (id: string): string[] => {
			let v = known.get(id);
			if (!v) {
				const homes = homesOf(idx, id).filter(
					(h) => idx.level.get(h)! >= level,
				);
				v = homes.length ? unique(homes.flatMap(up)) : [id];
				known.set(id, v);
			}
			return v;
		};
		return up;
	};
	for (const id of only) {
		const within = inside(idx, id);
		const up = upTo(idx.level.get(id)!);
		for (const at of within)
			for (const link of [
				...(idx.out.get(at) ?? []),
				...(idx.into.get(at) ?? []),
			]) {
				if (hiddenRels.has(link.relationshipId)) continue;
				const { from, to } = link;
				if (isHome(link)) {
					if (from === id && !closed.has(id)) put(link, id, to, id);
					else if (to === id) put(link, from, id, id);
					continue;
				}
				if (within.has(from) && within.has(to)) continue;
				const out = at === from;
				const other = out ? to : from;
				for (const end of at === id ? [other] : up(other))
					if (out) put(link, id, end, id);
					else put(link, end, id, id);
			}
	}
	// The set grows while it is read, so what was opened can be opened further.
	for (const id of ids) {
		if (!opened.has(id) || only.has(id)) continue;
		for (const link of idx.out.get(id) ?? [])
			if (isHome(link) && !hiddenRels.has(link.relationshipId))
				put(link, id, link.to, id);
	}
	return { ids, ends: [...ends.values()], lost };
}

function typeFilter(ws: Workspace, c: Choice): (id: string) => boolean {
	const hidden = new Set(c.hiddenTypeIds);
	return (id) => {
		if (!hidden.size) return false;
		const main = mainTypeId(ws, ws.nodes[id]!);
		return !!main && hidden.has(main);
	};
}

export function show(
	ws: Workspace,
	idx: GraphIndex,
	ev: Evaluation,
	c: Choice,
): Shown {
	const all = Object.values(ws.nodes);
	const around = c.only?.length
		? aroundOnly(ws, idx, c, new Set(c.only))
		: undefined;
	const levels = levelsOf(ws, c);
	const opened = new Set(c.opened);
	const closed = new Set(c.closed);
	const extra = new Set(c.extra);
	const typeHidden = typeFilter(ws, c);
	const hiddenRels = new Set(c.hiddenRelationshipIds);

	const shut = new Map<string, boolean>();
	/** Hidden by closing: every home is closed, or hidden that way itself. */
	const isShut = (id: string): boolean => {
		let v = shut.get(id);
		if (v === undefined) {
			const homes = homesOf(idx, id);
			v =
				homes.length > 0 &&
				homes.every((h) => closed.has(h) || isShut(h));
			shut.set(id, v);
		}
		return v;
	};
	const nodes = all.filter((n) =>
		around
			? around.ids.has(n.id)
			: !typeHidden(n.id) &&
				(extra.has(n.id) ||
					(!isShut(n.id) &&
						(levels.has(idx.level.get(n.id)!) ||
							homesOf(idx, n.id).some((h) => opened.has(h))))),
	);
	const ids = new Set(nodes.map((n) => n.id));

	const stands = new Map<string, string[]>();
	/** The node itself, or its nearest shown homes. */
	const standIn = (id: string): string[] => {
		let v = stands.get(id);
		if (!v) {
			v = ids.has(id)
				? [id]
				: unique(homesOf(idx, id).flatMap((h) => standIn(h)));
			stands.set(id, v);
		}
		return v;
	};
	const homes = new Map(
		nodes.map((n) => [
			n.id,
			unique(homesOf(idx, n.id).flatMap((h) => standIn(h))),
		]),
	);

	const hidden = new Map<string, number>();
	const hiddenBlocked = new Map<string, number>();
	const lost = around?.lost ?? new Map<string, number>();
	const perLevel = ws.levels
		.concat({ id: NO_LEVEL, name: "" })
		.map(() => ({ shown: 0, hidden: 0, blocked: 0 }));
	let blockedOutOfSight = 0;
	for (const n of all) {
		const level = perLevel[idx.level.get(n.id)!]!;
		if (ids.has(n.id)) {
			level.shown++;
			continue;
		}
		const isBlocked = ev.blocked.has(n.id);
		level.hidden++;
		if (isBlocked) {
			level.blocked++;
			blockedOutOfSight++;
		}
		for (const s of standIn(n.id)) {
			count(hidden, s);
			if (isBlocked) count(hiddenBlocked, s);
		}
	}
	const strips: Strip[] = [];
	let strip: Strip | undefined;
	for (const [i, l] of perLevel.entries()) {
		if (l.shown || around) strip = undefined;
		else if (l.hidden) {
			if (!strip) {
				strip = { levels: [], hidden: 0, blocked: 0 };
				strips.push(strip);
			}
			strip.levels.push(i);
			strip.hidden += l.hidden;
			strip.blocked += l.blocked;
		}
	}

	const openable = new Set<string>();
	const filtered = new Set<string>();
	const closable = new Set<string>();
	const only = new Set(c.only);
	for (const { id } of nodes) {
		const kids = kidsOf(idx, id);
		const away = kids.filter((k) => !ids.has(k));
		if (away.some((k) => !typeHidden(k))) openable.add(id);
		else {
			if (
				away.length < kids.length &&
				(!around || only.has(id) || opened.has(id))
			)
				closable.add(id);
			if (away.length) filtered.add(id);
		}
	}

	const lines = new Map<string, Line>();
	const draw = (link: Link, from: string, to: string) => {
		const rel = ws.relationships[link.relationshipId]!;
		const home = rel.hides;
		const reversed = !home && lines.has(`links:${to}:${from}`);
		const id = home
			? `home:${from}:${to}`
			: reversed
				? `links:${to}:${from}`
				: `links:${from}:${to}`;
		let line = lines.get(id);
		if (!line) {
			line = {
				id,
				home,
				from,
				to,
				links: [],
				moved: false,
				there: false,
				back: false,
			};
			lines.set(id, line);
		}
		line.links.push(link);
		if (from !== link.from || to !== link.to) line.moved = true;
		const state = ev.links.get(link.id);
		if (state) line.state = line.state ? worst([line.state, state]) : state;
		if (!home && !rel.bothWays) {
			if (reversed) line.back = true;
			else line.there = true;
		}
	};
	if (around) for (const e of around.ends) draw(e.link, e.from, e.to);
	else
		for (const link of Object.values(ws.links)) {
			const rel = ws.relationships[link.relationshipId];
			if (!rel || hiddenRels.has(rel.id)) continue;
			const from = standIn(link.from);
			const to = standIn(link.to);
			if (rel.hides) {
				// Such a line says something only about a node that is shown.
				if (!ids.has(link.to)) continue;
			} else {
				if (!to.length) for (const f of from) count(lost, f);
				if (!from.length) for (const t of to) count(lost, t);
			}
			for (const f of from) {
				// This one holds both ends, so the link stays inside it. Without this,
				// a link within a shared node would become a line between its homes.
				if (!rel.hides && to.includes(f)) continue;
				for (const t of to) if (f !== t) draw(link, f, t);
			}
		}

	return {
		nodes,
		ids,
		lines: [...lines.values()],
		homes,
		hidden,
		hiddenBlocked,
		lost,
		blockedOutOfSight,
		openable,
		filtered,
		closable,
		strips,
	};
}

/** Above this many, Automatic draws only the lines to homes. */
export const CROWDED = 30;
/** With more homes than this, a node's lines to them are drawn only on demand. */
export const MANY_HOMES = 3;

/** The lines that are always drawn; others are drawn for the node they belong to. */
export function drawnLines(shown: Shown, c: Choice): Line[] {
	const others = shown.lines.filter((l) => !l.home);
	const isBad = (l: Line) => l.state === "blocked";
	const crowded = others.length > CROWDED;
	const blocked = crowded ? others.filter(isBad).length : 0;
	return shown.lines.filter((l) => {
		if (c.lines === "all") return true;
		if (c.lines === "selected") return false;
		if (l.home)
			return !!c.only || shown.homes.get(l.to)!.length <= MANY_HOMES;
		if (c.lines === "blocked") return isBad(l);
		if (!crowded || c.only) return true;
		return blocked <= CROWDED && isBad(l);
	});
}

// ——— Changing the choice ———

const without = (ids: string[], id: string) => ids.filter((x) => x !== id);
const plus = (ids: string[], id: string) =>
	ids.includes(id) ? ids : [...ids, id];

export function open(c: Choice, id: string): Choice {
	return { ...c, opened: plus(c.opened, id), closed: without(c.closed, id) };
}

export function close(c: Choice, id: string): Choice {
	return { ...c, opened: without(c.opened, id), closed: plus(c.closed, id) };
}

/** A choice of levels starts afresh: what was opened and closed by hand is forgotten. */
export function setLevels(c: Choice, levels: LevelChoice): Choice {
	return {
		...c,
		levels,
		opened: [],
		closed: [],
		extra: [],
		only: undefined,
	};
}

/** Adds a level to those that are shown, for a strip. */
export function showLevel(ws: Workspace, c: Choice, at: number): Choice {
	const chosen = levelsOf(ws, c);
	const none = ws.levels.length;
	const isNext =
		at < none && [...Array(at).keys()].every((i) => chosen.has(i));
	const levels: LevelChoice =
		isNext && chosen.has(none)
			? { downTo: levelId(ws, at) }
			: {
					only: [...chosen, at]
						.sort((a, b) => a - b)
						.map((i) => levelId(ws, i)),
				};
	const onLevel = Object.values(ws.types)
		.filter((t) => t.levelId === ws.levels[at]?.id)
		.map((t) => t.id);
	return {
		...setLevels(c, chosen.has(at) ? c.levels : levels),
		// Its types may be what hides it.
		hiddenTypeIds: c.hiddenTypeIds.filter((id) => !onLevel.includes(id)),
	};
}

/** Opens one way down to a hidden node, through homes that are shown if possible. */
export function reveal(
	ws: Workspace,
	idx: GraphIndex,
	ev: Evaluation,
	c0: Choice,
	id: string,
): Choice {
	const node = ws.nodes[id];
	const { ids } = show(ws, idx, ev, c0);
	if (!node || ids.has(id)) return c0;
	let c = c0.only ? { ...c0, only: undefined } : c0;
	const main = mainTypeId(ws, node);
	if (main) c = { ...c, hiddenTypeIds: without(c.hiddenTypeIds, main) };
	const seen = c0.only ? show(ws, idx, ev, c).ids : ids;
	let at = id;
	const passed = new Set<string>();
	while (!seen.has(at) && !passed.has(at)) {
		passed.add(at);
		const homes = homesOf(idx, at);
		const home = homes.find((h) => seen.has(h)) ?? homes[0];
		if (!home) {
			// Its type may have been all that hid it.
			if (!show(ws, idx, ev, c).ids.has(at))
				c = { ...c, extra: plus(c.extra, at) };
			break;
		}
		c = open(c, home);
		at = home;
	}
	return c;
}
