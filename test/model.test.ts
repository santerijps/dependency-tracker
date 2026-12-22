import { describe, expect, test } from "bun:test";
import {
	ancestors,
	attachedEdges,
	indexGraph,
	isRough,
	revealLinks,
	visibleEdges,
	visibleNodes,
} from "../src/model/graph";
import { sampleWorkspace } from "../src/model/sample";
import { cyclicLinks, evaluate } from "../src/model/status";
import type { Workspace } from "../src/model/types";

const ws = sampleWorkspace();
const idx = indexGraph(ws);

describe("visibility", () => {
	test("only top-level nodes are visible at first", () => {
		expect(visibleNodes(idx, new Set())).toEqual([
			"web",
			"mobile",
			"payments",
			"inventory",
			"identity",
		]);
	});

	test("expanding shows children right after their parent", () => {
		const v = visibleNodes(idx, new Set(["web"]));
		expect(v.slice(0, 3)).toEqual(["web", "checkout", "search"]);
		expect(v).not.toContain("pay-card");
	});

	test("children of a collapsed node stay hidden even if the child is expanded", () => {
		expect(visibleNodes(idx, new Set(["checkout"]))).not.toContain(
			"pay-card",
		);
	});
});

describe("rolled-up edges", () => {
	test("links from hidden children roll up to the nearest visible ancestor", () => {
		const edges = visibleEdges(ws, new Set(visibleNodes(idx, new Set())));
		const webPay = edges.find((e) => e.id === "web->payments");
		expect(webPay).toEqual({
			id: "web->payments",
			from: "web",
			to: "payments",
			linkIds: ["pay-card--payments"],
			rolledUp: true,
		});
		expect(edges.find((e) => e.id === "payments->identity")?.rolledUp).toBe(
			false,
		);
	});

	test("an expanded path shows the real link", () => {
		const edges = visibleEdges(
			ws,
			new Set(visibleNodes(idx, new Set(["web", "checkout"]))),
		);
		expect(edges.find((e) => e.id === "pay-card->payments")?.rolledUp).toBe(
			false,
		);
	});

	test("links inside one collapsed node are not drawn", () => {
		const local: Workspace = {
			...ws,
			links: {
				...ws.links,
				inner: {
					id: "inner",
					from: "guest",
					to: "pay-card",
					needs: "",
				},
			},
		};
		expect(
			visibleEdges(local, new Set(visibleNodes(idx, new Set()))).some(
				(e) => e.linkIds.includes("inner"),
			),
		).toBe(false);
	});

	test("reveal expands exactly the ancestors of both ends", () => {
		expect(
			[...revealLinks(ws, new Set(), ["pay-card--payments"])].sort(),
		).toEqual(["checkout", "web"]);
	});

	test("a node's links include those of everything inside it", () => {
		const edges = visibleEdges(
			ws,
			new Set(visibleNodes(idx, new Set(["web", "checkout"]))),
		);
		expect([...attachedEdges(ws, edges, "checkout")]).toEqual([
			"pay-card->payments",
		]);
		expect(attachedEdges(ws, edges, "web").size).toBe(2);
		expect(attachedEdges(ws, edges, "guest").size).toBe(0);
	});

	test("ancestors are listed from the top", () => {
		expect(ancestors(ws, "pay-card")).toEqual(["web", "checkout"]);
	});

	test("links touching a node with children are rough", () => {
		expect(isRough(idx, { from: "search", to: "inventory" })).toBe(true);
		expect(isRough(idx, { from: "pay-card", to: "identity" })).toBe(false);
	});
});

describe("status", () => {
	const ev = evaluate(ws, idx);

	test("a link to an unfinished dependency is blocked", () => {
		expect(ev.links.get("pay-card--payments")).toBe("blocked");
		expect(ev.links.get("payments--identity")).toBe("met");
		expect(ev.blocked.has("pay-card")).toBe(true);
	});

	test("a partly done dependency blocks; a done one leaves the dependent fully workable", () => {
		const run = (status: string) => {
			const local = withValues({ guest: { "story-status": status } });
			local.links = {
				x: { id: "x", from: "search-box", to: "guest", needs: "" },
			};
			return evaluate(local, idx);
		};
		const doing = run("doing");
		expect(doing.links.get("x")).toBe("blocked");
		expect(doing.blocked.has("search-box")).toBe(true);
		expect(doing.workability.get("search-box")).toBe(0);
		expect(doing.completion.get("guest")).toBe(50);
		const done = run("done");
		expect(done.links.get("x")).toBe("met");
		expect(done.blocked.has("search-box")).toBe(false);
		expect(done.workability.get("search-box")).toBe(100);
		expect(done.readiness.get("search-box")).toEqual({ met: 1, total: 1 });
	});

	test("a dependency without status blocks while a child is partly done", () => {
		const local = withValues({
			guest: { "story-status": "doing" },
			"pay-card": { "story-status": "done" },
		});
		local.nodes.checkout = { ...local.nodes.checkout!, values: {} };
		local.links = {
			x: { id: "x", from: "mobile", to: "checkout", needs: "" },
		};
		expect(evaluate(local, idx).links.get("x")).toBe("blocked");
	});

	test("workability matches the sketch: 50%, 100%, 75%", () => {
		expect(ev.workability.get("checkout")).toBe(50);
		expect(ev.workability.get("search")).toBe(100);
		expect(ev.workability.get("web")).toBe(75);
	});

	test("a node with its own blocked requirement is 0%", () => {
		expect(ev.workability.get("mobile")).toBe(0);
	});

	test("a target with no status and no children is unknown", () => {
		const local: Workspace = {
			...ws,
			links: { x: { id: "x", from: "guest", to: "mobile", needs: "" } },
		};
		expect(evaluate(local, idx).links.get("x")).toBe("unknown");
	});

	test("a target without status takes the worst state of its children", () => {
		const local: Workspace = {
			...ws,
			links: {
				x: { id: "x", from: "mobile", to: "payments", needs: "" },
			},
		};
		local.nodes = {
			...ws.nodes,
			payments: { ...ws.nodes.payments!, values: {} },
		};
		// Endpoint children have no status, so the result is unknown rather than met.
		expect(evaluate(local, idx).links.get("x")).toBe("unknown");
	});

	/** The sample with some node values changed. */
	const withValues = (
		values: Record<string, Record<string, string>>,
	): Workspace => {
		const nodes = { ...ws.nodes };
		for (const [id, v] of Object.entries(values))
			nodes[id] = {
				...nodes[id]!,
				values: { ...nodes[id]!.values, ...v },
			};
		return { ...ws, nodes };
	};

	test("a parent marked done with unfinished children counts as partly done", () => {
		const local = withValues({
			checkout: { "feature-status": "done" },
			guest: { "story-status": "done" },
		});
		local.links = {
			...ws.links,
			x: { id: "x", from: "mobile", to: "checkout", needs: "" },
		};
		const e = evaluate(local, idx);
		expect(e.unfinished.get("checkout")).toEqual(["pay-card"]);
		expect(e.links.get("x")).toBe("blocked");
		// Its workability comes from what's left inside: Pay with card is blocked.
		expect(e.workability.get("checkout")).toBe(0);
	});

	test("unfinished work counts at every level", () => {
		// Web shop and both its features are marked done, but their stories are not.
		const local = withValues({
			web: { "app-status": "done" },
			checkout: { "feature-status": "done" },
			search: { "feature-status": "done" },
		});
		const e = evaluate(local, idx);
		expect(e.unfinished.get("checkout")).toEqual(["pay-card", "guest"]);
		expect(e.unfinished.get("web")).toEqual(["checkout", "search"]);
	});

	test("a parent is done once all its children are", () => {
		const local = withValues({
			checkout: { "feature-status": "done" },
			"pay-card": { "story-status": "done" },
			guest: { "story-status": "done" },
		});
		local.links = {
			x: { id: "x", from: "mobile", to: "checkout", needs: "" },
		};
		const e = evaluate(local, idx);
		expect(e.unfinished.has("checkout")).toBe(false);
		expect(e.links.get("x")).toBe("met");
		expect(e.workability.has("checkout")).toBe(false);
	});

	test("children with no status don't hold a done parent back", () => {
		const local = withValues({ payments: { "service-status": "done" } });
		expect(evaluate(local, idx).unfinished.has("payments")).toBe(false);
	});

	test("completion: status for leaves, the mean of children for parents", () => {
		const local = withValues({
			guest: { "story-status": "done" },
			"search-box": { "story-status": "doing" },
		});
		const e = evaluate(local, idx);
		expect(e.completion.get("guest")).toBe(100);
		expect(e.completion.get("pay-card")).toBe(0);
		expect(e.completion.get("checkout")).toBe(50);
		// Children with no status don't count: Payments API uses its own status.
		expect(e.completion.get("payments")).toBe(0);
		// A node with no status and nothing inside has no completion.
		expect(e.completion.has("mobile")).toBe(false);
	});

	test("workability: done children don't count, only the work that is left", () => {
		const e = evaluate(
			withValues({ guest: { "story-status": "done" } }),
			idx,
		);
		expect(e.workability.has("guest")).toBe(false);
		// Pay with card is all that's left, and it is blocked.
		expect(e.workability.get("checkout")).toBe(0);
		expect(e.workability.get("web")).toBe(50);
	});

	test("workability: a done node has none, even with a blocked requirement", () => {
		const e = evaluate(
			withValues({ "pay-card": { "story-status": "done" } }),
			idx,
		);
		expect(e.blocked.has("pay-card")).toBe(true);
		expect(e.workability.has("pay-card")).toBe(false);
		expect(e.workability.get("checkout")).toBe(100);
	});

	test("workability: an unfinished parent with only done children is workable itself", () => {
		const e = evaluate(
			withValues({
				checkout: { "feature-status": "in-progress" },
				"pay-card": { "story-status": "done" },
				guest: { "story-status": "done" },
			}),
			idx,
		);
		expect(e.workability.get("checkout")).toBe(100);
	});

	test("readiness counts met requirements, only where one has a status", () => {
		const link = (from: string, to: string) => ({
			id: `${from}-${to}`,
			from,
			to,
			needs: "",
		});
		const withLinks = (...links: ReturnType<typeof link>[]): Workspace => ({
			...ws,
			links: Object.fromEntries(links.map((l) => [l.id, l])),
		});
		expect(ev.readiness.get("payments")).toEqual({ met: 1, total: 1 });
		// Partly done isn't met, and Mobile app has no status, so it doesn't count.
		const mixed = withLinks(
			link("guest", "identity"),
			link("guest", "search-box"),
			link("guest", "payments"),
			link("guest", "mobile"),
		);
		expect(evaluate(mixed, idx).readiness.get("guest")).toEqual({
			met: 1,
			total: 3,
		});
		expect(
			evaluate(withLinks(link("guest", "mobile")), idx).readiness.size,
		).toBe(0);
		// Done nodes have nothing left to get ready for.
		expect(
			evaluate(withLinks(link("identity", "inventory")), idx).readiness
				.size,
		).toBe(0);
	});

	test("blocked nodes are counted in every parent above them", () => {
		expect([...ev.blockedInside].sort()).toEqual([
			["checkout", 1],
			["web", 1],
		]);
	});

	test("cycles are detected and blocked", () => {
		const local: Workspace = {
			...ws,
			links: {
				a: { id: "a", from: "identity", to: "inventory", needs: "" },
				b: { id: "b", from: "inventory", to: "identity", needs: "" },
				c: { id: "c", from: "web", to: "identity", needs: "" },
			},
		};
		expect([...cyclicLinks(local)].sort()).toEqual(["a", "b"]);
		expect(evaluate(local, idx).links.get("a")).toBe("blocked");
	});
});
