import { describe, expect, test } from "bun:test";
import { sampleWorkspace } from "../src/model/sample";
import { searchNodes } from "../src/ui/search";

const ws = sampleWorkspace();

describe("search", () => {
	test("finds hidden nodes by name, best match first", () => {
		const hits = searchNodes(ws, "pay");
		expect(hits[0]?.field).toBe("name");
		const names = hits.map((h) => ws.nodes[h.id]?.name);
		expect(names.slice(0, 2)).toEqual(["Pay with card", "Payments API"]);
		expect(names).toContain("Refund payment");
	});

	test("matches descriptions and property values", () => {
		const owner = searchNodes(ws, "stock team");
		expect(owner.map((h) => h.id)).toEqual(["inventory"]);
		expect(owner[0]?.field).toEqual({ property: "Owner" });
		const desc = searchNodes(ws, "storefront");
		expect(desc[0]).toMatchObject({ id: "web", field: "description" });
		expect(desc[0]?.text.slice(desc[0].start, desc[0].start + 10)).toBe(
			"storefront",
		);
	});

	test("matches type names, ignores case and blank queries", () => {
		expect(searchNodes(ws, "SERVICE").length).toBeGreaterThanOrEqual(3);
		expect(searchNodes(ws, "   ")).toEqual([]);
		expect(searchNodes(ws, "zzzz")).toEqual([]);
	});
});
