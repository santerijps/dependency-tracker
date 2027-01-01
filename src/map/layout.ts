export interface LayoutCard {
	id: string;
	/** Rows come in the order of these; levels are apart, sub-rows are not. */
	level: number;
	/** Nodes that contain others on their own level are in a row above them. */
	sub: number;
	height: number;
	/** The node it is placed near. */
	home?: string;
}

export interface LayoutLine {
	id: string;
	from: string;
	to: string;
	home: boolean;
}

export interface LayoutInput {
	cards: LayoutCard[];
	lines: LayoutLine[];
	/** Strips for hidden levels: the first hidden level of each. */
	strips: number[];
	/** Width of the screen's room divided by its height. */
	aspect: number;
	/** Room is left for lines that are drawn later. */
	more: boolean;
	/** Keep these heights of the channels, so that selecting a node moves nothing. */
	channels?: number[];
}

export interface Placed {
	x: number;
	y: number;
}
type Point = [x: number, y: number];
export interface Band {
	level: number;
	y: number;
	height: number;
	/** How many cards it has; undefined for the strip of hidden levels. */
	count?: number;
}
export interface Plan {
	boxes: Map<string, Placed>;
	paths: Map<string, string>;
	/** The corners of each path. */
	points: Map<string, Point[]>;
	/** The middle of a line's count, where there is room for it. */
	labels: Map<string, Placed>;
	bands: Band[];
	/** Heights of the channels between the lines of cards. */
	channels: number[];
	width: number;
	height: number;
}

export const CARD_WIDTH = 200;
const GUTTER = 64;
const COLUMN = CARD_WIDTH + GUTTER;
/** Room between lines that run side by side; less when there are many. */
const LANE = 20;
const TIGHT_LANE = 8;
const LANES_HEIGHT = 120;
const MAX_LANES = 15;
/** Room for arrowheads between a card and the nearest line. */
const PAD = 22;
/** Extra room above the first cards of a level. */
const LEVEL_GAP = 44;
/** Height of the strip that stands for hidden levels. */
export const STRIP = 44;

interface Cell {
	col: number;
	row: number;
}

interface Row {
	level: number;
	sub: number;
	height: number;
}

/** Every level in the order of its nodes' homes, wrapped to suit the screen. */
function wrap(
	cards: LayoutCard[],
	aspect: number,
): { cells: Map<string, Cell>; rows: Row[] } {
	const byId = new Map(cards.map((c) => [c.id, c]));
	const kids = new Map<string, LayoutCard[]>();
	const roots: LayoutCard[] = [];
	for (const card of cards) {
		if (!card.home || !byId.has(card.home)) roots.push(card);
		else if (kids.has(card.home)) kids.get(card.home)!.push(card);
		else kids.set(card.home, [card]);
	}
	const groups = new Map<string, LayoutCard[]>();
	const todo = roots.reverse();
	const seen = new Set<string>();
	for (let card = todo.pop(); card; card = todo.pop()) {
		if (seen.has(card.id)) continue;
		seen.add(card.id);
		const key = `${card.level} ${card.sub}`;
		if (groups.has(key)) groups.get(key)!.push(card);
		else groups.set(key, [card]);
		todo.push(...(kids.get(card.id) ?? []).toReversed());
	}
	const sorted = [...groups.values()].sort(
		(a, b) => a[0]!.level - b[0]!.level || a[0]!.sub - b[0]!.sub,
	);
	// The number of columns that lets the whole map be shown largest.
	const widest = Math.max(1, ...sorted.map((g) => g.length));
	const tall = Math.max(0, ...cards.map((c) => c.height));
	const levels = new Set(sorted.map((g) => g[0]!.level)).size;
	let columns = 1;
	let best = 0;
	for (let n = 1; n <= widest; n++) {
		const lines = sorted.reduce(
			(sum, g) => sum + Math.ceil(g.length / n),
			0,
		);
		const height =
			lines * (tall + 2 * PAD + 5 * TIGHT_LANE) + levels * LEVEL_GAP;
		const scale = Math.min(aspect / (n * COLUMN), 1 / height);
		if (scale > best) {
			best = scale;
			columns = n;
		}
	}
	const cells = new Map<string, Cell>();
	const rows: Row[] = [];
	for (const group of sorted) {
		const lines = Math.ceil(group.length / columns);
		const used = Math.ceil(group.length / lines);
		const first = rows.length;
		const { level, sub } = group[0]!;
		for (let i = 0; i < lines; i++) rows.push({ level, sub, height: 0 });
		// Down first, then right: a level reads left to right like the one above it.
		group.forEach((card, i) => {
			const row = first + (i % lines);
			cells.set(card.id, {
				col: Math.floor(
					((Math.floor(i / lines) + 0.5) * columns) / used,
				),
				row,
			});
			rows[row]!.height = Math.max(rows[row]!.height, card.height);
		});
	}
	return { cells, rows };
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

/** A `layout` that gives the same plan again while nothing it depends on has changed. */
export function keptLayout(): (input: LayoutInput) => Plan {
	let last: { key: string; plan: Plan } | undefined;
	return (input) => {
		const key = JSON.stringify({
			...input,
			// The map's lines carry their links too, which don't matter here.
			lines: input.lines.map((l) => [l.id, l.from, l.to, l.home]),
		});
		if (last?.key !== key) last = { key, plan: layout(input) };
		return last.plan;
	};
}

export function layout(input: LayoutInput): Plan {
	const { cells, rows } = wrap(input.cards, input.aspect);
	const routed = input.lines.filter(
		(l) => cells.has(l.from) && cells.has(l.to) && l.from !== l.to,
	);
	const row = (c: Cell) => c.row;
	const centre = (c: Cell) => c.col * COLUMN + CARD_WIDTH / 2;

	// Links run in the channels between lines of cards and the gutters between
	// columns, so none passes behind a card. Channel i lies above row i.
	const channels = Array.from({ length: rows.length + 1 }, () => new Lanes());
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
		const trunk = line.home ? `${line.from} ${out}` : line.id;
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
				order: r.line.home ? 0 : r.level ? hi - lo : 1e6 + lo - hi,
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
		i < rows.length && rows[i]?.level !== rows[i - 1]?.level;
	/** The strip between the rows above and below channel i. */
	const stripAt = (i: number) =>
		input.strips.find(
			(s) =>
				s > (rows[i - 1]?.level ?? -1) &&
				s < (rows[i]?.level ?? Infinity),
		);
	const stripRoom = (i: number) => (stripAt(i) === undefined ? 0 : STRIP);
	const step = (n: number) =>
		Math.max(TIGHT_LANE, Math.min(LANE, LANES_HEIGHT / Math.max(n, 1)));
	// Room for the lines of a node that is selected later.
	const spare = input.more ? 5 * TIGHT_LANE : 0;
	const around = (i: number) =>
		2 * PAD + (newLevel(i) ? LEVEL_GAP : 0) + stripRoom(i);
	const channelHeight = channels.map(
		(c, i) =>
			input.channels?.[i] ??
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
	rows.forEach((r, i) => {
		channelY.push(y);
		y += channelHeight[i]!;
		rowY.push(y);
		y += r.height;
	});
	channelY.push(y);
	y += channelHeight[rows.length]!;

	const boxes = new Map<string, Placed>();
	let width = 0;
	for (const [id, c] of cells) {
		boxes.set(id, { x: c.col * COLUMN, y: rowY[row(c)]! });
		width = Math.max(width, c.col * COLUMN + CARD_WIDTH);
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
		put(fromSide(r), r.trunk, r.ax, r.line.home ? r.ax : r.bx, r.level);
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

	const heights = new Map(input.cards.map((c) => [c.id, c.height]));
	const paths = new Map<string, string>();
	const points = new Map<string, Point[]>();
	const labels = new Map<string, Placed>();
	for (const r of routes) {
		const { id } = r.line;
		const ax = r.ax + offsets.get(`${fromSide(r)} ${r.trunk}`)!;
		// A little aside, so that it isn't taken for a line from the card across.
		const bx =
			r.bx +
			offsets.get(`${toSide(r)} ${id}`)! +
			(r.gutter !== undefined ? 8 : r.line.home ? 0 : -8);
		const ay =
			rowY[row(r.a)]! +
			(r.out > row(r.a) ? heights.get(r.line.from)! : 0);
		const by =
			rowY[row(r.b)]! + (r.into > row(r.b) ? heights.get(r.line.to)! : 0);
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
		const channel = turn ? r.into : r.out;
		const toMiddle = turn ? corners[3]![0] : ax;
		const roomFrom = gap(fromSide(r)) >= 36;
		const firstIsLonger =
			Math.abs(ay - y1) > Math.abs(by - corners.at(-2)![1]);
		if (!turn && stepIn[channel]! >= 17 && Math.abs(bx - ax) > 60)
			labels.set(id, { x: (ax + bx) / 2, y: y1 });
		// On a short end it would cover the arrowhead.
		else if (!turn && roomFrom && firstIsLonger)
			labels.set(id, { x: ax, y: (ay + y1) / 2 });
		else if (gap(toSide(r)) >= 36 && Math.abs(bx - toMiddle) > 0)
			labels.set(id, { x: bx, y: (by + corners.at(-2)![1]) / 2 });
		else if (roomFrom) labels.set(id, { x: ax, y: (ay + y1) / 2 });
	}

	// The last channel has lanes below the last row, and then maybe a strip.
	const bands: Band[] = [];
	for (let i = 0; i <= rows.length; i++) {
		const strip = stripAt(i);
		const last = bands.at(-1);
		const end = channelY[i]! + channelHeight[i]!;
		if (last && (strip !== undefined || newLevel(i) || i === rows.length))
			last.height =
				end - stripRoom(i) - (newLevel(i) ? LEVEL_GAP : 0) - last.y;
		const below = () => {
			const b = bands.at(-1);
			return b ? b.y + b.height : 0;
		};
		if (strip !== undefined)
			bands.push({ level: strip, y: below(), height: STRIP });
		if (newLevel(i))
			bands.push({
				level: rows[i]!.level,
				y: below(),
				height: 0,
				count: 0,
			});
	}
	const byLevel = new Map(
		bands.flatMap((b) => (b.count === undefined ? [] : [[b.level, b]])),
	);
	for (const c of input.cards) byLevel.get(c.level)!.count!++;
	return {
		boxes,
		paths,
		points,
		labels,
		bands,
		channels: channelHeight,
		width,
		height: y,
	};
}
