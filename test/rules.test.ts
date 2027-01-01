import { describe, expect, test } from "bun:test";
import { setValue } from "../src/model/schema";
import { parseWorkspaceFile, serializeWorkspace } from "../src/model/file";
import { indexGraph } from "../src/model/graph";
import {
	applyRules,
	clauseResult,
	mapItem,
	matchingClauses,
	newClause,
	newGroup,
	newRule,
	retarget,
} from "../src/model/rules";
import { sampleWorkspace } from "../src/model/sample";
import { evaluate } from "../src/model/status";
import type { Clause, Link, Workspace } from "../src/model/types";

const LINK = "search--inventory";

function run(ws: Workspace) {
	return evaluate(ws, indexGraph(ws));
}

const on = (link: Link) => ({ link, progress: "unknown" as const });

function clause(patch: Partial<Clause>): Clause {
	return { ...newClause(), ...patch };
}

describe("link rules", () => {
	test("staging but not prod gives a warning (rule 2)", () => {
		const ws = sampleWorkspace();
		const ev = run(ws);
		expect(ev.links.get(LINK)).toBe("warning");
		expect(ev.decided.get(LINK)).toEqual({ by: "link", hit: 1 });
		expect(
			matchingClauses(
				ws,
				on(ws.links[LINK]!),
				ws.links[LINK]!.rules![1]!.when,
			),
		).toEqual([
			"Staging is Deployed",
			"API version 3.2 ≥ Min inventory API 3",
		]);
	});

	test("prod deployed is met; neither falls back to blocked", () => {
		const ws = sampleWorkspace();
		const prod = setValue(ws, "inventory", "service-prod", "deployed");
		expect(run(prod).links.get(LINK)).toBe("met");
		expect(run(prod).decided.get(LINK)).toEqual({ by: "link", hit: 0 });
		const none = setValue(
			ws,
			"inventory",
			"service-staging",
			"not-deployed",
		);
		expect(run(none).links.get(LINK)).toBe("blocked");
		expect(run(none).decided.get(LINK)).toEqual({ by: "link", hit: -1 });
		expect(run(none).blocked.has("search")).toBe(true);
	});

	test("comparing with the dependent's own value", () => {
		const ws = setValue(
			sampleWorkspace(),
			"search",
			"feature-min-inventory",
			4,
		);
		// 3.2 ≥ 4 fails, so rule 2 no longer matches.
		expect(run(ws).links.get(LINK)).toBe("blocked");
	});

	test("without rules or fallback the target's status decides", () => {
		const ws = sampleWorkspace();
		const link = {
			...ws.links[LINK]!,
			rules: undefined,
			fallback: undefined,
		};
		const plain = { ...ws, links: { ...ws.links, [LINK]: link } };
		expect(run(plain).links.get(LINK)).toBe("met");
		// A rule list with no match and no fallback also defers to status.
		const unmatched = {
			...plain,
			links: {
				...plain.links,
				[LINK]: { ...link, rules: [ws.links[LINK]!.rules![0]!] },
			},
		};
		expect(
			applyRules(
				unmatched,
				on(unmatched.links[LINK]!),
				unmatched.links[LINK]!,
			),
		).toEqual({});
		expect(run(unmatched).links.get(LINK)).toBe("met");
	});

	test("unfinished rules never match", () => {
		const ws = sampleWorkspace();
		const link = {
			...ws.links[LINK]!,
			rules: [newRule("blocked")],
			fallback: undefined,
		};
		expect(applyRules(ws, on(link), link)).toEqual({});
		expect(clauseResult(ws, link, newClause())).toBe("incomplete");
	});

	test("operators", () => {
		const ws = sampleWorkspace();
		const link = ws.links[LINK]!;
		const check = (c: Partial<Clause>) => clauseResult(ws, link, clause(c));
		expect(
			check({
				propertyId: "service-staging",
				op: "in",
				operand: { from: "value", value: ["deployed", "not-deployed"] },
			}),
		).toBe(true);
		expect(
			check({
				propertyId: "service-prod",
				op: "notIn",
				operand: { from: "value", value: ["deployed"] },
			}),
		).toBe(true);
		expect(
			check({
				propertyId: "service-owner",
				op: "contains",
				operand: { from: "value", value: "STOCK" },
			}),
		).toBe(true);
		expect(
			check({
				propertyId: "service-version",
				op: "lt",
				operand: { from: "value", value: 4 },
			}),
		).toBe(true);
		expect(
			check({
				propertyId: "service-docs",
				op: "empty",
				operand: { from: "value" },
			}),
		).toBe(true);
		expect(
			check({
				propertyId: "service-sla",
				op: "set",
				operand: { from: "value" },
			}),
		).toBe(true);
	});

	test("editing the tree", () => {
		const group = newGroup();
		const inner = newGroup("any");
		const withInner = { ...group, items: [...group.items, inner] };
		const first = group.items[0]!.id;
		const removed = mapItem(withInner, first, () => null);
		expect(removed.items.map((i) => i.id)).toEqual([inner.id]);
		const deep = mapItem(
			withInner,
			inner.items[0]!.id,
			(c) => ({ ...c, op: "set" }) as Clause,
		);
		expect((deep.items[1] as typeof inner).items[0]).toMatchObject({
			op: "set",
		});
		const re = retarget(clause({ op: "lt" }), {
			id: "p",
			name: "P",
			kind: "text",
			required: false,
			alwaysShow: false,
		});
		expect(re.op).toBe("eq");
	});

	test("rules survive export and import", () => {
		const ws = sampleWorkspace();
		const back = parseWorkspaceFile(serializeWorkspace(ws));
		expect(back.links[LINK]?.rules).toEqual(ws.links[LINK]!.rules!);
		expect(back.links[LINK]?.fallback).toBe("blocked");
	});
});
