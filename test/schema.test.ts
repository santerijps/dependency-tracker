import { describe, expect, test } from "bun:test";
import { addNode, emptyWorkspace } from "../src/model/edit";
import {
	addProperty,
	addType,
	deleteType,
	moveProperty,
	nodeIssues,
	parseInput,
	relabelStatus,
	removeProperty,
	removeNodeType,
	setValue,
	updateProperty,
	updateType,
	validate,
} from "../src/model/schema";
import { indexGraph } from "../src/model/graph";
import { evaluate } from "../src/model/status";
import type { PropertyDef, Workspace } from "../src/model/types";

function prop(patch: Partial<PropertyDef>): PropertyDef {
	return {
		id: "p",
		name: "P",
		kind: "text",
		required: false,
		alwaysShow: false,
		...patch,
	};
}

/** A "Service" type with a required number 0–100 and a status dropdown. */
function serviceWorkspace(): {
	ws: Workspace;
	typeId: string;
	sla: string;
	status: string;
	node: string;
} {
	const [ws0, typeId] = addType(emptyWorkspace("W"), "Service");
	const [ws1, sla] = addProperty(ws0, typeId, "number");
	const ws2 = updateProperty(ws1, typeId, sla, {
		name: "SLA (%)",
		required: true,
		min: 0,
		max: 100,
	});
	const [ws3, status] = addProperty(ws2, typeId, "enum");
	const ws4 = updateType(ws3, typeId, { statusPropertyId: status });
	const [ws, node] = addNode(ws4, { name: "Payments", typeIds: [typeId] });
	return { ws, typeId, sla, status, node };
}

describe("validation", () => {
	test("numbers respect min and max", () => {
		const p = prop({ kind: "number", min: 0, max: 100 });
		expect(validate(p, 50)).toBeUndefined();
		expect(validate(p, 120)).toBe("Must be between 0 and 100.");
		expect(validate(p, "x")).toBe("Must be a number.");
	});

	test("required values must be set", () => {
		const p = prop({ required: true });
		expect(validate(p, undefined)).toBe("Required.");
		expect(validate(p, "")).toBe("Required.");
		expect(validate({ ...p, required: false }, undefined)).toBeUndefined();
	});

	test("dates, URLs and options", () => {
		expect(validate(prop({ kind: "date" }), "2027-02-30")).toBeDefined();
		expect(validate(prop({ kind: "date" }), "2027-02-28")).toBeUndefined();
		expect(
			validate(prop({ kind: "url" }), "docs.example.com"),
		).toBeDefined();
		expect(
			validate(prop({ kind: "url" }), "https://docs.example.com"),
		).toBeUndefined();
		const e = prop({ kind: "enum", options: [{ id: "a", label: "A" }] });
		expect(validate(e, "a")).toBeUndefined();
		expect(validate(e, "b")).toBe("Not one of the options.");
		const m = { ...e, kind: "multiEnum" as const };
		expect(validate(m, ["a"])).toBeUndefined();
		expect(validate(m, ["a", "b"])).toBeDefined();
	});

	test("parsing typed input", () => {
		const n = prop({ kind: "number" });
		expect(parseInput(n, "3,5")).toEqual({ value: 3.5 });
		expect(parseInput(n, "abc")).toEqual({ error: "Must be a number." });
		expect(parseInput(n, " ")).toEqual({ value: undefined });
		const j = prop({ kind: "jsonSchema" });
		expect(parseInput(j, '{"type":"string"}')).toEqual({
			value: { type: "string" },
		});
		expect("error" in parseInput(j, "{")).toBe(true);
	});
});

describe("types", () => {
	test("a Service node is flagged until its required value fits", () => {
		const { ws, sla, node } = serviceWorkspace();
		const n = ws.nodes[node]!;
		expect(nodeIssues(ws, n)).toEqual({ [sla]: "Required." });
		const bad = setValue(ws, node, sla, 120);
		expect(nodeIssues(bad, bad.nodes[node]!)[sla]).toBe(
			"Must be between 0 and 100.",
		);
		const good = setValue(ws, node, sla, 99.5);
		expect(nodeIssues(good, good.nodes[node]!)).toEqual({});
	});

	test("changing a kind keeps values and flags them", () => {
		const { ws, typeId, sla, node } = serviceWorkspace();
		const set = setValue(ws, node, sla, 50);
		const asDate = updateProperty(set, typeId, sla, { kind: "date" });
		expect(asDate.nodes[node]?.values[sla]).toBe(50);
		expect(nodeIssues(asDate, asDate.nodes[node]!)[sla]).toBe(
			"Must be a date.",
		);
		const back = updateProperty(asDate, typeId, sla, { kind: "number" });
		expect(nodeIssues(back, back.nodes[node]!)).toEqual({});
	});

	test("removing a property removes its values", () => {
		const { ws, typeId, sla, node } = serviceWorkspace();
		const next = removeProperty(setValue(ws, node, sla, 50), typeId, sla);
		expect(next.types[typeId]?.properties.some((p) => p.id === sla)).toBe(
			false,
		);
		expect(sla in next.nodes[node]!.values).toBe(false);
	});

	test("only a dropdown can be the status", () => {
		const { ws, typeId, sla, status } = serviceWorkspace();
		expect(
			updateType(ws, typeId, { statusPropertyId: sla }).types[typeId]
				?.statusPropertyId,
		).toBeUndefined();
		const changed = updateProperty(ws, typeId, status, { kind: "text" });
		expect(changed.types[typeId]?.statusPropertyId).toBeUndefined();
	});

	test("status options drive blocking", () => {
		const { ws, typeId, status, node } = serviceWorkspace();
		const opts = ws.types[typeId]!.properties.find(
			(p) => p.id === status,
		)!.options!;
		let next = updateProperty(ws, typeId, status, {
			options: [
				{ ...opts[0]!, meaning: "notDone" },
				{ ...opts[1]!, meaning: "done" },
			],
		});
		const [withApp, app] = addNode(next, { name: "App" });
		next = withApp;
		next = {
			...next,
			links: {
				l: {
					id: "l",
					relationshipId: "depends-on",
					from: app,
					to: node,
					note: "",
				},
			},
		};
		const blocked = setValue(next, node, status, opts[0]!.id);
		expect(evaluate(blocked, indexGraph(blocked)).blocked.has(app)).toBe(
			true,
		);
		const done = setValue(next, node, status, opts[1]!.id);
		expect(evaluate(done, indexGraph(done)).blocked.has(app)).toBe(false);
	});

	test("a status option's meaning follows its name until one is picked", () => {
		const added = { id: "o", label: "Option 3" };
		expect(relabelStatus(added, "Done").meaning).toBe("done");
		expect(relabelStatus(added, "In-progress").meaning).toBe("partial");
		expect(relabelStatus(added, "Not started").meaning).toBe("notDone");
		expect(relabelStatus(added, "Shipped").meaning).toBeUndefined();
		const done = relabelStatus(added, "Done");
		expect(relabelStatus(done, "To do").meaning).toBe("notDone");
		expect(relabelStatus(done, "Released").meaning).toBe("done");
		const picked = { ...added, meaning: "partial" as const };
		expect(relabelStatus(picked, "Done").meaning).toBe("partial");
	});

	test("options named before the dropdown became the status get a meaning", () => {
		const { ws, typeId, status } = serviceWorkspace();
		const off = updateType(ws, typeId, { statusPropertyId: undefined });
		const named = updateProperty(off, typeId, status, {
			options: [
				{ id: "a", label: "To do" },
				{ id: "b", label: "Done" },
				{ id: "c", label: "Done", meaning: "partial" },
			],
		});
		const on = updateType(named, typeId, { statusPropertyId: status });
		expect(
			on.types[typeId]!.properties.find(
				(p) => p.id === status,
			)!.options!.map((o) => o.meaning),
		).toEqual(["notDone", "done", "partial"]);
	});

	test("a new dropdown that becomes the status gets the usual options", () => {
		const { ws, typeId } = serviceWorkspace();
		const [added, id] = addProperty(ws, typeId);
		const dropdown = updateProperty(added, typeId, id, { kind: "enum" });
		const options = (w: typeof ws) =>
			w.types[typeId]!.properties.find((p) => p.id === id)!.options!;
		const before = options(dropdown);
		const on = updateType(dropdown, typeId, { statusPropertyId: id });
		expect(options(on).map((o) => [o.label, o.meaning])).toEqual([
			["Not started", "notDone"],
			["In progress", "partial"],
			["Done", "done"],
		]);
		// Values that were set already still fit.
		expect(options(on)[0]!.id).toBe(before[0]!.id);

		const named = updateProperty(dropdown, typeId, id, {
			options: [before[0]!, { ...before[1]!, label: "Live" }],
		});
		const kept = updateType(named, typeId, { statusPropertyId: id });
		expect(options(kept).map((o) => o.label)).toEqual(["Option 1", "Live"]);
	});

	test("reordering, retyping and deleting", () => {
		const { ws, typeId, sla, status, node } = serviceWorkspace();
		const moved = moveProperty(ws, typeId, status, -1);
		expect(moved.types[typeId]?.properties.map((p) => p.id)).toEqual([
			status,
			sla,
		]);
		expect(moveProperty(ws, typeId, sla, -1)).toBe(ws);
		const base = removeNodeType(setValue(ws, node, sla, 5), node, typeId);
		expect(base.nodes[node]?.values).toEqual({});
		const gone = deleteType(setValue(ws, node, sla, 5), typeId);
		expect(gone.types[typeId]).toBeUndefined();
		expect(gone.nodes[node]).toMatchObject({ typeIds: [], values: {} });
	});
});
