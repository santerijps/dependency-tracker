import { expect, test } from "bun:test";
import { generate, LEVELS } from "./data";
import { CARD, layout } from "./layout";
import { type Choice, Model } from "./model";

const data = generate();
const model = new Model(data.nodes, data.links);
const types = LEVELS.flatMap(([, , t]) => t);

/** 60 random states of the menus and the cards' buttons. */
function* choices(): Generator<Choice> {
	let seed = 11;
	const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
	for (let i = 0; i < 60; i++) {
		const some = <T>(list: T[], p: number) =>
			new Set(list.filter(() => rnd() < p));
		const ids = data.nodes.map((n) => n.id);
		yield {
			levels: some(
				LEVELS.map((_, l) => l),
				0.3,
			),
			hiddenTypes: i % 2 ? some(types, 0.15) : new Set(),
			hiddenRels: new Set(),
			opened: some(ids, 0.005),
			closed: some(ids, 0.005),
		};
	}
}

test("the data has the promised size", () => {
	expect(data.nodes.length).toBe(2000);
	expect(data.links.length).toBe(4000);
	expect(
		model.links.every(
			(l) => model.byId.has(l.from) && model.byId.has(l.to),
		),
	).toBe(true);
});

test("every blocked node is shown or counted as out of sight", () => {
	for (const c of choices()) {
		const s = model.show(c);
		const shown = new Set(s.nodes.map((n) => n.id));
		const seen = [...model.blocked].filter((id) => shown.has(id)).length;
		expect(seen + s.blockedOutOfSight).toBe(model.blocked.size);
		for (const l of s.lines) {
			expect(shown.has(l.from) && shown.has(l.to)).toBe(true);
			expect(l.from).not.toBe(l.to);
		}
	}
});

test("no cards overlap, and no line passes behind a card", () => {
	for (const c of choices()) {
		const s = model.show(c);
		if (s.nodes.length > 300) continue;
		for (const kind of ["wrap", "mockup"] as const) {
			const base = layout(s, kind, 1.7, s.lines.slice(0, 50));
			const plan = layout(s, kind, 1.7, s.lines, base.channels);
			expect(plan.boxes).toEqual(base.boxes);
			const boxes = [...plan.boxes.values()];
			expect(new Set(boxes.map((b) => `${b.x}:${b.y}`)).size).toBe(
				boxes.length,
			);
			let crossed = 0;
			for (const d of plan.paths.values()) {
				let [x, y] = d.match(/-?[\d.]+/g)!.map(Number) as [
					number,
					number,
				];
				for (const [, dir, v] of d.matchAll(/([HV])(-?[\d.]+)/g)) {
					const nx = dir === "H" ? Number(v) : x;
					const ny = dir === "V" ? Number(v) : y;
					for (const b of boxes)
						if (
							Math.max(x, nx) > b.x &&
							Math.min(x, nx) < b.x + CARD.width &&
							Math.max(y, ny) > b.y &&
							Math.min(y, ny) < b.y + CARD.height
						)
							crossed++;
					[x, y] = [nx, ny];
				}
			}
			expect(crossed).toBe(0);
		}
	}
});

test("showing only one node gives all its links, and little else", () => {
	const none = {
		hiddenTypes: new Set<string>(),
		hiddenRels: new Set<string>(),
	};
	const sizes: number[] = [];
	for (const n of data.nodes) {
		const s = model.show({
			...none,
			levels: new Set(),
			opened: new Set(),
			closed: new Set(),
			only: new Set([n.id]),
		});
		sizes.push(s.nodes.length);
		const inside = model.inside(n.id);
		const expected = data.links.filter((l) =>
			l.rel === "contains"
				? l.from === n.id || l.to === n.id
				: inside.has(l.from) !== inside.has(l.to),
		);
		const drawn = new Set(s.lines.flatMap((l) => l.links.map((x) => x.id)));
		expect(drawn).toEqual(new Set(expected.map((l) => l.id)));
		expect(s.lines.every((l) => l.from === n.id || l.to === n.id)).toBe(
			true,
		);
		const shown = new Set(s.nodes.map((x) => x.id));
		expect(s.lines.every((l) => shown.has(l.from) && shown.has(l.to))).toBe(
			true,
		);
	}
	sizes.sort((a, b) => a - b);
	console.log(
		"nodes shown: median",
		sizes[1000],
		"95%",
		sizes[1900],
		"most",
		sizes[1999],
	);
});
