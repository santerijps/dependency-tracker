import { describe, expect, test } from "bun:test";
import {
	addLink,
	addNode,
	deleteNode,
	duplicateWorkspace,
	emptyWorkspace,
	updateLink,
} from "../src/model/edit";
import {
	FileError,
	parseWorkspaceFile,
	serializeWorkspace,
} from "../src/model/file";
import { homesOf, indexGraph, inside } from "../src/model/graph";
import { CONTAINS, DEPENDS_ON, RELATES_TO } from "../src/model/relationships";
import { sampleWorkspace } from "../src/model/sample";

const ws = sampleWorkspace();

describe("editing", () => {
	const contains = (of: typeof ws, id: string) => homesOf(indexGraph(of), id);

	test("adding a node inside another links them", () => {
		const [next, id] = addNode(ws, { name: "Coupons" }, "checkout");
		expect(contains(next, id)).toEqual(["checkout"]);
		expect(ws.nodes[id]).toBeUndefined();
	});

	test("deleting a node keeps what has another home", () => {
		const next = deleteNode(ws, "web");
		expect(next.nodes.web).toBeUndefined();
		expect(next.nodes.guest).toBeUndefined();
		// Pay with card is in Mobile app too.
		expect(next.nodes["pay-card"]).toBeDefined();
		expect(contains(next, "pay-card")).toEqual(["mobile"]);
		expect(next.links["pay-card--payments"]).toBeDefined();
		expect(next.links["search--inventory"]).toBeUndefined();
	});

	test("a node can have several homes, but can't be inside itself", () => {
		expect([...inside(indexGraph(ws), "web")]).toContain("pay-card");
		expect(addLink(ws, CONTAINS, "pay-card", "web")).toMatchObject({
			kind: "circle",
			circle: { ids: ["pay-card", "web", "checkout"] },
		});
		const added = addLink(ws, CONTAINS, "search", "guest");
		if (!Array.isArray(added)) throw new Error("not added");
		expect(contains(added[0], "guest")).toEqual(["checkout", "search"]);
	});

	test("links can't point at themselves or repeat", () => {
		expect(addLink(ws, DEPENDS_ON, "web", "web")).toEqual({
			kind: "self",
		});
		expect(addLink(ws, DEPENDS_ON, "pay-card", "payments")).toEqual({
			kind: "duplicate",
			linkId: "pay-card--payments",
		});
		// The other way round is another link, unless it is the same both ways.
		expect(
			Array.isArray(addLink(ws, DEPENDS_ON, "payments", "pay-card")),
		).toBe(true);
		expect(addLink(ws, RELATES_TO, "stock-badge", "filters")).toMatchObject(
			{ kind: "duplicate" },
		);
		expect(
			Array.isArray(addLink(ws, RELATES_TO, "pay-card", "payments")),
		).toBe(true);
	});

	test("refining a link clears “keep as is”", () => {
		const kept = updateLink(ws, "search--inventory", {
			roughAccepted: true,
		});
		const moved = updateLink(kept, "search--inventory", {
			from: "stock-badge",
		});
		expect(moved.links["search--inventory"]?.from).toBe("stock-badge");
		expect(moved.links["search--inventory"]?.roughAccepted).toBeUndefined();
	});

	test("a duplicate has new ids and the same shape", () => {
		const copy = duplicateWorkspace(ws, "Copy");
		expect(copy.id).not.toBe(ws.id);
		expect(Object.keys(copy.nodes)).toHaveLength(
			Object.keys(ws.nodes).length,
		);
		expect(copy.nodes.web).toBeUndefined();
		const card = Object.values(copy.nodes).find(
			(n) => n.name === "Pay with card",
		);
		const homes = contains(copy, card!.id);
		expect(homes.map((h) => copy.nodes[h]?.name)).toEqual([
			"Checkout",
			"Mobile app",
		]);
	});
});

describe("JSON files", () => {
	test("export then import gives the same workspace under a new id", () => {
		const back = parseWorkspaceFile(serializeWorkspace(ws));
		expect(back.id).not.toBe(ws.id);
		expect({ ...back, id: ws.id }).toEqual(JSON.parse(JSON.stringify(ws)));
	});

	test("an empty workspace round-trips", () => {
		const empty = emptyWorkspace("Empty");
		expect(parseWorkspaceFile(serializeWorkspace(empty)).name).toBe(
			"Empty",
		);
	});

	test("broken references are dropped, not fatal", () => {
		const file = JSON.parse(serializeWorkspace(ws));
		const { links } = file.workspace;
		links.bad = { ...links["payments--identity"], id: "bad", to: "nope" };
		links.odd = { ...links["payments--identity"], id: "odd" };
		links.odd.relationshipId = "nope";
		// Web shop contains Checkout, which would contain Web shop.
		links.loop = { ...links["web--checkout"], id: "loop" };
		Object.assign(links.loop, { from: "guest", to: "web" });
		file.workspace.types.story.levelId = "nope";
		const back = parseWorkspaceFile(JSON.stringify(file));
		expect(back.links.bad).toBeUndefined();
		expect(back.links.odd).toBeUndefined();
		expect(back.links.loop).toBeUndefined();
		expect(Object.keys(back.links)).toHaveLength(
			Object.keys(ws.links).length,
		);
		expect(back.types.story?.levelId).toBeUndefined();
	});

	test("other files are rejected with a readable reason", () => {
		expect(() => parseWorkspaceFile("not json")).toThrow(FileError);
		expect(() => parseWorkspaceFile('{"hello":1}')).toThrow(
			"This isn’t a Dependency Tracker workspace export.",
		);
	});
});
