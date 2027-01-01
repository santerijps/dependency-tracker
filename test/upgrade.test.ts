import { describe, expect, test } from "bun:test";
import { checkWorkspaceFile } from "../src/model/check";
import { parseWorkspaceFile } from "../src/model/file";
import { homesOf, indexGraph, inside } from "../src/model/graph";
import { evaluate } from "../src/model/status";
import type { Workspace } from "../src/model/types";
import { type OldWorkspace, upgradeWorkspace } from "../src/model/upgrade";
import v1 from "./fixtures/v1-results.json";

/** What version 1 of the app said about these files, kept from before version 2. */
const files = Object.entries(v1);

describe("files of version 1", () => {
	for (const [name, before] of files) {
		const ws = parseWorkspaceFile(JSON.stringify(before.file));
		const ev = evaluate(ws, indexGraph(ws));

		test(`${name}: the same links and nodes are blocked`, () => {
			expect(Object.fromEntries(ev.links)).toEqual(before.links as never);
			expect([...ev.blocked].sort()).toEqual(before.blocked);
			// A status that follows the children is newer than version 1, and
			// can change the progress of every node above it.
			const idx = indexGraph(ws);
			const asBefore = Object.entries(before.progress).filter(
				([id]) => ![...inside(idx, id)].some((n) => ev.follows.has(n)),
			);
			expect(asBefore.length).toBeGreaterThan(5);
			expect(asBefore.map(([id]) => [id, ev.progress.get(id)])).toEqual(
				asBefore as never,
			);
			// More nodes have a status now, so more of those that need them show this.
			expect(Object.fromEntries(ev.readiness)).toMatchObject(
				before.ready as never,
			);
			expect(Object.fromEntries(ev.blockedInside)).toEqual(
				before.inside as never,
			);
		});

		test(`${name}: every parent is a home`, () => {
			const idx = indexGraph(ws);
			const nodes = Object.values(
				before.file.workspace.nodes,
			) as unknown as { id: string; parentId?: string }[];
			for (const n of nodes)
				expect(homesOf(idx, n.id)).toEqual(
					n.parentId ? [n.parentId] : [],
				);
		});
	}

	test("the check says that they are upgraded, and finds nothing new", () => {
		const check = checkWorkspaceFile(JSON.stringify(v1.sample.file));
		expect(check.problems).toEqual([]);
		expect(check.upgraded).toBe(true);
	});
});

describe("suggested levels", () => {
	const type = (id: string) => ({ id, name: id, properties: [] });
	const upgrade = (
		nodes: [id: string, type: string, parentId?: string][],
	): Workspace =>
		upgradeWorkspace({
			id: "x",
			name: "x",
			links: {},
			types: Object.fromEntries(
				["App", "Api", "Task", "Unused"].map((t) => [t, type(t)]),
			),
			nodes: Object.fromEntries(
				nodes.map(([id, t, parentId]) => [
					id,
					{
						id,
						name: id,
						description: "",
						typeIds: t ? [t] : [],
						parentId,
						values: {},
					},
				]),
			),
		} satisfies OldWorkspace);
	const levelName = (ws: Workspace, t: string) =>
		ws.levels.find((l) => l.id === ws.types[t]?.levelId)?.name;

	test("each type goes where most of its nodes are", () => {
		const ws = upgrade([
			["a", "App"],
			["b", "App"],
			["api", "Api"],
			["t1", "Task", "a"],
			["t2", "Task", "a"],
			["t3", "Task"],
			["bare", ""],
		]);
		expect(ws.levels.map((l) => l.name)).toEqual(["App", "Task"]);
		expect(levelName(ws, "Api")).toBe("App");
		expect(levelName(ws, "Task")).toBe("Task");
		expect(levelName(ws, "Unused")).toBeUndefined();
	});

	test("the higher level wins a tie", () => {
		const ws = upgrade([
			["a", "App"],
			["t1", "Task", "a"],
			["t2", "Task", "t1"],
		]);
		expect(ws.levels).toHaveLength(2);
		expect(levelName(ws, "Task")).toBe("Task");
	});
});
