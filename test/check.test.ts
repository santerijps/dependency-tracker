import { describe, expect, test } from "bun:test";
import guide from "../docs/agent-guide.md" with { type: "text" };
import { checkWorkspaceFile, reportText } from "../src/model/check";
import { KINDS, serializeWorkspace } from "../src/model/file";
import { OPERATORS } from "../src/model/rules";
import { sampleWorkspace } from "../src/model/sample";
import type { PropertyKind } from "../src/model/types";

// The tests break copies of the sample in ways its types don't allow.
// oxlint-disable-next-line typescript/no-explicit-any
type Loose = any;

function check(change: (ws: Loose) => void) {
	const file = JSON.parse(serializeWorkspace(sampleWorkspace()));
	change(file.workspace);
	return checkWorkspaceFile(JSON.stringify(file));
}

/** Each problem as "level where: text". */
function found(change: (ws: Loose) => void): string[] {
	return check(change).problems.map(
		(p) => `${p.level} ${p.where}: ${p.text}`,
	);
}

function expectOnly(change: (ws: Loose) => void, ...parts: string[]) {
	const problems = found(change);
	expect(problems).toHaveLength(1);
	for (const part of parts) expect(problems[0]).toContain(part);
}

describe("checking a workspace file", () => {
	test("an export has no problems", () => {
		const result = check(() => {});
		expect(result.problems).toEqual([]);
		expect(reportText(result)).toEndWith("No problems found.");
	});

	test("files that can't be imported say why", () => {
		const notJson = checkWorkspaceFile("{ nope");
		expect(notJson.ws).toBeUndefined();
		expect(notJson.problems[0]?.text).toStartWith(
			"This isn’t a JSON file.",
		);
		const other = checkWorkspaceFile('{"hello":1}');
		expect(other.ws).toBeUndefined();
		expect(other.problems).toHaveLength(1);
		expect(
			checkWorkspaceFile(
				'{"format":"dependency-tracker","workspace":{"nodes":[]}}',
			).problems[0]?.text,
		).toContain("version must be 3");
		const noId = check((ws) => delete ws.nodes.web.id);
		expect(noId.ws).toBeUndefined();
		expect(noId.problems[0]?.text).toContain("Needs an id");
	});

	test("lost references", () => {
		expectOnly(
			(ws) => (ws.links["pay-card--payments"].to = "nope"),
			'error Link "pay-card--payments"',
			"left out",
		);
		expectOnly(
			(ws) => (ws.nodes.checkout.parentId = "web"),
			'error Node "checkout"',
			'relationship "contains"',
		);
		expectOnly(
			(ws) => (ws.links["payments--identity"].relationshipId = "nope"),
			'error Link "payments--identity"',
			'"depends-on"',
		);
		expectOnly((ws) => (ws.types.story.levelId = "nope"), "no level");
		expectOnly(
			(ws) => ws.views[0].levels.only.push("nope"),
			'error View "products"',
		);
		expect(found((ws) => (ws.nodes.web.typeIds = ["nope"]))[0]).toContain(
			'Its type "nope" doesn’t exist',
		);
	});

	test("an inherited object key isn't taken for a node or type", () => {
		expectOnly(
			(ws) => (ws.links["pay-card--payments"].to = "constructor"),
			"doesn’t exist",
		);
	});

	test("repeated ids and links", () => {
		expect(
			found((ws) => {
				ws.nodes = Object.values(ws.nodes);
				ws.nodes.push(ws.nodes[0]);
			})[0],
		).toContain("used more than once");
		expectOnly(
			(ws) =>
				(ws.links.again = {
					...ws.links["payments--identity"],
					id: "again",
				}),
			"warning",
			"already a link",
		);
	});

	test("invented fields", () => {
		expectOnly(
			(ws) => (ws.nodes.web.status = "done"),
			'unknown field "status"',
		);
	});

	test("values that don't fit name the options to use", () => {
		expectOnly(
			(ws) => (ws.nodes.guest.values["story-status"] = "To do"),
			"Status: Not one of the options.",
			'"to-do", "doing", "done"',
		);
		expectOnly(
			(ws) => (ws.nodes.guest.values.status = "done"),
			"isn’t a property id",
		);
		expectOnly(
			(ws) => delete ws.nodes.guest.values["story-status"],
			"warning",
			"required but empty",
		);
	});

	test("a status property that can't work", () => {
		expect(
			found((ws) => (ws.types.story.statusPropertyId = "nope")),
		).toHaveLength(1);
		expectOnly(
			(ws) => delete ws.types.story.properties[0].options[0].meaning,
			"warning",
			"no meaning",
		);
	});

	test("rules that would be dropped or never match", () => {
		const rule = (ws: Loose) => ws.links["search--inventory"].rules[0];
		const clause = (ws: Loose) => rule(ws).when.items[0];
		expectOnly((ws) => (clause(ws).propertyId = "nope"), "never matches");
		expectOnly((ws) => (clause(ws).op = "gte"), "for enum");
		expectOnly(
			(ws) => (clause(ws).operand.value = "Deployed"),
			'"not-deployed", "deployed"',
		);
		expectOnly((ws) => (rule(ws).when.items = []), "no items");
		expectOnly((ws) => (rule(ws).then = "ok"), 'Unknown "then"');
	});

	test("what can't be inside itself is left out", () => {
		expectOnly(
			(ws) =>
				(ws.links.back = {
					id: "back",
					relationshipId: "contains",
					from: "guest",
					to: "web",
				}),
			'error Link "back"',
			"Guest checkout → Web shop → Checkout → Guest checkout",
		);
	});

	test("relationships", () => {
		const rel = (patch: object) => (ws: Loose) =>
			(ws.relationships.own = {
				id: "own",
				name: "deploys after",
				backwards: "deploys before",
				blocks: true,
				line: { color: "teal", style: "solid" },
				...patch,
			});
		expect(found(rel({}))).toEqual([]);
		expectOnly(rel({ line: { color: "red", style: "solid" } }), "teal");
		expectOnly(
			rel({ toTypeIds: ["nope"] }),
			'Unknown types in "toTypeIds"',
		);
		expectOnly(rel({ backwards: "" }), "warning", "backwards");
		expectOnly(
			(ws) => (ws.relationships.contains.blocks = true),
			"built in",
		);
		expectOnly(
			(ws) => {
				rel({ toTypeIds: ["service"] })(ws);
				ws.links.x = {
					id: "x",
					relationshipId: "own",
					from: "guest",
					to: "filters",
				};
			},
			"warning",
			"only to Service",
		);
	});

	test("a home on a lower level is worth a look", () => {
		expectOnly(
			(ws) =>
				(ws.links.odd = {
					id: "odd",
					relationshipId: "contains",
					from: "guest",
					to: "search",
				}),
			"warning Links",
			"guest (Story) → search (Feature)",
		);
	});

	test("circles of links that block are warned about", () => {
		expectOnly(
			(ws) =>
				(ws.links.back = {
					id: "back",
					relationshipId: "depends-on",
					from: "identity",
					to: "payments",
				}),
			"warning Links",
			"identity → payments",
		);
	});

	test("errors come before warnings", () => {
		const problems = found((ws) => {
			delete ws.nodes.guest.values["story-status"];
			ws.links["pay-card--payments"].to = "nope";
		});
		expect(problems.map((p) => p.split(" ")[0])).toEqual([
			"error",
			"warning",
		]);
	});
});

describe("the agent guide", () => {
	const blocks = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map(
		(m) => m[1]!,
	);

	test("its example has no problems", () => {
		expect(checkWorkspaceFile(blocks[0]!).problems).toEqual([]);
	});

	test("its rules work once the properties they name exist", () => {
		const file = JSON.parse(blocks[0]!);
		const work = file.workspace.types.find((t: Loose) => t.id === "work");
		work.properties.push(
			{
				id: "service-environment",
				name: "Environment",
				kind: "enum",
				options: [{ id: "production", label: "Production" }],
			},
			{ id: "service-version", name: "Version", kind: "number" },
			{ id: "work-min-version", name: "Min version", kind: "number" },
		);
		file.workspace.links = [JSON.parse(blocks[1]!)];
		expect(checkWorkspaceFile(JSON.stringify(file)).problems).toEqual([]);
	});

	test("it lists every kind with its operators", () => {
		const rows = guide.split("\n").filter((l) => l.startsWith("|"));
		const codes = (s = "") => [...s.matchAll(/`(\w+)`/g)].map((m) => m[1]!);
		const operators = new Map<string, string[]>();
		for (const row of rows.slice(
			rows.findIndex((r) => r.startsWith("| Kind of property")) + 2,
		)) {
			const [, kinds, ops] = row.split("|");
			for (const kind of codes(kinds)) operators.set(kind, codes(ops));
		}
		expect([...operators.keys()].sort()).toEqual([...KINDS].sort());
		for (const [kind, ops] of operators)
			expect(ops).toEqual(OPERATORS[kind as PropertyKind]);
	});
});
