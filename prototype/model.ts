import { type PLink, type PNode, RELATIONSHIPS } from "./data";

/** What is shown, and how: everything the menus and the cards' buttons change. */
export interface Choice {
	levels: ReadonlySet<number>;
	hiddenTypes: ReadonlySet<string>;
	hiddenRels: ReadonlySet<string>;
	opened: ReadonlySet<string>;
	closed: ReadonlySet<string>;
	/** Show only these nodes and what they are linked to, whatever the levels say. */
	only?: ReadonlySet<string>;
}

/** `contains`, or all other links between two nodes, in both directions. */
export interface Line {
	id: string;
	contains: boolean;
	from: string;
	to: string;
	links: PLink[];
	/** An end has moved up from a hidden node. */
	moved: boolean;
	blocked: boolean;
	/** Has an arrow at `to`, and at `from`. */
	there: boolean;
	back: boolean;
}

export interface Shown {
	nodes: PNode[];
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
	/** Nodes with a − button: closing any other would hide nothing. */
	closable?: ReadonlySet<string>;
}

const unique = <T>(list: T[]): T[] =>
	list.length > 1 ? [...new Set(list)] : list;

export class Model {
	readonly byId: Map<string, PNode>;
	readonly homes = new Map<string, string[]>();
	readonly kids = new Map<string, string[]>();
	readonly blocked = new Set<string>();
	readonly rels = new Map(RELATIONSHIPS.map((r) => [r.id, r]));

	constructor(
		readonly nodes: PNode[],
		readonly links: PLink[],
	) {
		this.byId = new Map(nodes.map((n) => [n.id, n]));
		for (const l of links) {
			const rel = this.rels.get(l.rel);
			if (rel?.hides) {
				this.homes.set(l.to, [...(this.homes.get(l.to) ?? []), l.from]);
				this.kids.set(l.from, [...(this.kids.get(l.from) ?? []), l.to]);
			}
			if (this.blocks(l)) this.blocked.add(l.from);
		}
	}

	blocks(l: PLink): boolean {
		return !!this.rels.get(l.rel)?.blocks && !this.byId.get(l.to)!.done;
	}

	/** The node and everything inside it, each once. */
	inside(id: string): Set<string> {
		const out = new Set([id]);
		for (const at of out)
			for (const kid of this.kids.get(at) ?? []) out.add(kid);
		return out;
	}

	/** The node, or the nodes on or just below a level that it is inside. */
	private upTo(id: string, level: number): string[] {
		const homes = (this.homes.get(id) ?? []).filter(
			(h) => this.byId.get(h)!.level >= level,
		);
		return homes.length
			? unique(homes.flatMap((h) => this.upTo(h, level)))
			: [id];
	}

	/**
	 * The chosen nodes, their homes, what they contain, and what they or anything
	 * inside them is linked to. Links from inside come from many places, so their
	 * other ends are shown on the level of the chosen node.
	 */
	private around(c: Choice, only: ReadonlySet<string>) {
		const ids = new Set(only);
		const ends: { link: PLink; from: string; to: string }[] = [];
		const lost = new Map<string, number>();
		const add = (link: PLink, chosen: string, other: string) => {
			if (
				!only.has(other) &&
				c.hiddenTypes.has(this.byId.get(other)!.type)
			) {
				lost.set(chosen, (lost.get(chosen) ?? 0) + 1);
				return false;
			}
			ids.add(other);
			return true;
		};
		for (const id of only) {
			const inside = this.inside(id);
			const { level } = this.byId.get(id)!;
			for (const link of this.links) {
				if (c.hiddenRels.has(link.rel)) continue;
				const { from, to } = link;
				if (link.rel === "contains") {
					if (from === id && !c.closed.has(id)) {
						if (add(link, id, to)) ends.push({ link, from, to });
					} else if (to === id && add(link, id, from))
						ends.push({ link, from, to });
					continue;
				}
				if (inside.has(from) === inside.has(to)) continue;
				const out = inside.has(from);
				const other = out ? to : from;
				const direct = (out ? from : to) === id;
				for (const end of direct ? [other] : this.upTo(other, level))
					if (add(link, id, end))
						ends.push({
							link,
							from: out ? id : end,
							to: out ? end : id,
						});
			}
		}
		// The set grows while it is read, so what was opened can be opened further.
		for (const id of ids) {
			if (!c.opened.has(id) || only.has(id)) continue;
			for (const link of this.links)
				if (
					link.rel === "contains" &&
					link.from === id &&
					add(link, id, link.to)
				)
					ends.push({ link, from: id, to: link.to });
		}
		// Two chosen nodes that are linked give the same line twice.
		const seen = new Map(
			ends.map((e) => [`${e.link.id} ${e.from} ${e.to}`, e]),
		);
		return { ids, ends: [...seen.values()], lost };
	}

	show(c: Choice): Shown {
		const around = c.only?.size ? this.around(c, c.only) : undefined;
		const shut = new Map<string, boolean>();
		/** Hidden by closing: every home is closed, or hidden that way itself. */
		const isShut = (id: string): boolean => {
			let v = shut.get(id);
			if (v === undefined) {
				const homes = this.homes.get(id);
				v = !!homes && homes.every((h) => c.closed.has(h) || isShut(h));
				shut.set(id, v);
			}
			return v;
		};
		const nodes = this.nodes.filter((n) =>
			around
				? around.ids.has(n.id)
				: !c.hiddenTypes.has(n.type) &&
					!isShut(n.id) &&
					(c.levels.has(n.level) ||
						!!this.homes.get(n.id)?.some((h) => c.opened.has(h))),
		);
		const shown = new Set(nodes.map((n) => n.id));
		const stands = new Map<string, string[]>();
		/** The node itself, or its nearest shown homes. */
		const standIn = (id: string): string[] => {
			let v = stands.get(id);
			if (!v) {
				v = shown.has(id)
					? [id]
					: unique((this.homes.get(id) ?? []).flatMap(standIn));
				stands.set(id, v);
			}
			return v;
		};
		const homes = new Map(
			nodes.map((n) => [
				n.id,
				unique((this.homes.get(n.id) ?? []).flatMap(standIn)),
			]),
		);
		const hidden = new Map<string, number>();
		const hiddenBlocked = new Map<string, number>();
		const lost = around?.lost ?? new Map<string, number>();
		const count = (m: Map<string, number>, id: string) =>
			m.set(id, (m.get(id) ?? 0) + 1);
		let blockedOutOfSight = 0;
		for (const n of this.nodes) {
			if (shown.has(n.id)) continue;
			const isBlocked = this.blocked.has(n.id);
			if (isBlocked) blockedOutOfSight++;
			for (const s of standIn(n.id)) {
				count(hidden, s);
				if (isBlocked) count(hiddenBlocked, s);
			}
		}
		const lines = new Map<string, Line>();
		const draw = (l: PLink, from: string, to: string) => {
			const contains = l.rel === "contains";
			const reversed = !contains && lines.has(`links:${to}:${from}`);
			const id = contains
				? `contains:${from}:${to}`
				: reversed
					? `links:${to}:${from}`
					: `links:${from}:${to}`;
			let line = lines.get(id);
			if (!line) {
				line = {
					id,
					contains,
					from,
					to,
					links: [],
					moved: false,
					blocked: false,
					there: false,
					back: false,
				};
				lines.set(id, line);
			}
			line.links.push(l);
			if (from !== l.from || to !== l.to) line.moved = true;
			if (this.blocks(l)) line.blocked = true;
			if (!contains && !this.rels.get(l.rel)?.bothWays) {
				if (reversed) line.back = true;
				else line.there = true;
			}
		};
		if (around) for (const e of around.ends) draw(e.link, e.from, e.to);
		else
			for (const l of this.links) {
				if (c.hiddenRels.has(l.rel)) continue;
				const from = standIn(l.from);
				const to = standIn(l.to);
				if (!to.length) for (const f of from) count(lost, f);
				if (!from.length) for (const t of to) count(lost, t);
				// A `contains` line says something only about a node that is shown.
				if (l.rel === "contains" && !shown.has(l.to)) continue;
				for (const f of from) {
					// This one holds both ends, so the link stays inside it. Without this,
					// a link within a shared node would become a line between its homes.
					if (to.includes(f) && l.rel !== "contains") continue;
					for (const t of to) if (f !== t) draw(l, f, t);
				}
			}
		return {
			nodes,
			lines: [...lines.values()],
			homes,
			hidden,
			hiddenBlocked,
			lost,
			blockedOutOfSight,
			closable: around && new Set([...c.only!, ...c.opened]),
		};
	}
}
