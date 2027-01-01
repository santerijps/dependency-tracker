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
type Point = [x: number, y: number];
export interface Band {
	level: number;
	y: number;
	height: number;
	count: number;
}
export interface Plan {
	boxes: Map<string, Placed>;
	paths: Map<string, string>;
	/** The corners of each path. */
	points: Map<string, Point[]>;
	/** The middle of a line's count, where there is room for it. */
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
const GUTTER = 64;
const COLUMN = CARD.width + GUTTER;
/** Room between lines that run side by side; less when there are many. */
const LANE = 20;
const TIGHT_LANE = 8;
const LANES_HEIGHT = 120;
const MAX_LANES = 15;
/** Room for arrowheads between a card and the nearest line. */
const PAD = 22;
/** Extra room above the first cards of a level. */
const LEVEL_GAP = 44;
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
	// The number of columns that lets the whole map be shown largest.
	const sizes = [...rows.values()].map((r) => r.length);
	const widest = Math.max(1, ...sizes);
	let columns = 1;
	let best = 0;
	for (let n = 1; n <= widest; n++) {
		const lines = sizes.reduce((sum, size) => sum + Math.ceil(size / n), 0);
		const height =
			lines * (CARD.height + 2 * PAD + 5 * TIGHT_LANE) +
			sizes.length * LEVEL_GAP;
		const scale = Math.min(aspect / (n * COLUMN), 1 / height);
		if (scale > best) {
			best = scale;
			columns = n;
		}
	}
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

/** A path through the points, with rounded corners. */
function rounded(all: Point[]): string {
	const pts = all.filter(
		([x, y], i) => x !== all[i - 1]?.[0] || y !== all[i - 1]?.[1],
	);
	let d = `M${pts[0]!.join(" ")}`;
	for (let i = 1; i < pts.length - 1; i++) {
		const [px, py] = pts[i - 1]!;
		const [x, y] = pts[i]!;
		const [nx, ny] = pts[i + 1]!;
		const before = Math.abs(x - px) + Math.abs(y - py);
		const after = Math.abs(nx - x) + Math.abs(ny - y);
		const r = Math.min(8, before / 2, after / 2);
		const towards = (tx: number, ty: number) =>
			`${x + Math.sign(tx - x) * r} ${y + Math.sign(ty - y) * r}`;
		d += `L${towards(px, py)}Q${x} ${y} ${towards(nx, ny)}`;
	}
	return `${d}L${pts.at(-1)!.join(" ")}`;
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
		const out = rb >= ra ? ra + 1 : ra;
		const into = rb > ra ? rb : rb + 1;
		const ax = centre(a);
		const bx = centre(b);
		// The gutter beside the target, on the side the link comes from.
		const gutter = out === into ? undefined : ax > bx ? b.col + 1 : b.col;
		const turn = gutter === undefined ? bx : gutter * COLUMN - GUTTER / 2;
		// Lines to what a node contains share one trunk, as in a family tree.
		const trunk = line.contains ? `${line.from} ${out}` : line.id;
		return {
			line,
			a,
			b,
			ax,
			bx,
			out,
			into,
			gutter,
			turn,
			trunk,
			/** Between two nodes side by side. */
			level: ra === rb,
		};
	});
	type Route = (typeof routes)[number];

	// Trunks run nearest to their node. Then links between neighbours, the
	// shortest first, so that the longer ones pass around them.
	const spans = new Map<
		string,
		{ out: number; lo: number; hi: number; order: number }
	>();
	for (const r of routes) {
		const lo = Math.min(r.ax, r.turn);
		const hi = Math.max(r.ax, r.turn);
		const span = spans.get(r.trunk);
		if (span) {
			span.lo = Math.min(span.lo, lo);
			span.hi = Math.max(span.hi, hi);
		} else
			spans.set(r.trunk, {
				out: r.out,
				lo,
				hi,
				order: r.line.contains ? 0 : r.level ? hi - lo : 1e6 + lo - hi,
			});
	}
	const lanes = new Map(
		[...spans]
			.sort((x, y) => x[1].order - y[1].order)
			.map(([id, { out, lo, hi }]) => [id, channels[out]!.take(lo, hi)]),
	);
	const turns = new Map<string, { gutter: number; into: number }>();
	const gutterSpans = new Map<
		string,
		{ gutter: number; lo: number; hi: number }
	>();
	const gutterKey = (r: Route) => `${r.trunk} ${r.gutter}`;
	for (const r of routes) {
		if (r.gutter === undefined) continue;
		const lo = Math.min(r.out, r.into) * 100;
		const hi = Math.max(r.out, r.into) * 100;
		const span = gutterSpans.get(gutterKey(r));
		if (span) {
			span.lo = Math.min(span.lo, lo);
			span.hi = Math.max(span.hi, hi);
		} else gutterSpans.set(gutterKey(r), { gutter: r.gutter, lo, hi });
	}
	const gutterLanes = new Map<string, number>();
	for (const [key, { gutter, lo, hi }] of gutterSpans) {
		if (!gutters.has(gutter)) gutters.set(gutter, new Lanes());
		gutterLanes.set(key, gutters.get(gutter)!.take(lo, hi));
	}
	for (const r of routes)
		if (r.gutter !== undefined)
			turns.set(r.line.id, {
				gutter: gutterLanes.get(gutterKey(r))!,
				into: channels[r.into]!.take(r.turn, r.bx),
			});

	const newLevel = (i: number) =>
		i < keys.length &&
		(i === 0 ||
			Math.floor(keys[i]! / 1000) !== Math.floor(keys[i - 1]! / 1000));
	const step = (n: number) =>
		Math.max(TIGHT_LANE, Math.min(LANE, LANES_HEIGHT / Math.max(n, 1)));
	// Room for the lines of a node that is selected later.
	const spare = routed.length < shown.lines.length ? 5 * TIGHT_LANE : 0;
	const around = (i: number) => 2 * PAD + (newLevel(i) ? LEVEL_GAP : 0);
	const channelHeight = channels.map(
		(c, i) =>
			heights?.[i] ??
			around(i) +
				Math.max(i ? spare : 0, Math.max(0, c.size - 1) * step(c.size)),
	);
	/** The distance between lines; they move closer in a height that is kept. */
	const stepIn = channels.map((c, i) =>
		c.size < 2
			? LANE
			: Math.min(
					step(c.size),
					(channelHeight[i]! - around(i)) / (c.size - 1),
				),
	);
	const laneY = (channel: number, lane: number) =>
		channelY[channel]! + PAD + lane * stepIn[channel]!;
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

	// Where links leave and arrive: spread over each side of a card, in the order
	// that makes them cross least.
	const sides = new Map<string, Map<string, number>>();
	const fromSide = (r: Route) =>
		`${r.line.from} ${r.out > row(r.a) ? "bottom" : "top"}`;
	const toSide = (r: Route) =>
		`${r.line.to} ${r.into > row(r.b) ? "bottom" : "top"}`;
	const put = (
		side: string,
		id: string,
		own: number,
		other: number,
		level: boolean,
	) => {
		if (!sides.has(side)) sides.set(side, new Map());
		const far = other - own;
		// Neighbours on the outside, the nearest outermost.
		sides
			.get(side)!
			.set(id, level ? (far < 0 ? -2e6 - far : 2e6 - far) : far);
	};
	for (const r of routes) {
		put(fromSide(r), r.trunk, r.ax, r.line.contains ? r.ax : r.bx, r.level);
		put(toSide(r), r.line.id, r.bx, r.ax, r.level);
	}
	const gap = (side: string) => Math.min(36, 130 / sides.get(side)!.size);
	const offsets = new Map<string, number>();
	for (const [side, list] of sides)
		[...list]
			.sort((x, z) => x[1] - z[1])
			.forEach(([id], i) =>
				offsets.set(
					`${side} ${id}`,
					(i - (list.size - 1) / 2) * gap(side),
				),
			);

	const paths = new Map<string, string>();
	const points = new Map<string, Point[]>();
	const lengths = new Map<string, number>();
	const labels = new Map<string, Placed>();
	for (const r of routes) {
		const { id } = r.line;
		const ax = r.ax + offsets.get(`${fromSide(r)} ${r.trunk}`)!;
		// A little aside, so that it isn't taken for a line from the card across.
		const bx =
			r.bx +
			offsets.get(`${toSide(r)} ${id}`)! +
			(r.gutter === undefined ? 0 : 8);
		const ay = rowY[row(r.a)]! + (r.out > row(r.a) ? CARD.height : 0);
		const by = rowY[row(r.b)]! + (r.into > row(r.b) ? CARD.height : 0);
		const y1 = laneY(r.out, lanes.get(r.trunk)!);
		const corners: Point[] = [
			[ax, ay],
			[ax, y1],
		];
		const turn = turns.get(id);
		if (turn) {
			const among = gutters.get(r.gutter!)!.size;
			const apart = Math.min(10, (GUTTER - 16) / among);
			const gx =
				r.gutter! * COLUMN -
				GUTTER / 2 +
				(turn.gutter - (among - 1) / 2) * apart;
			const y2 = laneY(r.into, turn.into);
			corners.push([gx, y1], [gx, y2], [bx, y2]);
		} else corners.push([bx, y1]);
		corners.push([bx, by]);
		points.set(id, corners);
		paths.set(id, rounded(corners));
		lengths.set(
			id,
			corners.reduce((sum, [x, z], i) => {
				const [px, pz] = corners[i - 1] ?? [x, z];
				return sum + Math.abs(x - px) + Math.abs(z - pz);
			}, 0),
		);
		const channel = turn ? r.into : r.out;
		const toMiddle = turn ? corners[3]![0] : ax;
		if (!turn && stepIn[channel]! >= 17 && Math.abs(bx - ax) > 60)
			labels.set(id, { x: (ax + bx) / 2, y: y1 });
		else if (gap(toSide(r)) >= 36 && Math.abs(bx - toMiddle) > 0)
			labels.set(id, { x: bx, y: (by + corners.at(-2)![1]) / 2 });
		else if (gap(fromSide(r)) >= 36)
			labels.set(id, { x: ax, y: (ay + y1) / 2 });
	}

	const bands: Band[] = [];
	keys.forEach((k, i) => {
		const level = Math.floor(k / 1000);
		const end =
			channelY[i + 1]! +
			channelHeight[i + 1]! -
			(newLevel(i + 1) ? LEVEL_GAP : 0);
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
		points,
		labels,
		lengths,
		bands,
		channels: channelHeight,
		width,
		height: y,
	};
}
