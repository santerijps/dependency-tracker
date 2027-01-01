import type { Line, Shown } from "./model";

/**
 * "mockup": children side by side under their home, those without contents in stacks.
 * "wrap": each level fills as many columns as fit the screen, in the order of their homes.
 */
export type LayoutKind = "mockup" | "wrap";

export interface Placed {
	x: number;
	y: number;
}
export interface Band {
	level: number;
	y: number;
	height: number;
	count: number;
}
export interface Plan {
	boxes: Map<string, Placed>;
	paths: Map<string, string>;
	/** Where a line's count fits beside one of its ends. */
	labels: Map<string, Placed>;
	/** Length of each line, to compare layouts. */
	lengths: Map<string, number>;
	bands: Band[];
	/** Heights of the channels between the lines of cards. */
	channels: number[];
	width: number;
	height: number;
}

export const CARD = { width: 168, height: 64 };
const GUTTER = 44;
const COLUMN = CARD.width + GUTTER;
const LANE = 5;
const MAX_LANES = 14;
const STACK = 6;

interface Cell {
	col: number;
	line: number;
	level: number;
}

function order(shown: Shown): {
	roots: string[];
	kids: Map<string, string[]>;
} {
	const roots: string[] = [];
	const kids = new Map<string, string[]>();
	for (const n of shown.nodes) {
		const home = shown.homes.get(n.id)?.[0];
		if (!home) roots.push(n.id);
		else if (kids.has(home)) kids.get(home)!.push(n.id);
		else kids.set(home, [n.id]);
	}
	return { roots, kids };
}

function mockup(shown: Shown, levelOf: Map<string, number>): Map<string, Cell> {
	const { roots, kids } = order(shown);
	const cells = new Map<string, Cell>();
	let next = 0;
	const place = (ids: string[]) => {
		const leaves = new Map<number, string[]>();
		for (const id of ids) {
			const inside = kids.get(id);
			const level = levelOf.get(id)!;
			if (!inside) {
				leaves.set(level, [...(leaves.get(level) ?? []), id]);
				continue;
			}
			const first = next;
			place(inside);
			cells.set(id, {
				col: Math.floor((first + next - 1) / 2),
				line: 0,
				level,
			});
		}
		for (const [level, list] of leaves)
			for (let i = 0; i < list.length; i += STACK) {
				list.slice(i, i + STACK).forEach((id, line) =>
					cells.set(id, { col: next, line, level }),
				);
				next++;
			}
	};
	place(roots);
	return cells;
}

function wrap(
	shown: Shown,
	levelOf: Map<string, number>,
	aspect: number,
): Map<string, Cell> {
	const { roots, kids } = order(shown);
	const rows = new Map<number, string[]>();
	const visit = (id: string) => {
		const level = levelOf.get(id)!;
		if (rows.has(level)) rows.get(level)!.push(id);
		else rows.set(level, [id]);
		for (const kid of kids.get(id) ?? []) visit(kid);
	};
	roots.forEach(visit);
	// A line of cards takes about 110 px with the links below it.
	const widest = Math.max(0, ...[...rows.values()].map((r) => r.length));
	const columns = Math.max(
		Math.min(aspect < 1 ? 3 : 6, widest),
		Math.ceil(Math.sqrt((shown.nodes.length * aspect * 110) / COLUMN)),
	);
	const cells = new Map<string, Cell>();
	for (const [level, ids] of rows) {
		const lines = Math.ceil(ids.length / columns);
		const used = Math.ceil(ids.length / lines);
		// Down first, then right: a level reads left to right like the one above it.
		ids.forEach((id, i) => {
			const slot = Math.floor(i / lines);
			cells.set(id, {
				col: Math.floor(((slot + 0.5) * columns) / used),
				line: i % lines,
				level,
			});
		});
	}
	return cells;
}

/** Gives each span the first lane where it overlaps nothing; the last lane takes the rest. */
class Lanes {
	private ends: [number, number][][] = [];
	take(a: number, b: number): number {
		const lo = Math.min(a, b) - 6;
		const hi = Math.max(a, b) + 6;
		for (let i = 0; i < MAX_LANES; i++) {
			const lane = (this.ends[i] ??= []);
			if (
				i === MAX_LANES - 1 ||
				lane.every(([x, y]) => hi < x || lo > y)
			) {
				lane.push([lo, hi]);
				return i;
			}
		}
		return 0;
	}
	get size(): number {
		return this.ends.length;
	}
}

export function layout(
	shown: Shown,
	kind: LayoutKind,
	aspect: number,
	routed: Line[],
	/** Keep these heights, so that selecting a node moves nothing. */
	heights?: number[],
): Plan {
	const levelOf = new Map(shown.nodes.map((n) => [n.id, n.level]));
	const cells =
		kind === "mockup"
			? mockup(shown, levelOf)
			: wrap(shown, levelOf, aspect);

	// Every line of cards, top to bottom, with a channel for links under it.
	const keys = [
		...new Set([...cells.values()].map((c) => c.level * 1000 + c.line)),
	].sort((a, b) => a - b);
	const rowOf = new Map(keys.map((k, i) => [k, i]));
	const row = (c: Cell) => rowOf.get(c.level * 1000 + c.line)!;
	const centre = (c: Cell) => c.col * COLUMN + CARD.width / 2;

	// Links run in the channels between lines of cards and the gutters between
	// columns, so none passes behind a card. Channel i lies above row i.
	const channels = Array.from({ length: keys.length + 1 }, () => new Lanes());
	const gutters = new Map<number, Lanes>();
	const routes = routed.map((line) => {
		const a = cells.get(line.from)!;
		const b = cells.get(line.to)!;
		const ra = row(a);
		const rb = row(b);
		const down = rb > ra;
		const out = down ? ra + 1 : rb === ra ? ra + 1 : ra;
		const into = down ? rb : rb + 1;
		const ax = centre(a);
		const bx = centre(b);
		if (out === into)
			return { line, out, into, lane: channels[out]!.take(ax, bx) };
		// The gutter beside the target, on the side the link comes from.
		const gutter = ax < bx ? b.col : ax > bx ? b.col + 1 : b.col;
		const gx = gutter * COLUMN - GUTTER / 2;
		if (!gutters.has(gutter)) gutters.set(gutter, new Lanes());
		return {
			line,
			out,
			into,
			gutter,
			lane: channels[out]!.take(ax, gx),
			lane2: channels[into]!.take(gx, bx),
			glane: gutters.get(gutter)!.take(out * 100, into * 100),
		};
	});

	const channelHeight = channels.map(
		(c, i) => heights?.[i] ?? 20 + Math.max(c.size, 4) * LANE,
	);
	/** Lanes that don't fit in a kept height start again from the top. */
	const laneY = (channel: number, lane: number) =>
		channelY[channel]! +
		10 +
		((lane * LANE) % (channelHeight[channel]! - 15));
	const rowY: number[] = [];
	const channelY: number[] = [];
	let y = 0;
	keys.forEach((_, i) => {
		channelY.push(y);
		y += channelHeight[i]!;
		rowY.push(y);
		y += CARD.height;
	});
	channelY.push(y);
	y += channelHeight[keys.length]!;

	const boxes = new Map<string, Placed>();
	let width = 0;
	for (const [id, c] of cells) {
		boxes.set(id, { x: c.col * COLUMN, y: rowY[row(c)]! });
		width = Math.max(width, c.col * COLUMN + CARD.width);
	}
	const paths = new Map<string, string>();
	const lengths = new Map<string, number>();
	// Links leave and arrive spread over a card, in the order of their other ends.
	const ends = new Map<string, { id: string; x: number }[]>();
	for (const { line } of routes)
		for (const [at, other] of [
			[line.from, line.to],
			[line.to, line.from],
		] as const) {
			const end = { id: line.id, x: centre(cells.get(other)!) };
			if (ends.has(at)) ends.get(at)!.push(end);
			else ends.set(at, [end]);
		}
	const offsets = new Map<string, number>();
	const gap = (id: string) => Math.min(44, 110 / ends.get(id)!.length);
	for (const [at, list] of ends)
		list.sort((a, b) => a.x - b.x).forEach((end, i) =>
			offsets.set(
				`${at} ${end.id}`,
				(i - (list.length - 1) / 2) * gap(at),
			),
		);
	const labels = new Map<string, Placed>();
	for (const r of routes) {
		const a = cells.get(r.line.from)!;
		const b = cells.get(r.line.to)!;
		const ax = centre(a) + offsets.get(`${r.line.from} ${r.line.id}`)!;
		// A little aside, so that it isn't taken for a line from the card across.
		const bx =
			centre(b) +
			offsets.get(`${r.line.to} ${r.line.id}`)! +
			(r.gutter === undefined ? 0 : 7);
		const ay = rowY[row(a)]! + (r.out > row(a) ? CARD.height : 0);
		const by = rowY[row(b)]! + (r.into > row(b) ? CARD.height : 0);
		const y1 = laneY(r.out, r.lane);
		let d = `M${ax} ${ay}V${y1}`;
		let length = Math.abs(ay - y1);
		if (r.gutter === undefined) {
			d += `H${bx}V${by}`;
			length += Math.abs(ax - bx) + Math.abs(by - y1);
		} else {
			const gx = r.gutter * COLUMN - GUTTER + 5 + ((r.glane! * 5) % 35);
			const y2 = laneY(r.into, r.lane2!);
			d += `H${gx}V${y2}H${bx}V${by}`;
			length +=
				Math.abs(ax - gx) +
				Math.abs(y2 - y1) +
				Math.abs(gx - bx) +
				Math.abs(by - y2);
		}
		const atFrom = gap(r.line.from) > gap(r.line.to);
		if (Math.max(gap(r.line.from), gap(r.line.to)) >= 36) {
			const below = atFrom ? r.out > row(a) : r.into > row(b);
			labels.set(r.line.id, {
				x: (atFrom ? ax : bx) + 6,
				y: (atFrom ? ay : by) + (below ? 17 : -9),
			});
		}
		paths.set(r.line.id, d);
		lengths.set(r.line.id, length);
	}

	const bands: Band[] = [];
	keys.forEach((k, i) => {
		const level = Math.floor(k / 1000);
		const end = (channelY[i + 1] ?? y) + channelHeight[i + 1]! / 2;
		const last = bands[bands.length - 1];
		if (last?.level === level) last.height = end - last.y;
		else {
			const start = last ? last.y + last.height : 0;
			bands.push({ level, y: start, height: end - start, count: 0 });
		}
	});
	for (const n of shown.nodes)
		bands.find((b) => b.level === n.level)!.count++;
	return {
		boxes,
		paths,
		labels,
		lengths,
		bands,
		channels: channelHeight,
		width,
		height: y,
	};
}
