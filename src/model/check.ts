import {
	FileError,
	KINDS,
	MEANINGS,
	OUTCOMES,
	readWorkspaceFile,
} from "./file";
import { OP_LABEL, OPERATORS, takesOperand } from "./rules";
import { hasOptions, isEmpty, nodeProperties, validate } from "./schema";
import { cyclicLinks } from "./status";
import type {
	Operator,
	PropertyDef,
	PropertyValue,
	RequiresLink,
	Workspace,
} from "./types";
import { uniquePropertyIds } from "./upgrade";

export interface Problem {
	/** error: something is lost or wrong. warning: allowed, but worth a look. */
	level: "error" | "warning";
	/** The part of the file, e.g. `Node "checkout"`. */
	where: string;
	/** What is wrong and what it leads to, in words. */
	text: string;
}

export interface FileCheck {
	/** What an import would give; undefined when the file can't be imported. */
	ws?: Workspace;
	/** Errors first, otherwise in file order. */
	problems: Problem[];
}

type Obj = Record<string, unknown>;
type Report = (level: Problem["level"], where: string, text: string) => void;

const FIELDS = {
	file: ["format", "version", "workspace"],
	workspace: ["id", "name", "nodes", "links", "types"],
	type: ["id", "name", "properties", "statusPropertyId", "addToNew"],
	property: [
		"id",
		"name",
		"kind",
		"required",
		"alwaysShow",
		"options",
		"min",
		"max",
	],
	option: ["id", "label", "meaning"],
	node: ["id", "name", "description", "typeIds", "parentId", "values"],
	link: ["id", "from", "to", "needs", "roughAccepted", "rules", "fallback"],
	rule: ["id", "when", "then"],
	group: ["kind", "id", "match", "items"],
	clause: ["kind", "id", "propertyId", "op", "operand"],
};

function isObj(v: unknown): v is Obj {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function list(items: Iterable<unknown>): string {
	return [...items].map((x) => JSON.stringify(x)).join(", ");
}

/** A list, or an object keyed by id: both are read the same way. */
function entries(v: unknown): unknown[] {
	if (Array.isArray(v)) return v;
	return isObj(v) ? Object.values(v) : [];
}

function label(kind: string, item: Obj, i: number): string {
	return typeof item.id === "string"
		? `${kind} ${JSON.stringify(item.id)}`
		: `${kind} ${i + 1}`;
}

function unknownFields(
	report: Report,
	where: string,
	item: Obj,
	known: string[],
): void {
	const extra = Object.keys(item).filter((k) => !known.includes(k));
	if (extra.length)
		report(
			"error",
			where,
			`Has unknown ${extra.length === 1 ? "field" : "fields"} ${list(extra)}, which would be ignored. Allowed: ${known.join(", ")}.`,
		);
}

/** Fields the import would silently replace when they have the wrong type. */
function wrongType(
	report: Report,
	where: string,
	item: Obj,
	type: "string" | "number" | "boolean",
	names: string[],
): void {
	for (const name of names)
		if (item[name] !== undefined && typeof item[name] !== type)
			report(
				"error",
				where,
				`"${name}" must be a ${type}; it would be ignored.`,
			);
}

/** Reports items that aren't objects and repeated ids; returns the objects. */
function readItems(
	report: Report,
	kind: string,
	v: unknown,
	prefix = "",
): { item: Obj; where: string }[] {
	const seen = new Set<string>();
	const out: { item: Obj; where: string }[] = [];
	entries(v).forEach((item, i) => {
		if (!isObj(item)) {
			report(
				"error",
				`${prefix}${kind} ${i + 1}`,
				"Must be an object; it would be left out.",
			);
			return;
		}
		const where = prefix + label(kind, item, i);
		if (typeof item.id !== "string" || !item.id)
			report("error", where, "Needs an id: a text that isn’t empty.");
		else if (seen.has(item.id))
			report(
				"error",
				where,
				"This id is used more than once; ids must be unique.",
			);
		else seen.add(item.id);
		out.push({ item, where });
	});
	return out;
}

function checkTypes(report: Report, types: unknown): void {
	/** Property id → the first type with it. */
	const owners = new Map<unknown, string>();
	for (const { item: type, where } of readItems(report, "Type", types)) {
		unknownFields(report, where, type, FIELDS.type);
		wrongType(report, where, type, "boolean", ["addToNew"]);
		if (typeof type.name !== "string")
			report("error", where, "Needs a name.");
		if (type.properties !== undefined && !Array.isArray(type.properties))
			report(
				"error",
				where,
				'"properties" must be a list; it would be ignored.',
			);
		const props = readItems(
			report,
			"property",
			Array.isArray(type.properties) ? type.properties : [],
			`${where}, `,
		);
		for (const { item: prop, where: at } of props)
			checkProperty(report, prop, at, prop.id === type.statusPropertyId);
		for (const { item: prop, where: at } of props) {
			const owner = owners.get(prop.id);
			if (owner && owner !== where)
				report(
					"warning",
					at,
					`${owner} has a property with this id too, so this one would get a new id. Its values and rules are kept.`,
				);
			else if (typeof prop.id === "string") owners.set(prop.id, where);
		}
		const status = type.statusPropertyId;
		if (status === undefined || status === null) continue;
		const prop = props.find((p) => p.item.id === status)?.item;
		if (!prop)
			report(
				"error",
				where,
				`statusPropertyId ${JSON.stringify(status)} isn’t one of its properties, so its nodes would have no status.`,
			);
		else if (prop.kind !== "enum")
			report("error", where, "The status property must be an enum.");
	}
}

function checkProperty(
	report: Report,
	prop: Obj,
	where: string,
	isStatus: boolean,
): void {
	unknownFields(report, where, prop, FIELDS.property);
	wrongType(report, where, prop, "boolean", ["required", "alwaysShow"]);
	wrongType(report, where, prop, "number", ["min", "max"]);
	if (typeof prop.name !== "string") report("error", where, "Needs a name.");
	const kind = KINDS.find((k) => k === prop.kind);
	if (!kind) {
		report(
			"error",
			where,
			`Unknown kind ${JSON.stringify(prop.kind)}. Allowed: ${KINDS.join(", ")}.`,
		);
		return;
	}
	if (!hasOptions(kind)) return;
	if (!Array.isArray(prop.options) || prop.options.length === 0) {
		report("error", where, `A property of kind ${kind} needs options.`);
		return;
	}
	for (const { item: option, where: at } of readItems(
		report,
		"option",
		prop.options,
		`${where}, `,
	)) {
		unknownFields(report, at, option, FIELDS.option);
		if (typeof option.label !== "string")
			report("error", at, "Needs a label.");
		if (option.meaning === undefined || option.meaning === null) {
			if (isStatus)
				report(
					"warning",
					at,
					`This status has no meaning (${MEANINGS.join(", ")}), so it counts as unknown.`,
				);
		} else if (!MEANINGS.some((m) => m === option.meaning))
			report(
				"error",
				at,
				`Unknown meaning ${JSON.stringify(option.meaning)}. Allowed: ${MEANINGS.join(", ")}.`,
			);
	}
}

/** Why a value doesn't fit, naming the ids to use when there are options. */
function valueProblem(
	prop: PropertyDef,
	value: PropertyValue,
): string | undefined {
	const problem = validate(prop, value);
	if (!problem) return undefined;
	const allowed = hasOptions(prop.kind)
		? ` Use option ids: ${list((prop.options ?? []).map((o) => o.id))}.`
		: "";
	return `${problem}${allowed}`;
}

function checkNodes(
	report: Report,
	nodes: { item: Obj; where: string }[],
	ws: Workspace,
): void {
	const ids = new Set(nodes.map((n) => n.item.id));
	for (const { item: node, where } of nodes) {
		if (typeof node.id !== "string") continue;
		const { parentId } = node;
		if (typeof parentId === "string") {
			if (parentId === node.id)
				report("error", where, "Is its own parent.");
			else if (!ids.has(parentId))
				report(
					"error",
					where,
					`Its parent ${JSON.stringify(parentId)} doesn’t exist, so it would move to the top level.`,
				);
			else if (ws.nodes[node.id]?.parentId === undefined)
				report(
					"error",
					where,
					"Its parents form a loop, so it would move to the top level.",
				);
		}
		const listed: unknown[] = Array.isArray(node.typeIds)
			? node.typeIds
			: [node.typeId].filter((id) => id !== undefined && id !== null);
		const missing = listed.filter(
			(id) => typeof id !== "string" || !Object.hasOwn(ws.types, id),
		);
		for (const id of missing)
			report(
				"error",
				where,
				`Its type ${JSON.stringify(id)} doesn’t exist, so its values would be hidden.`,
			);
		if (new Set(listed).size < listed.length)
			report("warning", where, "Has the same type more than once.");
		const values = isObj(node.values) ? node.values : {};
		const props = propertiesOf(ws, node.id);
		const shared = new Set(
			props.map((p) => p.id).filter((id, i, all) => all.indexOf(id) < i),
		);
		for (const id of shared)
			report(
				"error",
				where,
				`Several of its types have a property with the id ${JSON.stringify(id)}, so only the first of them would get the value. Give each property its own id.`,
			);
		for (const [key, value] of Object.entries(values)) {
			const prop = props.find((p) => p.id === key);
			if (!prop) {
				// It may belong to a missing type, which is already reported.
				if (missing.length) continue;
				report(
					"error",
					where,
					listed.length
						? `${JSON.stringify(key)} isn’t a property id of its types, so the value would be hidden. Use: ${list(props.map((p) => p.id))}.`
						: `Has the value ${JSON.stringify(key)} but no type, so it would be hidden.`,
				);
				continue;
			}
			if (isEmpty(value as PropertyValue)) continue;
			const problem = valueProblem(prop, value as PropertyValue);
			if (problem) report("error", where, `${prop.name}: ${problem}`);
		}
		for (const prop of props)
			if (
				prop.required &&
				isEmpty(values[prop.id] as PropertyValue | undefined)
			)
				report("warning", where, `${prop.name} is required but empty.`);
	}
}

function checkLinks(
	report: Report,
	links: { item: Obj; where: string }[],
	ws: Workspace,
): void {
	const pairs = new Set<string>();
	for (const { item: link, where } of links) {
		const { from, to } = link;
		if (typeof from !== "string" || typeof to !== "string") {
			report("error", where, 'Needs "from" and "to", each a node id.');
			continue;
		}
		const missing = [from, to].filter((id) => !Object.hasOwn(ws.nodes, id));
		if (missing.length) {
			report(
				"error",
				where,
				`${list(new Set(missing))} doesn’t exist, so the link would be left out.`,
			);
			continue;
		}
		if (from === to) {
			report(
				"error",
				where,
				"Links a node to itself; it would be left out.",
			);
			continue;
		}
		const pair = JSON.stringify([from, to]);
		if (pairs.has(pair))
			report(
				"warning",
				where,
				`There is already a link from ${list([from])} to ${list([to])}.`,
			);
		pairs.add(pair);
		if (link.rules !== undefined && !Array.isArray(link.rules))
			report(
				"error",
				where,
				'"rules" must be a list; it would be ignored.',
			);
		checkOutcome(report, where, "fallback", link.fallback);
		const ends = { id: "", from, to, needs: "" };
		readItems(
			report,
			"rule",
			Array.isArray(link.rules) ? link.rules : [],
			`${where}, `,
		).forEach(({ item: rule, where: at }) => {
			unknownFields(report, at, rule, FIELDS.rule);
			if (rule.then === undefined)
				report("error", at, `Needs "then": ${OUTCOMES.join(", ")}.`);
			checkOutcome(report, at, "then", rule.then);
			if (!isObj(rule.when) || rule.when.kind !== "group")
				report(
					"error",
					at,
					'"when" must be a group; the rule would be left out.',
				);
			else checkGroup(report, at, rule.when, ws, ends, 0);
		});
	}
	const cyclic = [...cyclicLinks(ws)].flatMap((id) => ws.links[id] ?? []);
	if (cyclic.length)
		report(
			"warning",
			"Links",
			`These require each other in a circle, so they always count as blocked: ${cyclic
				.slice(0, 20)
				.map((l) => `${l.from} → ${l.to}`)
				.join(", ")}${cyclic.length > 20 ? ", …" : ""}.`,
		);
}

function checkOutcome(
	report: Report,
	where: string,
	field: string,
	value: unknown,
): void {
	if (value !== undefined && !OUTCOMES.some((o) => o === value))
		report(
			"error",
			where,
			`Unknown "${field}" ${JSON.stringify(value)}. Allowed: ${OUTCOMES.join(", ")}.`,
		);
}

/** Matches the depth at which the import stops reading. */
const MAX_DEPTH = 8;

function checkGroup(
	report: Report,
	where: string,
	group: Obj,
	ws: Workspace,
	link: RequiresLink,
	depth: number,
): void {
	unknownFields(report, where, group, FIELDS.group);
	if (typeof group.id !== "string")
		report("error", where, "Every group needs an id.");
	if (depth > MAX_DEPTH) {
		report(
			"error",
			where,
			"Groups are nested too deeply; the inner ones would be left out.",
		);
		return;
	}
	if (group.match !== "all" && group.match !== "any")
		report("error", where, 'A group’s "match" must be "all" or "any".');
	if (!Array.isArray(group.items) || group.items.length === 0) {
		report(
			"error",
			where,
			"A group has no items, so the rule never matches.",
		);
		return;
	}
	for (const item of group.items) {
		if (isObj(item) && item.kind === "group")
			checkGroup(report, where, item, ws, link, depth + 1);
		else if (isObj(item) && item.kind === "clause")
			checkClause(report, where, item, ws, link);
		else
			report(
				"error",
				where,
				'Every item in a group must have the kind "clause" or "group"; others would be left out.',
			);
	}
}

function propertiesOf(ws: Workspace, nodeId: string): PropertyDef[] {
	return nodeProperties(ws, ws.nodes[nodeId]);
}

function checkClause(
	report: Report,
	rule: string,
	clause: Obj,
	ws: Workspace,
	link: RequiresLink,
): void {
	const where = `${rule}, ${label("clause", clause, 0)}`;
	unknownFields(report, where, clause, FIELDS.clause);
	if (typeof clause.id !== "string")
		report("error", where, "Needs an id; it would be left out.");
	const props = propertiesOf(ws, link.to);
	const prop = props.find((p) => p.id === clause.propertyId);
	const op = (Object.keys(OP_LABEL) as Operator[]).find(
		(o) => o === clause.op,
	);
	if (!prop)
		report(
			"error",
			where,
			`propertyId ${JSON.stringify(clause.propertyId)} isn’t a property of the node the link points to (${JSON.stringify(link.to)}), so the rule never matches.`,
		);
	if (!op || (prop && !OPERATORS[prop.kind].includes(op)))
		report(
			"error",
			where,
			`Unknown "op" ${JSON.stringify(clause.op)}${prop ? ` for ${prop.kind}. Allowed: ${OPERATORS[prop.kind].join(", ")}` : ""}.`,
		);
	if (!op || !prop || !takesOperand(op)) return;
	const operand = isObj(clause.operand) ? clause.operand : {};
	if (operand.from === "dependent") {
		if (
			!propertiesOf(ws, link.from).some(
				(p) => p.id === operand.propertyId,
			)
		)
			report(
				"error",
				where,
				`Its operand’s propertyId ${JSON.stringify(operand.propertyId)} isn’t a property of the node the link starts from (${JSON.stringify(link.from)}), so the rule never matches.`,
			);
		return;
	}
	const value = operand.value as PropertyValue | undefined;
	if (operand.from !== "value" || isEmpty(value)) {
		report(
			"error",
			where,
			'Needs an operand: {"from": "value", "value": …} or {"from": "dependent", "propertyId": …}.',
		);
		return;
	}
	if (!hasOptions(prop.kind)) return;
	const options = new Set<unknown>((prop.options ?? []).map((o) => o.id));
	const unknown = [value].flat().filter((v) => !options.has(v));
	if (unknown.length)
		report(
			"error",
			where,
			`${list(unknown)} isn’t an option of ${prop.name}. Use option ids: ${list(options)}.`,
		);
}

/**
 * Finds everything an import would drop, change or hide without saying so,
 * plus a few things that are allowed but probably unintended.
 */
export function checkWorkspaceFile(text: string): FileCheck {
	const problems: Problem[] = [];
	const report: Report = (level, where, message) =>
		problems.push({ level, where, text: message });

	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (e) {
		const detail = e instanceof Error ? ` ${e.message}.` : "";
		report("error", "File", `This isn’t a JSON file.${detail}`);
		return { problems };
	}
	let ws: Workspace | undefined;
	let fatal: string | undefined;
	try {
		ws = readWorkspaceFile(text);
	} catch (e) {
		if (!(e instanceof FileError)) throw e;
		fatal = e.message;
	}
	if (isObj(data) && isObj(data.workspace)) {
		const w = data.workspace;
		unknownFields(report, "File", data, FIELDS.file);
		unknownFields(report, "Workspace", w, FIELDS.workspace);
		if (typeof w.name !== "string" || !w.name)
			report("warning", "Workspace", "Has no name.");
		checkTypes(report, w.types);
		const nodes = readItems(report, "Node", w.nodes);
		for (const { item, where } of nodes) {
			// Version 1 files give one type as "typeId".
			const { typeId, ...fields } = item;
			unknownFields(report, where, fields, FIELDS.node);
			if (typeId !== undefined && item.typeIds !== undefined)
				report(
					"error",
					where,
					'Has both "typeIds" and "typeId"; put every type in "typeIds".',
				);
			if (item.typeIds !== undefined && !Array.isArray(item.typeIds))
				report(
					"error",
					where,
					'"typeIds" must be a list of type ids; it would be ignored.',
				);
			wrongType(report, where, item, "string", ["name", "description"]);
			if (item.values !== undefined && !isObj(item.values))
				report(
					"error",
					where,
					'"values" must be an object; it would be ignored.',
				);
			if (item.name === undefined || item.name === "")
				report("warning", where, "Has no name.");
		}
		const links = readItems(report, "Link", w.links);
		for (const { item, where } of links) {
			unknownFields(report, where, item, FIELDS.link);
			wrongType(report, where, item, "string", ["needs"]);
			wrongType(report, where, item, "boolean", ["roughAccepted"]);
		}
		// References are only worth checking once everything can be read.
		if (ws) {
			checkNodes(report, nodes, ws);
			checkLinks(report, links, ws);
		}
	}
	if (fatal) report("error", "File", `Can’t be imported: ${fatal}`);
	problems.sort(
		(a, b) => Number(b.level === "error") - Number(a.level === "error"),
	);
	return { ws: ws && uniquePropertyIds(ws), problems };
}

function count(n: number, one: string): string {
	return `${n} ${one}${n === 1 ? "" : "s"}`;
}

/** "12 nodes, 9 links, 3 types" */
export function sizeText(ws: Workspace): string {
	return [
		count(Object.keys(ws.nodes).length, "node"),
		count(Object.keys(ws.links).length, "link"),
		count(Object.keys(ws.types).length, "type"),
	].join(", ");
}

/** "2 errors, 1 warning" */
export function problemCounts(problems: Problem[]): string {
	const errors = problems.filter((p) => p.level === "error").length;
	const warnings = problems.length - errors;
	return [
		errors && count(errors, "error"),
		warnings && count(warnings, "warning"),
	]
		.filter(Boolean)
		.join(", ");
}

/** Plain text that a person or an agent can act on. */
export function reportText({ ws, problems }: FileCheck): string {
	const lines = [
		ws
			? `“${ws.name}” would import with ${sizeText(ws)}.`
			: "This file can’t be imported.",
	];
	if (problems.length) {
		lines.push(`${problemCounts(problems)}:`, "");
		for (const p of problems)
			lines.push(`- ${p.level.toUpperCase()} ${p.where}: ${p.text}`);
	} else lines.push("No problems found.");
	return lines.join("\n");
}
