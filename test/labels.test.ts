import { expect, test } from "bun:test";
import { placeLabels, pointAt } from "../src/ui/labels";

const line = (y: number, to = y) => `M0,${y} C100,${y} 200,${to} 300,${to}`;

test("finds points along a path, also with negative and tiny numbers", () => {
	expect(pointAt(line(10), 0)).toEqual({ x: 0, y: 10 });
	expect(pointAt(line(-10, 30), 1)).toEqual({ x: 300, y: 30 });
	expect(pointAt("M0,0 C1e-7,0 0,-2.5 0,-2.5", 1).y).toBe(-2.5);
});

test("keeps a label in the middle when nothing is there", () => {
	expect(placeLabels([{ id: "a", path: line(0), width: 60 }], [])).toEqual(
		new Map([["a", 0.5]]),
	);
});

test("moves a label off a node and off another label", () => {
	const node = { x: 110, y: -20, width: 80, height: 40 };
	const spots = placeLabels([{ id: "a", path: line(0), width: 40 }], [node]);
	const { x } = pointAt(line(0), spots.get("a")!);
	expect(x + 20 <= 110 || x - 20 >= 190).toBe(true);
	const crossing = placeLabels(
		[
			{ id: "a", path: line(0, 200), width: 60 },
			{ id: "b", path: line(200, 0), width: 60 },
		],
		[],
	);
	expect(crossing.get("b")).not.toBe(0.5);
});
