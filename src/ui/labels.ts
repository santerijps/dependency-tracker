export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface LabelledPath {
	id: string;
	/** A cubic Bézier, as in "M0,0 C10,0 20,50 30,50". */
	path: string;
	/** The label's width. */
	width: number;
}

export const LABEL_HEIGHT = 24;
/** Where along a link its label may sit; the middle is best. */
const SPOTS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88, 0.06, 0.94];

/** The point at `t`, from 0 to 1, along a cubic Bézier path. */
export function pointAt(path: string, t: number): { x: number; y: number } {
	const [x0, y0, x1, y1, x2, y2, x3, y3] = (
		path.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
	).map(Number) as number[];
	const at = (a = 0, b = 0, c = 0, d = 0) =>
		(1 - t) ** 3 * a +
		3 * (1 - t) ** 2 * t * b +
		3 * (1 - t) * t ** 2 * c +
		t ** 3 * d;
	return { x: at(x0, x1, x2, x3), y: at(y0, y1, y2, y3) };
}

function overlap(a: Rect, b: Rect): number {
	const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
	const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
	return w > 0 && h > 0 ? w * h : 0;
}

/**
 * How far along its link each label goes: the spot nearest the middle where it
 * covers no closed node and no other label, or else covers the least.
 */
export function placeLabels(
	links: LabelledPath[],
	nodes: Rect[],
): Map<string, number> {
	const placed: Rect[] = [];
	const spots = new Map<string, number>();
	for (const { id, path, width } of links) {
		let best: { t: number; rect: Rect; cost: number } | undefined;
		for (const t of SPOTS) {
			const p = pointAt(path, t);
			const rect = {
				x: p.x - width / 2,
				y: p.y - LABEL_HEIGHT / 2,
				width,
				height: LABEL_HEIGHT,
			};
			let cost = 0;
			for (const n of nodes) cost += overlap(rect, n);
			for (const l of placed) cost += overlap(rect, l);
			if (!best || cost < best.cost) best = { t, rect, cost };
			if (!cost) break;
		}
		if (!best) continue;
		placed.push(best.rect);
		spots.set(id, best.t);
	}
	return spots;
}
