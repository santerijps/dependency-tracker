import { type PLink, type PNode, RELATIONSHIPS } from "./data";

/** What is shown, and how: everything the menus and the cards' buttons change. */
export interface Choice {
	levels: ReadonlySet<number>;
	hiddenTypes: ReadonlySet<string>;
	hiddenRels: ReadonlySet<string>;
	opened: ReadonlySet<string>;
	closed: ReadonlySet<string>;
}

export interface Line {
	id: string;
	rel: string;
	from: string;
	to: string;
	links: PLink[];
	/** An end has moved up from a hidden node. */
	moved: boolean;
	blocked: boolean;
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
}

const unique = <T>(list: T[]): T[] =>
	list.length > 1 ? [...new Set(list)] : list;

export class Model {
	readonly byId: Map<string, PNode>;
	readonly homes = new Map<string, string[]>();
	readonly kids = new Map<string, string[]>();
	readonly blocked = new Set<string>();

	constructor(
		readonly nodes: PNode[],
		readonly links: PLink[],
	) {
		this.byId = new Map(nodes.map((n) => [n.id, n]));
		const rels = new Map(RELATIONSHIPS.map((r) => [r.id, r]));
		for (const l of links) {
			const rel = rels.get(l.rel);
			if (rel?.hides) {
				this.homes.set(l.to, [...(this.homes.get(l.to) ?? []), l.from]);
				this.kids.set(l.from, [...(this.kids.get(l.from) ?? []), l.to]);
			}
			if (this.blocks(l)) this.blocked.add(l.from);
		}
	}

	blocks(l: PLink): boolean {
		return (
			!!RELATIONSHIPS.find((r) => r.id === l.rel)?.blocks &&
			!this.byId.get(l.to)!.done
		);
	}

	/** The node and everything inside it, each once. */
	inside(id: string): Set<string> {
		const out = new Set([id]);
		for (const at of out)
			for (const kid of this.kids.get(at) ?? []) out.add(kid);
		return out;
	}

	show(c: Choice): Shown {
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
		const nodes = this.nodes.filter(
			(n) =>
				!c.hiddenTypes.has(n.type) &&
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
		const lost = new Map<string, number>();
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
				for (const t of to) {
					if (f === t) continue;
					const id = `${l.rel}:${f}:${t}`;
					let line = lines.get(id);
					if (!line) {
						line = {
							id,
							rel: l.rel,
							from: f,
							to: t,
							links: [],
							moved: false,
							blocked: false,
						};
						lines.set(id, line);
					}
					line.links.push(l);
					if (f !== l.from || t !== l.to) line.moved = true;
					if (this.blocks(l)) line.blocked = true;
				}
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
		};
	}
}
