import { describe, expect, test } from "bun:test";
import {
	addLink,
	addNode,
	canMoveTo,
	deleteNode,
	duplicateWorkspace,
	emptyWorkspace,
	moveNode,
	subtree,
	updateLink,
} from "../src/model/edit";
import {
	FileError,
	parseWorkspaceFile,
	serializeWorkspace,
} from "../src/model/file";
import { sampleWorkspace } from "../src/model/sample";

const ws = sampleWorkspace();

describe("editing", () => {
	test("adding a child keeps the parent", () => {
		const [next, id] = addNode(ws, {
			name: "Coupons",
			parentId: "checkout",
		});
		expect(next.nodes[id]?.parentId).toBe("checkout");
		expect(ws.nodes[id]).toBeUndefined();
	});

	test("deleting a node removes its subtree and its links", () => {
		const next = deleteNode(ws, "web");
		expect(next.nodes.web).toBeUndefined();
		expect(next.nodes["pay-card"]).toBeUndefined();
		expect(next.links["pay-card--payments"]).toBeUndefined();
		expect(next.links["mobile--payments"]).toBeDefined();
	});

	test("a node can't move into its own subtree", () => {
		expect([...subtree(ws, "web")].sort()).toContain("pay-card");
		expect(canMoveTo(ws, "web", "pay-card")).toBe(false);
		expect(moveNode(ws, "web", "pay-card")).toBe(ws);
		expect(moveNode(ws, "guest", "search").nodes.guest?.parentId).toBe(
			"search",
		);
		expect(moveNode(ws, "guest", undefined).nodes.guest?.parentId).toBe(
			undefined,
		);
	});

	test("links can't point at themselves or repeat", () => {
		expect(addLink(ws, "web", "web")).toBe("self");
		expect(addLink(ws, "pay-card", "payments")).toBe("duplicate");
		const result = addLink(ws, "guest", "identity", "sign-in");
		expect(Array.isArray(result)).toBe(true);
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
		const parent = card?.parentId ? copy.nodes[card.parentId] : undefined;
		expect(parent?.name).toBe("Checkout");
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
		file.workspace.nodes.web.parentId = "nope";
		file.workspace.nodes.checkout.parentId = "guest"; // loop: guest is inside checkout
		file.workspace.links.bad = { id: "bad", from: "web", to: "nope" };
		const back = parseWorkspaceFile(JSON.stringify(file));
		expect(back.nodes.web?.parentId).toBeUndefined();
		expect(back.links.bad).toBeUndefined();
		expect(
			back.nodes.checkout?.parentId === undefined ||
				back.nodes.guest?.parentId === undefined,
		).toBe(true);
	});

	test("other files are rejected with a readable reason", () => {
		expect(() => parseWorkspaceFile("not json")).toThrow(FileError);
		expect(() => parseWorkspaceFile('{"hello":1}')).toThrow(
			"This isn’t a Dependency Tracker workspace export.",
		);
	});
});
