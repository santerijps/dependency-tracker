import { describe, expect, test } from "bun:test";
import { addLink, emptyWorkspace } from "../src/model/edit";
import { goesWith, indexGraph, isRough, wayTo } from "../src/model/graph";
import {
	CONTAINS,
	DEPENDS_ON,
	addRelationship,
	updateRelationship,
} from "../src/model/relationships";
import { sampleWorkspace } from "../src/model/sample";
import {
	blockers,
	cyclicLinks,
	evaluate as run,
	partsOf,
} from "../src/model/status";
import type { Link, Workspace } from "../src/model/types";

const ws = sampleWorkspace();
const idx = indexGraph(ws);
const evaluate = (w: Workspace) => run(w, indexGraph(w));

const dep = (id: string, from: string, to: string): Link => ({
	id,
	relationshipId: DEPENDS_ON,
	from,
	to,
	note: "",
});
/** The sample's homes, with only these dependencies, and one home each. */
const withLinks = (w: Workspace, ...links: Link[]): Workspace => ({
	...w,
	links: Object.fromEntries(
		[
			...Object.values(w.links).filter(
				(l) => l.relationshipId === CONTAINS && l.from !== "mobile",
			),
			...links,
		].map((l) => [l.id, l]),
	),
});

describe("homes", () => {
	test("one way down to a node, from the top", () => {
		expect(wayTo(idx, "pay-card")).toEqual(["web", "checkout"]);
		expect(wayTo(idx, "web")).toEqual([]);
	});

	test("links touching a node with contents are rough", () => {
		expect(isRough(idx, { from: "search", to: "inventory" })).toBe(true);
		expect(isRough(idx, { from: "pay-card", to: "identity" })).toBe(false);
	});

	test("what goes with a node, and what stays", () => {
		const { gone, kept } = goesWith(idx, "checkout");
		expect([...gone].sort()).toEqual(["checkout", "guest"]);
		expect([...kept]).toEqual(["pay-card"]);
	});
});

describe("status", () => {
	const ev = evaluate(ws);

	test("a link to an unfinished dependency is blocked", () => {
		expect(ev.links.get("pay-card--payments")).toBe("blocked");
		expect(ev.links.get("payments--identity")).toBe("met");
		expect(ev.blocked.has("pay-card")).toBe(true);
	});

	test("a partly done dependency blocks; a done one leaves the dependent fully workable", () => {
		const run = (status: string) => {
			const local = withValues({ guest: { "story-status": status } });
			local.links = withLinks(ws, dep("x", "search-box", "guest")).links;
			return evaluate(local);
		};
		const doing = run("doing");
		expect(doing.links.get("x")).toBe("blocked");
		expect(doing.blocked.has("search-box")).toBe(true);
		expect(doing.workability.get("search-box")).toBe(0);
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
		local.links = withLinks(ws, dep("x", "mobile", "checkout")).links;
		expect(evaluate(local).links.get("x")).toBe("blocked");
	});

	test("workability is the share of unfinished bottom nodes that can be worked on", () => {
		expect(ev.workability.get("checkout")).toBe(50);
		expect(ev.workability.get("search")).toBe(100);
		// Four of its five stories.
		expect(ev.workability.get("web")).toBe(80);
	});

	test("a bottom node is stuck when every way down to it passes a blocked node", () => {
		const blocked = withLinks(ws, dep("x", "checkout", "payments"));
		expect(evaluate(blocked).workability.get("web")).toBe(60);
		// Guest checkout is now in Product search as well, which isn't blocked.
		const both = addLink(blocked, CONTAINS, "search", "guest");
		if (!Array.isArray(both)) throw new Error("not added");
		expect(evaluate(both[0]).workability.get("web")).toBe(80);
	});

	test("a shared node counts once", () => {
		const both = addLink(ws, CONTAINS, "search", "guest");
		if (!Array.isArray(both)) throw new Error("not added");
		const local = {
			...both[0],
			nodes: {
				...ws.nodes,
				guest: {
					...ws.nodes.guest!,
					values: { "story-status": "done" },
				},
			},
		};
		// Of five stories one is done and one is in progress.
		const count = { started: 1, total: 5 };
		expect(evaluate(local).completion.get("web")).toEqual({
			done: 1,
			...count,
		});
		expect(ev.completion.get("web")).toEqual({ done: 0, ...count });
	});

	test("a node with its own blocked requirement is 0%", () => {
		expect(ev.workability.get("mobile")).toBe(0);
	});

	test("a target with no status and no children is unknown", () => {
		const local = withLinks(ws, dep("x", "guest", "mobile"));
		expect(evaluate(local).links.get("x")).toBe("unknown");
	});

	test("a target without status takes the worst state of its children", () => {
		const local = withLinks(ws, dep("x", "mobile", "payments"));
		local.nodes = {
			...ws.nodes,
			payments: { ...ws.nodes.payments!, values: {} },
		};
		// Endpoint children have no status, so the result is unknown rather than met.
		expect(evaluate(local).links.get("x")).toBe("unknown");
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
		local.links = withLinks(
			ws,
			ws.links["pay-card--payments"]!,
			dep("x", "mobile", "checkout"),
		).links;
		const e = evaluate(local);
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
		const e = evaluate(local);
		expect(e.unfinished.get("checkout")).toEqual(["pay-card", "guest"]);
		expect(e.unfinished.get("web")).toEqual(["checkout", "search"]);
	});

	test("a parent is done once all its children are", () => {
		const local = withValues({
			checkout: { "feature-status": "done" },
			"pay-card": { "story-status": "done" },
			guest: { "story-status": "done" },
		});
		local.links = withLinks(ws, dep("x", "mobile", "checkout")).links;
		const e = evaluate(local);
		expect(e.unfinished.has("checkout")).toBe(false);
		expect(e.links.get("x")).toBe("met");
		expect(e.workability.has("checkout")).toBe(false);
	});

	test("children with no status don't hold a done parent back", () => {
		const local = withValues({ payments: { "service-status": "done" } });
		expect(evaluate(local).unfinished.has("payments")).toBe(false);
	});

	test("completion: only what is done counts as done, the rest as started", () => {
		const both = evaluate(
			withValues({
				guest: { "story-status": "doing" },
				"pay-card": { "story-status": "doing" },
			}),
		);
		expect(both.completion.get("checkout")).toEqual({
			done: 0,
			started: 2,
			total: 2,
		});
		const one = evaluate(withValues({ guest: { "story-status": "done" } }));
		expect(one.completion.get("checkout")).toMatchObject({
			done: 1,
			total: 2,
		});
		// A node's own status is no share of anything, nor are children without one.
		expect(one.completion.has("guest")).toBe(false);
		expect(one.completion.has("payments")).toBe(false);
	});

	test("the parts of a node: each once, and why one is blocked", () => {
		const parts = (w: Workspace, id: string) => {
			const idx = indexGraph(w);
			const e = run(w, idx);
			return partsOf(w, idx, e, id).map((p) => ({
				...p,
				why: blockers(w, idx, e, id, p.id),
			}));
		};
		const now = parts(ws, "web");
		expect(now).toHaveLength(5);
		expect(now.find((p) => p.id === "pay-card")).toEqual({
			id: "pay-card",
			meaning: "notDone",
			blocked: true,
			why: { waitsFor: ["payments"], within: [] },
		});
		expect(now.find((p) => p.id === "guest")?.blocked).toBe(false);
		// Checkout itself waits, so all that is in it does.
		const within = parts(
			withLinks(ws, dep("x", "checkout", "payments")),
			"web",
		);
		expect(within.find((p) => p.id === "guest")).toMatchObject({
			blocked: true,
			why: { waitsFor: [], within: ["checkout"] },
		});
		// Whether the node itself is blocked is another matter.
		expect(
			parts(
				withLinks(
					ws,
					dep("x", "checkout", "payments"),
					dep("y", "pay-card", "payments"),
				),
				"checkout",
			)
				.filter((p) => p.blocked)
				.map((p) => p.id),
		).toEqual(["pay-card"]);
		// What is done isn't blocked any more.
		const done = parts(
			withValues({ "pay-card": { "story-status": "done" } }),
			"web",
		);
		expect(done.some((p) => p.blocked)).toBe(false);
	});

	test("workability: done children don't count, only the work that is left", () => {
		const e = evaluate(withValues({ guest: { "story-status": "done" } }));
		expect(e.workability.has("guest")).toBe(false);
		// Pay with card is all that's left, and it is blocked.
		expect(e.workability.get("checkout")).toBe(0);
		expect(e.workability.get("web")).toBe(75);
	});

	test("workability: a done node has none, even with a blocked requirement", () => {
		const e = evaluate(
			withValues({ "pay-card": { "story-status": "done" } }),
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
		);
		expect(e.workability.get("checkout")).toBe(100);
	});

	test("readiness counts met requirements, only where one has a status", () => {
		const link = (from: string, to: string) =>
			dep(`${from}-${to}`, from, to);
		expect(ev.readiness.get("payments")).toEqual({ met: 1, total: 1 });
		// Partly done isn't met, and Mobile app has no status, so it doesn't count.
		const mixed = withLinks(
			ws,
			link("guest", "identity"),
			link("guest", "search-box"),
			link("guest", "payments"),
			link("guest", "mobile"),
		);
		expect(evaluate(mixed).readiness.get("guest")).toEqual({
			met: 1,
			total: 3,
		});
		expect(
			evaluate(withLinks(ws, link("guest", "mobile"))).readiness.size,
		).toBe(0);
		// Done nodes have nothing left to get ready for.
		expect(
			evaluate(withLinks(ws, link("identity", "inventory"))).readiness
				.size,
		).toBe(0);
	});

	test("blocked nodes are counted in every node they are inside", () => {
		expect([...ev.blockedInside].sort()).toEqual([
			["checkout", 1],
			["mobile", 1],
			["web", 1],
		]);
	});

	test("circles are found and blocked", () => {
		const local = withLinks(
			ws,
			dep("a", "identity", "inventory"),
			dep("b", "inventory", "identity"),
			dep("c", "web", "identity"),
		);
		expect([...cyclicLinks(local)].sort()).toEqual(["a", "b"]);
		const e = evaluate(local);
		expect(e.links.get("a")).toBe("blocked");
		expect(e.decided.get("a")).toEqual({ by: "circle" });
	});
});

describe("the user's own relationships", () => {
	const [base, deploys] = addRelationship(ws, "deploys after");
	const made = updateRelationship(base, deploys, {
		blocks: true,
		fallback: "blocked",
		rules: ["service-prod", "service-staging"].map((propertyId, i) => ({
			id: propertyId,
			then: i ? "warning" : "met",
			when: {
				kind: "group",
				id: `${propertyId}-when`,
				match: "all",
				items: [
					{
						kind: "clause",
						id: `${propertyId}-is`,
						propertyId,
						op: "eq",
						operand: { from: "value", value: "deployed" },
					},
				],
			},
		})),
	});
	if (!("nodes" in made)) throw new Error("refused");
	const after = (to: string, patch: Partial<Link> = {}) => {
		const x = { ...dep("x", "filters", to), relationshipId: deploys };
		const e = evaluate(withLinks(made, { ...x, ...patch }));
		return [e.links.get("x"), e.decided.get("x")];
	};

	test("its rules decide: in production, in staging, or neither", () => {
		const by = "relationship";
		expect(after("identity")).toEqual(["met", { by, hit: 0 }]);
		expect(after("inventory")).toEqual(["warning", { by, hit: 1 }]);
		// A story has no such property: it counts as empty.
		expect(after("guest")).toEqual(["blocked", { by, hit: -1 }]);
	});

	test("a link's own rules come first, with progress as a condition", () => {
		const rules = [
			{
				id: "r",
				then: "met" as const,
				when: {
					kind: "group" as const,
					id: "g",
					match: "all" as const,
					items: [
						{
							kind: "progress" as const,
							id: "p",
							is: ["partial" as const, "done" as const],
						},
					],
				},
			},
		];
		expect(after("search-box", { rules })).toEqual([
			"met",
			{ by: "link", hit: 0 },
		]);
		// No rule matches and there is no fallback: progress decides.
		expect(after("guest", { rules })).toEqual([
			"blocked",
			{ by: "progress" },
		]);
	});

	test("a switch that would close a circle is refused", () => {
		const [w, rel] = addRelationship(ws, "holds");
		const local = {
			...w,
			links: {
				...w.links,
				back: { ...dep("back", "guest", "web"), relationshipId: rel },
			},
		};
		expect(updateRelationship(local, rel, { hides: true })).toEqual({
			ids: expect.arrayContaining(["web", "checkout", "guest"]),
			what: "a node would be inside itself",
		});
		expect(
			"nodes" in updateRelationship(local, rel, { blocks: true }),
		).toBe(true);
	});

	test("allowed types are checked for new links", () => {
		const next = updateRelationship(made, deploys, {
			toTypeIds: ["service"],
		});
		if (!("nodes" in next)) throw new Error("refused");
		expect(addLink(next, deploys, "guest", "filters")).toEqual({
			kind: "types",
			why: "only to Service",
		});
		expect(Array.isArray(addLink(next, deploys, "guest", "identity"))).toBe(
			true,
		);
	});

	test("the built-in switches are fixed", () => {
		const same = updateRelationship(emptyWorkspace("x"), CONTAINS, {
			blocks: true,
			name: "holds",
		});
		expect(same).toMatchObject({
			relationships: { contains: { name: "holds", blocks: false } },
		});
	});
});
