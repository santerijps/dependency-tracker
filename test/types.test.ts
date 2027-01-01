import { describe, expect, test } from "bun:test";
import { checkWorkspaceFile } from "../src/model/check";
import { addNode, emptyWorkspace } from "../src/model/edit";
import { parseWorkspaceFile, serializeWorkspace } from "../src/model/file";
import { indexGraph } from "../src/model/graph";
import { applyRules } from "../src/model/rules";
import {
	addNodeType,
	addTypeToAll,
	defaultTypeIds,
	deleteType,
	nodeIssues,
	propertyLabels,
	putNodeTypeFirst,
	removeNodeType,
	setValue,
	updateType,
} from "../src/model/schema";
import { evaluate, statusOption } from "../src/model/status";
import type { NodeType, Workspace } from "../src/model/types";
import { type OldWorkspace, upgradeWorkspace } from "../src/model/upgrade";

/** A type with a status and an owner. Its property ids start with `prefix`. */
function statusType(id: string, name: string, prefix = `${id}-`): NodeType {
	return {
		id,
		name,
		statusPropertyId: `${prefix}status`,
		properties: [
			{
				id: `${prefix}status`,
				name: "Status",
				kind: "enum",
				required: false,
				alwaysShow: true,
				options: [
					{ id: "todo", label: "To do", meaning: "notDone" },
					{ id: "done", label: "Done", meaning: "done" },
				],
			},
			{
				id: `${prefix}owner`,
				name: "Owner",
				kind: "text",
				required: false,
				alwaysShow: true,
			},
		],
	};
}

/** "Tracked" is a default type; "Service" isn't. */
function workspace(typeIds: string[]): { ws: Workspace; node: string } {
	const empty: Workspace = {
		...emptyWorkspace("W"),
		types: {
			tracked: { ...statusType("tracked", "Tracked"), addToNew: true },
			service: statusType("service", "Service"),
			note: { id: "note", name: "Note", properties: [] },
		},
	};
	const [ws, node] = addNode(empty, { name: "Payments", typeIds });
	return { ws, node };
}

describe("a node with several types", () => {
	test("adding a type keeps values and goes before the default types", () => {
		const { ws, node } = workspace(["tracked"]);
		const set = setValue(ws, node, "tracked-owner", "Ada");
		const both = addNodeType(set, node, "service");
		expect(both.nodes[node]).toMatchObject({
			typeIds: ["service", "tracked"],
			values: { "tracked-owner": "Ada" },
		});
		const three = addNodeType(both, node, "note");
		expect(three.nodes[node]?.typeIds).toEqual([
			"service",
			"note",
			"tracked",
		]);
		expect(addNodeType(three, node, "note")).toBe(three);
	});

	test("a default type added later goes last", () => {
		const { ws, node } = workspace(["service"]);
		expect(addNodeType(ws, node, "tracked").nodes[node]?.typeIds).toEqual([
			"service",
			"tracked",
		]);
	});

	test("the first type with a status decides, even when it is not set", () => {
		const { ws, node } = workspace(["note", "service", "tracked"]);
		const set = setValue(ws, node, "tracked-status", "done");
		expect(statusOption(set, set.nodes[node]!)).toBeUndefined();
		expect(evaluate(set, indexGraph(set)).progress.get(node)).toBe(
			"unknown",
		);
		const first = putNodeTypeFirst(set, node, "tracked");
		expect(first.nodes[node]?.typeIds).toEqual([
			"tracked",
			"note",
			"service",
		]);
		expect(evaluate(first, indexGraph(first)).progress.get(node)).toBe(
			"met",
		);
	});

	test("removing or deleting a type clears only its own values", () => {
		const { ws, node } = workspace(["service", "tracked"]);
		const set = setValue(
			setValue(ws, node, "service-owner", "Ada"),
			node,
			"tracked-owner",
			"Bo",
		);
		const left = {
			typeIds: ["tracked"],
			values: { "tracked-owner": "Bo" },
		};
		const removed = removeNodeType(set, node, "service");
		expect(removed.nodes[node]).toMatchObject(left);
		expect(removed.nodes[node]?.values).toEqual(left.values);
		const deleted = deleteType(set, "service");
		expect(deleted.nodes[node]?.values).toEqual(left.values);
		expect(deleted.types.service).toBeUndefined();
	});

	test("values of every type are validated", () => {
		const { ws, node } = workspace(["service", "tracked"]);
		const bad = setValue(ws, node, "tracked-status", "nope");
		expect(Object.keys(nodeIssues(bad, bad.nodes[node]!))).toEqual([
			"tracked-status",
		]);
	});

	test("properties with the same name are told apart", () => {
		const both = workspace(["service", "tracked"]);
		const labels = propertyLabels(both.ws, both.ws.nodes[both.node]);
		expect(labels.get("tracked-owner")).toBe("Tracked: Owner");
		const one = workspace(["service"]);
		expect(
			propertyLabels(one.ws, one.ws.nodes[one.node]).get("service-owner"),
		).toBe("Owner");
	});
});

describe("default types", () => {
	test("can be turned on and off, and added to every node", () => {
		const { ws, node } = workspace(["service"]);
		expect(defaultTypeIds(ws)).toEqual(["tracked"]);
		const two = updateType(ws, "note", { addToNew: true });
		expect(defaultTypeIds(two)).toEqual(["tracked", "note"]);
		expect(two.nodes).toBe(ws.nodes);
		expect(addTypeToAll(two, "tracked").nodes[node]?.typeIds).toEqual([
			"service",
			"tracked",
		]);
	});

	test("adding a type that every node has changes nothing", () => {
		const { ws } = workspace(["service", "tracked"]);
		const once = addTypeToAll(ws, "tracked");
		expect(addTypeToAll(once, "tracked")).toBe(once);
		expect(addTypeToAll(ws, "no such type")).toBe(ws);
	});

	test("survive an export and import", () => {
		const { ws, node } = workspace(["service", "tracked"]);
		const text = serializeWorkspace(ws);
		const next = parseWorkspaceFile(text);
		expect(defaultTypeIds(next)).toEqual(["tracked"]);
		expect(next.nodes[node]?.typeIds).toEqual(["service", "tracked"]);
		expect(checkWorkspaceFile(text).problems).toEqual([]);
	});
});

/** Version 1: one type per node, and two types that share their property ids. */
function versionOne() {
	return {
		format: "dependency-tracker",
		version: 1,
		workspace: {
			id: "w",
			name: "Old",
			types: {
				a: statusType("a", "A", ""),
				b: statusType("b", "B", ""),
			},
			nodes: {
				x: {
					id: "x",
					name: "X",
					description: "",
					typeId: "a",
					values: { status: "todo", owner: "Ada" },
				},
				y: {
					id: "y",
					name: "Y",
					description: "",
					typeId: "b",
					values: { status: "done", owner: "Ada" },
				},
				z: { id: "z", name: "Z", description: "", values: {} },
			},
			links: {
				l: {
					id: "l",
					from: "x",
					to: "y",
					needs: "",
					rules: [
						{
							id: "r",
							then: "warning" as const,
							when: {
								kind: "group" as const,
								id: "g",
								match: "all" as const,
								items: [
									{
										kind: "clause" as const,
										id: "c1",
										propertyId: "status",
										op: "eq" as const,
										operand: {
											from: "value" as const,
											value: "done",
										},
									},
									{
										kind: "clause" as const,
										id: "c2",
										propertyId: "owner",
										op: "eq" as const,
										operand: {
											from: "dependent" as const,
											propertyId: "owner",
										},
									},
								],
							},
						},
					],
				},
			},
		},
	};
}

describe("workspaces from before", () => {
	const expectUpgraded = (ws: Workspace) => {
		expect(ws.nodes.x).toMatchObject({
			typeIds: ["a"],
			values: { status: "todo", owner: "Ada" },
		});
		expect(ws.nodes.x).not.toHaveProperty("typeId");
		expect(ws.nodes.y).toMatchObject({
			typeIds: ["b"],
			values: { "b-status": "done", "b-owner": "Ada" },
		});
		expect(ws.nodes.z?.typeIds).toEqual([]);
		expect(ws.types.b?.statusPropertyId).toBe("b-status");
		expect(statusOption(ws, ws.nodes.y!)?.label).toBe("Done");
		expect(
			applyRules(
				ws,
				{ link: ws.links.l!, progress: "done" },
				ws.links.l!,
			),
		).toEqual({
			outcome: "warning",
			hit: 0,
		});
	};

	test("saved ones get lists of types and property ids of their own", () => {
		const ws = upgradeWorkspace(
			versionOne().workspace as unknown as OldWorkspace,
		);
		expectUpgraded(ws);
	});

	test("version 1 files import, with a warning about shared ids", () => {
		const { ws, problems } = checkWorkspaceFile(
			JSON.stringify(versionOne()),
		);
		expectUpgraded(ws!);
		expect(problems.map((p) => p.level)).toEqual(["warning", "warning"]);
		expect(problems[0]?.text).toContain(
			'Type "a" has a property with this id too',
		);
	});
});

describe("checking the types of a node", () => {
	// oxlint-disable-next-line typescript/no-explicit-any
	const problems = (change: (node: any) => void) => {
		const file = versionOne();
		file.version = 2;
		change(file.workspace.nodes.x);
		return checkWorkspaceFile(JSON.stringify(file))
			.problems.filter((p) => p.where === 'Node "x"')
			.map((p) => `${p.level} ${p.text}`);
	};

	test("a missing type, a repeated one and a list that isn't one", () => {
		const types = (typeIds: unknown) => (node: { typeId?: string }) => {
			delete node.typeId;
			Object.assign(node, { typeIds });
		};
		expect(problems(types(["a"]))).toEqual([]);
		expect(problems(types(["a", "nope"]))).toEqual([
			'error Its type "nope" doesn’t exist, so its values would be hidden.',
		]);
		expect(problems(types(["a", "a"]))).toEqual([
			"warning Has the same type more than once.",
		]);
		expect(problems(types("a"))[0]).toContain("must be a list");
		expect(problems((n) => (n.typeIds = ["a"]))[0]).toContain("Has both");
	});

	test("types on one node that share a property id", () => {
		const found = problems((n) => {
			delete n.typeId;
			n.typeIds = ["a", "b"];
		});
		expect(found).toHaveLength(2);
		expect(found[0]).toContain('the id "status"');
	});
});
