import { describe, expect, test } from "bun:test";
// @ts-expect-error plain JavaScript, which Node runs for the browser checks too
import { bigWorkspace } from "../scripts/big-workspace.mjs";
import {
	CARD_WIDTH,
	keptLayout,
	layout,
	type LayoutInput,
} from "../src/map/layout";
import {
	type Choice,
	close,
	drawnLines,
	open,
	reveal,
	setLevels,
	show,
	showLevel,
	type Shown,
	startChoice,
} from "../src/map/shown";
import { checkWorkspaceFile } from "../src/model/check";
import { addLink, addNode } from "../src/model/edit";
import { indexGraph, inside } from "../src/model/graph";
import { CONTAINS } from "../src/model/relationships";
import { sampleWorkspace } from "../src/model/sample";
import { evaluate } from "../src/model/status";
import { NO_LEVEL, type Workspace } from "../src/model/types";
import { layoutCards } from "../src/map/cards";

const all = (ws: Workspace): Choice => ({
	levels: { downTo: ws.levels.at(-1)?.id ?? NO_LEVEL },
	hiddenTypeIds: [],
	hiddenRelationshipIds: [],
	opened: [],
	closed: [],
	extra: [],
	lines: "auto",
});

function map(ws: Workspace) {
	const idx = indexGraph(ws);
	const ev = evaluate(ws, idx);
	return {
		ws,
		idx,
		ev,
		show: (c: Choice) => show(ws, idx, ev, c),
		reveal: (c: Choice, id: string) => reveal(ws, idx, ev, c, id),
	};
}

const ids = (s: Shown) => [...s.ids].sort();
const line = (s: Shown, from: string, to: string) =>
	s.lines.find((l) => l.from === from && l.to === to);

describe("what the sample shows", () => {
	const ws = sampleWorkspace();
	const m = map(ws);
	const start = startChoice(ws, m.idx);

	test("at first, the top level", () => {
		const s = m.show(start);
		expect(ids(s)).toEqual([
			"identity",
			"inventory",
			"mobile",
			"payments",
			"web",
		]);
		expect(s.hidden.get("web")).toBe(7);
		expect(s.hiddenBlocked.get("web")).toBe(1);
		expect(s.blockedOutOfSight).toBe(1);
		expect(s.strips).toEqual([{ levels: [1, 2], hidden: 10, blocked: 1 }]);
	});

	test("lines move up to the nearest shown homes, and say so", () => {
		const s = m.show(start);
		// Pay with card needs Payments, and is in both apps.
		expect(line(s, "web", "payments")).toMatchObject({
			moved: true,
			state: "blocked",
		});
		// Mobile app has a link of its own to Payments as well: one line for both.
		expect(line(s, "mobile", "payments")?.links).toHaveLength(2);
		expect(s.openable.has("web")).toBe(true);
	});

	test("opening and closing by hand", () => {
		const opened = open(start, "web");
		const s = m.show(opened);
		expect(s.ids.has("checkout")).toBe(true);
		expect(s.ids.has("guest")).toBe(false);
		expect(s.closable.has("web")).toBe(true);
		expect(m.show(close(opened, "web")).ids.has("checkout")).toBe(false);
	});

	test("a shared node is hidden only when all its homes are closed", () => {
		const one = close(all(ws), "checkout");
		expect(m.show(one).ids.has("guest")).toBe(false);
		expect(m.show(one).ids.has("pay-card")).toBe(true);
		expect(m.show(close(one, "mobile")).ids.has("pay-card")).toBe(false);
	});

	test("a hidden node in between gives a dashed line", () => {
		const s = m.show({
			...all(ws),
			levels: { only: ["product", "story"] },
		});
		expect(line(s, "web", "guest")).toMatchObject({
			home: true,
			moved: true,
		});
		// The second strip is for the node without a type.
		expect(s.strips).toEqual([
			{ levels: [1], hidden: 2, blocked: 0 },
			{ levels: [3], hidden: 1, blocked: 1 },
		]);
	});

	test("a type filter hides nodes, and can be told apart from closing", () => {
		const s = m.show({ ...all(ws), hiddenTypeIds: ["endpoint"] });
		expect(s.ids.has("pay-get")).toBe(false);
		expect(s.openable.has("payments")).toBe(false);
		expect(s.filtered.has("payments")).toBe(true);
	});

	test("a strip shows its first level", () => {
		const c = showLevel(ws, start, 1);
		expect(c.levels).toEqual({ downTo: "feature" });
		expect(
			showLevel(ws, setLevels(start, { only: ["story"] }), 0).levels,
		).toEqual({ only: ["product", "story"] });
	});

	test("revealing a node opens one way down to it", () => {
		const c = m.reveal(start, "guest");
		expect(c.opened.sort()).toEqual(["checkout", "web"]);
		expect(m.show(c).ids.has("guest")).toBe(true);
		// Through Mobile app, which is shown already.
		expect(m.reveal(start, "pay-card").opened).toEqual(["mobile"]);
	});

	test("every node can be revealed from every choice", () => {
		const [loose] = addNode(ws, { name: "Loose", typeIds: ["story"] });
		const lm = map(loose);
		for (const levels of [{ only: [] }, { only: ["feature"] }])
			for (const id of Object.keys(loose.nodes)) {
				const c: Choice = {
					...all(loose),
					levels,
					hiddenTypeIds: ["story", "service"],
					closed: ["web", "checkout"],
				};
				expect(lm.show(lm.reveal(c, id)).ids.has(id)).toBe(true);
				const only = { ...c, only: ["identity"] };
				expect(lm.show(lm.reveal(only, id)).ids.has(id)).toBe(true);
			}
	});

	test("a link inside a shared node draws no line between its homes", () => {
		let next = ws;
		const ids: string[] = [];
		for (const name of ["a", "b"]) {
			const [w, id] = addNode(next, { name }, "pay-card");
			next = w;
			ids.push(id);
		}
		const added = addLink(next, "depends-on", ids[0]!, ids[1]!);
		if (!Array.isArray(added)) throw new Error("not added");
		const s = map(added[0]).show(start);
		expect(line(s, "web", "mobile")).toBeUndefined();
		expect(line(s, "mobile", "web")).toBeUndefined();
	});

	test("without levels, what is inside something starts hidden", () => {
		const bare = { ...ws, levels: [] };
		const bm = map(bare);
		const c = startChoice(bare, bm.idx);
		expect(ids(bm.show(c))).toEqual(ids(m.show(start)));
	});

	test("a single node at the top is opened", () => {
		const group = addNode(ws, { name: "Group", typeIds: ["app"] });
		const top = group[1];
		let next = group[0];
		for (const id of [
			"web",
			"mobile",
			"payments",
			"inventory",
			"identity",
		]) {
			const added = addLink(next, CONTAINS, top, id);
			if (!Array.isArray(added)) throw new Error("not added");
			[next] = added;
		}
		next = { ...next, levels: [...next.levels] };
		expect(startChoice(next, indexGraph(next)).opened).toEqual([top]);
	});
});

describe("at full size", () => {
	const { ws, problems } = checkWorkspaceFile(JSON.stringify(bigWorkspace()));
	const big = map(ws!);

	/** 60 random states of the menus and the cards' buttons. */
	function* choices(): Generator<Choice> {
		let seed = 11;
		const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
		const some = (list: string[], p: number) =>
			list.filter(() => rnd() < p);
		const nodes = Object.keys(ws!.nodes);
		const levels = ws!.levels.map((l) => l.id);
		for (let i = 0; i < 60; i++)
			yield {
				levels: { only: some(levels, 0.3) },
				hiddenTypeIds: i % 2 ? some(Object.keys(ws!.types), 0.15) : [],
				hiddenRelationshipIds: [],
				opened: some(nodes, 0.005),
				closed: some(nodes, 0.005),
				extra: [],
				only: i % 5 === 4 ? some(nodes, 0.002) : undefined,
				lines: "all",
			};
	}

	test("the made-up file has no problems", () => {
		// Its links are random, so some block each other in a circle.
		expect(problems.map((p) => p.where)).toEqual(["Links"]);
		expect(Object.keys(ws!.links)).toHaveLength(4000);
	});

	test("every blocked node is shown or counted as out of sight", () => {
		for (const c of choices()) {
			const s = big.show(c);
			const seen = [...big.ev.blocked].filter((id) => s.ids.has(id));
			expect(seen.length + s.blockedOutOfSight).toBe(big.ev.blocked.size);
			if (!c.only)
				expect(
					s.strips.reduce((n, x) => n + x.hidden, 0),
				).toBeLessThanOrEqual(2000 - s.nodes.length);
			for (const l of s.lines) {
				expect(s.ids.has(l.from) && s.ids.has(l.to)).toBe(true);
				expect(l.from).not.toBe(l.to);
			}
		}
	});

	test("no cards overlap, and no line passes behind a card", () => {
		for (const c of choices()) {
			const s = big.show(c);
			if (s.nodes.length > 300) continue;
			const input: LayoutInput = {
				cards: layoutCards(
					s,
					big.idx,
					(id) => 64 + (id.length % 5) * 17,
				),
				lines: s.lines.slice(0, 50),
				strips: s.strips.map((x) => x.levels[0]!),
				aspect: 1.7,
				more: true,
			};
			const base = layout(input);
			const plan = layout({
				...input,
				lines: s.lines,
				channels: base.channels,
			});
			expect(plan.boxes).toEqual(base.boxes);
			expect(plan.boxes.size).toBe(s.nodes.length);
			const heights = new Map(input.cards.map((x) => [x.id, x.height]));
			const boxes = [...plan.boxes].map(([id, b]) => ({
				...b,
				height: heights.get(id)!,
			}));
			expect(new Set(boxes.map((b) => `${b.x}:${b.y}`)).size).toBe(
				boxes.length,
			);
			let crossed = 0;
			for (const points of plan.points.values())
				points.forEach(([nx, ny], i) => {
					const [x, y] = points[i - 1] ?? [nx, ny];
					for (const b of boxes)
						if (
							Math.max(x, nx) > b.x &&
							Math.min(x, nx) < b.x + CARD_WIDTH &&
							Math.max(y, ny) > b.y &&
							Math.min(y, ny) < b.y + b.height
						)
							crossed++;
				});
			expect(crossed).toBe(0);
			// Bands and strips follow each other without gaps or overlaps.
			plan.bands.forEach((b, i) => {
				const before = plan.bands[i - 1];
				expect(b.y).toBeCloseTo(before ? before.y + before.height : 0);
				expect(b.height).toBeGreaterThan(0);
			});
			for (const card of input.cards) {
				const band = plan.bands.find(
					(b) => b.level === card.level && b.count !== undefined,
				)!;
				const box = plan.boxes.get(card.id)!;
				expect(box.y).toBeGreaterThan(band.y);
				expect(box.y + card.height).toBeLessThan(band.y + band.height);
			}
		}
	});

	test("showing only one node gives all its links, and little else", () => {
		const isHome = (rel: string) => ws!.relationships[rel]!.hides;
		for (const id of Object.keys(ws!.nodes)) {
			const s = big.show({ ...all(ws!), only: [id] });
			const within = inside(big.idx, id);
			const expected = Object.values(ws!.links).filter((l) =>
				isHome(l.relationshipId)
					? l.from === id || l.to === id
					: within.has(l.from) !== within.has(l.to),
			);
			const drawn = new Set(
				s.lines.flatMap((l) => l.links.map((x) => x.id)),
			);
			expect(drawn).toEqual(new Set(expected.map((l) => l.id)));
			expect(s.lines.every((l) => l.from === id || l.to === id)).toBe(
				true,
			);
		}
	});

	test("when it is crowded, only the lines to homes are drawn", () => {
		const s = big.show({
			...all(ws!),
			levels: { downTo: "module" },
		});
		const lines = drawnLines(s, all(ws!));
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.every((l) => l.home)).toBe(true);
		// Nodes with more than three homes have none until they are pointed at.
		const many = [...s.homes].filter(([, h]) => h.length > 3);
		expect(lines.some((l) => many.some(([id]) => id === l.to))).toBe(false);
	});
});

describe("a kept layout", () => {
	const input: LayoutInput = {
		cards: ["a", "b"].map((id, level) => ({
			id,
			level,
			sub: 0,
			height: 64,
		})),
		lines: [{ id: "l", from: "a", to: "b", home: false }],
		strips: [],
		aspect: 1.5,
		more: false,
	};

	test("is the same plan while its input says the same", () => {
		const kept = keptLayout();
		const plan = kept(input);
		expect(plan).toEqual(layout(input));
		expect(kept(structuredClone(input))).toBe(plan);
	});

	test("follows every part of its input", () => {
		const changes: Partial<LayoutInput>[] = [
			{ cards: input.cards.map((c) => ({ ...c, height: 90 })) },
			{ cards: input.cards.map((c) => ({ ...c, sub: c.level })) },
			{ lines: [] },
			{ lines: [{ id: "l", from: "b", to: "a", home: false }] },
			{ lines: [{ id: "l", from: "a", to: "b", home: true }] },
			{ strips: [2] },
			{ aspect: 0.5 },
			{ more: true },
			{ channels: [50, 60, 70] },
		];
		for (const change of changes) {
			const kept = keptLayout();
			const before = kept(input);
			const next = { ...input, ...change };
			const after = kept(next);
			expect(after).not.toBe(before);
			expect(after).toEqual(layout(next));
		}
	});
});
