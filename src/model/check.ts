import {
	FileError,
	KINDS,
	MEANINGS,
	OLD_VERSION,
	OUTCOMES,
	PROGRESSES,
	type ReadFile,
	readWorkspaceFile,
} from "./file";
import { levelName, levelOf } from "./levels";
import {
	circleText,
	CONTAINS,
	fixedParts,
	LINE_COLORS,
	typeProblem,
} from "./relationships";
import { OP_LABEL, OPERATORS, takesOperand } from "./rules";
import { hasOptions, isEmpty, nodeProperties, validate } from "./schema";
import { cyclicLinks } from "./status";
import {
	NO_LEVEL,
	type Operator,
	type PropertyDef,
	type PropertyValue,
	type Workspace,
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
	/** The file is of an older version: its parents became links, and levels are suggested. */
	upgraded?: boolean;
	/** Errors first, otherwise in file order. */
	problems: Problem[];
}

type Obj = Record<string, unknown>;
type Report = (level: Problem["level"], where: string, text: string) => void;

const FIELDS = {
	file: ["format", "version", "workspace"],
	workspace: [
		"id",
		"name",
		"levels",
		"types",
		"relationships",
		"nodes",
		"links",
		"views",
	],
	level: ["id", "name"],
	type: [
		"id",
		"name",
		"levelId",
		"properties",
		"statusPropertyId",
		"addToNew",
	],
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
	relationship: [
		"id",
		"name",
		"backwards",
		"bothWays",
		"blocks",
		"hides",
		"counts",
		"noCircles",
		"fromTypeIds",
		"toTypeIds",
		"rules",
		"fallback",
		"line",
	],
	node: ["id", "name", "description", "typeIds", "values"],
	link: [
		"id",
		"relationshipId",
		"from",
		"to",
		"note",
		"roughAccepted",
		"rules",
		"fallback",
	],
	view: ["id", "name", "levels", "hiddenTypeIds", "hiddenRelationshipIds"],
	rule: ["id", "when", "then"],
	group: ["kind", "id", "match", "items"],
	clause: ["kind", "id", "propertyId", "op", "operand"],
	progress: ["kind", "id", "is"],
};

/** What files of versions 1 and 2 have instead. */
const OLD_FIELDS = {
	...FIELDS,
	workspace: ["id", "name", "nodes", "links", "types"],
	type: FIELDS.type.filter((f) => f !== "levelId"),
	node: [...FIELDS.node, "parentId"],
	link: ["id", "from", "to", "needs", "roughAccepted", "rules", "fallback"],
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

function checkTypes(
	report: Report,
	types: unknown,
	fields: string[],
	levelIds: Set<unknown>,
): void {
	/** Property id → the first type with it. */
	const owners = new Map<unknown, string>();
	for (const { item: type, where } of readItems(report, "Type", types)) {
		unknownFields(report, where, type, fields);
		if (typeof type.levelId === "string" && !levelIds.has(type.levelId))
			report(
				"error",
				where,
				`Its level ${JSON.stringify(type.levelId)} doesn’t exist, so its nodes would have no level.`,
			);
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

/** In files of versions 1 and 2. */
function checkParent(
	report: Report,
	{ id, parentId }: Obj,
	where: string,
	ids: Set<unknown>,
	ws: Workspace,
): void {
	if (typeof parentId !== "string") return;
	if (parentId === id) report("error", where, "Is its own parent.");
	else if (!ids.has(parentId))
		report(
			"error",
			where,
			`Its parent ${JSON.stringify(parentId)} doesn’t exist, so it would move to the top level.`,
		);
	else if (
		!Object.values(ws.links).some(
			(l) => l.relationshipId === CONTAINS && l.to === id,
		)
	)
		report(
			"error",
			where,
			"Its parents form a loop, so it would move to the top level.",
		);
}

function checkNodes(
	report: Report,
	nodes: { item: Obj; where: string }[],
	ws: Workspace,
	old: boolean,
): void {
	const ids = new Set(nodes.map((n) => n.item.id));
	for (const { item: node, where } of nodes) {
		if (typeof node.id !== "string") continue;
		if (old) checkParent(report, node, where, ids, ws);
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

/** The properties that rules can name at each end of a link. */
interface RuleEnds {
	to: PropertyDef[];
	from: PropertyDef[];
	/** As in `of the node the link points to ("x")`. */
	toText: string;
	fromText: string;
}

function checkRules(
	report: Report,
	where: string,
	item: Obj,
	ends: RuleEnds,
): void {
	if (item.rules !== undefined && !Array.isArray(item.rules))
		report("error", where, '"rules" must be a list; it would be ignored.');
	checkOutcome(report, where, "fallback", item.fallback);
	readItems(
		report,
		"rule",
		Array.isArray(item.rules) ? item.rules : [],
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
		else checkGroup(report, at, rule.when, ends, 0);
	});
}

function checkLevels(report: Report, levels: unknown): void {
	for (const { item, where } of readItems(report, "Level", levels)) {
		unknownFields(report, where, item, FIELDS.level);
		if (typeof item.name !== "string" || !item.name)
			report("error", where, "Needs a name.");
	}
}

function checkRelationships(
	report: Report,
	relationships: unknown,
	ws: Workspace,
): void {
	for (const { item, where } of readItems(
		report,
		"Relationship",
		relationships,
	)) {
		unknownFields(report, where, item, FIELDS.relationship);
		wrongType(report, where, item, "string", ["backwards"]);
		const switches = ["blocks", "hides", "counts"] as const;
		wrongType(report, where, item, "boolean", [
			"bothWays",
			"noCircles",
			...switches,
		]);
		if (typeof item.name !== "string" || !item.name)
			report("error", where, "Needs a name.");
		const fixed = typeof item.id === "string" && fixedParts(item.id);
		const on = switches.filter((s) => item[s] === true);
		if (fixed) {
			const changed = switches.filter(
				(s) => typeof item[s] === "boolean" && item[s] !== fixed[s],
			);
			if (changed.length)
				report(
					"error",
					where,
					`Is built in, so ${list(changed)} can’t be changed; that would be ignored.`,
				);
		} else if (item.bothWays === true) {
			if (on.length)
				report(
					"error",
					where,
					`Is the same both ways, so it can’t have ${list(on)}; that would be ignored.`,
				);
		} else if (!item.backwards)
			report(
				"warning",
				where,
				"Has no backwards name, so it is read the same from both ends.",
			);
		const rel = ws.relationships[String(item.id)];
		if (!rel) continue;
		for (const key of ["fromTypeIds", "toTypeIds"]) {
			if (item[key] === undefined) continue;
			if (!Array.isArray(item[key])) {
				report(
					"error",
					where,
					`"${key}" must be a list of type ids; it would be ignored.`,
				);
				continue;
			}
			const missing = item[key].filter(
				(id) => !Object.hasOwn(ws.types, String(id)),
			);
			if (missing.length)
				report(
					"error",
					where,
					`Unknown types in "${key}": ${list(missing)}.`,
				);
		}
		if (item.line !== undefined) {
			const line = isObj(item.line) ? item.line : {};
			if (!LINE_COLORS.some((c) => c === line.color))
				report(
					"error",
					where,
					`Unknown line color ${JSON.stringify(line.color)}. Allowed: ${LINE_COLORS.join(", ")}.`,
				);
			if (line.style !== "solid" && line.style !== "dotted")
				report(
					"error",
					where,
					'A line’s "style" must be "solid" or "dotted".',
				);
		}
		if (!rel.blocks && (item.rules ?? item.fallback ?? item.noCircles))
			report(
				"error",
				where,
				"Can’t block, so its rules would be ignored.",
			);
		else if (rel.blocks) {
			const all = Object.keys(ws.types);
			const props = (ids: string[] = all) =>
				ids.flatMap((id) => ws.types[id]?.properties ?? []);
			checkRules(report, where, item, {
				to: props(rel.toTypeIds),
				from: props(rel.fromTypeIds),
				toText: "any type it goes to",
				fromText: "any type it goes from",
			});
		}
	}
}

function checkViews(report: Report, views: unknown, ws: Workspace): void {
	for (const { item, where } of readItems(report, "View", views)) {
		unknownFields(report, where, item, FIELDS.view);
		if (typeof item.name !== "string" || !item.name)
			report("error", where, "Needs a name.");
		const unknown: unknown[] = [];
		const levels = isObj(item.levels) ? item.levels : {};
		const chosen =
			levels.downTo === undefined ? levels.only : [levels.downTo];
		if (!Array.isArray(chosen))
			report(
				"error",
				where,
				'"levels" must be { "downTo": a level id } or { "only": a list of them }.',
			);
		else
			unknown.push(
				...chosen.filter(
					(id) =>
						id !== NO_LEVEL && !ws.levels.some((l) => l.id === id),
				),
			);
		unknown.push(
			...entries(item.hiddenTypeIds).filter(
				(id) => !Object.hasOwn(ws.types, String(id)),
			),
			...entries(item.hiddenRelationshipIds).filter(
				(id) => !Object.hasOwn(ws.relationships, String(id)),
			),
		);
		if (unknown.length)
			report(
				"error",
				where,
				`${list(unknown)} doesn’t exist, and would be left out.`,
			);
	}
}

const FEW = 20;
/** The first ones, and that there are more. */
function few<T>(items: T[], text: (item: T) => string): string {
	return `${items.slice(0, FEW).map(text).join(", ")}${items.length > FEW ? ", …" : ""}`;
}

function checkLinks(
	report: Report,
	links: { item: Obj; where: string }[],
	{ ws, circles }: ReadFile,
	old: boolean,
): void {
	const pairs = new Set<string>();
	const wrongWay: string[] = [];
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
		const relId = old ? "depends-on" : String(link.relationshipId);
		const rel = Object.hasOwn(ws.relationships, relId)
			? ws.relationships[relId]
			: undefined;
		if (!rel) {
			report(
				"error",
				where,
				`Its relationship ${JSON.stringify(link.relationshipId)} doesn’t exist, so the link would be left out. Use: ${list(Object.keys(ws.relationships))}.`,
			);
			continue;
		}
		const circle = circles.find((c) => c.link.id === link.id);
		if (circle) {
			report(
				"error",
				where,
				`Closes a circle in which ${circle.what}, so it would be left out: ${circleText(ws, circle.ids)}.`,
			);
			continue;
		}
		const ends = rel.bothWays ? [from, to].sort() : [from, to];
		const pair = JSON.stringify([relId, ...ends]);
		if (pairs.has(pair))
			report(
				"warning",
				where,
				`There is already a link from ${list([from])} to ${list([to])}${old ? "" : ` with this relationship`}.`,
			);
		pairs.add(pair);
		const unfit = typeProblem(ws, rel, from, to);
		if (unfit) report("warning", where, `“${rel.name}” goes ${unfit}.`);
		if (
			rel.hides &&
			levelOf(ws, ws.nodes[to]) < levelOf(ws, ws.nodes[from]) &&
			levelOf(ws, ws.nodes[from]) < ws.levels.length
		)
			wrongWay.push(
				`${from} (${levelName(ws, levelOf(ws, ws.nodes[from]))}) → ${to} (${levelName(ws, levelOf(ws, ws.nodes[to]))})`,
			);
		if (!rel.blocks) {
			if (link.rules !== undefined || link.fallback !== undefined)
				report(
					"error",
					where,
					`“${rel.name}” can’t block, so its rules do nothing.`,
				);
			continue;
		}
		checkRules(report, where, link, {
			to: propertiesOf(ws, to),
			from: propertiesOf(ws, from),
			toText: `the node the link points to (${JSON.stringify(to)})`,
			fromText: `the node the link starts from (${JSON.stringify(from)})`,
		});
	}
	if (wrongWay.length && !old)
		report(
			"warning",
			"Links",
			`These nodes contain something of a higher level than their own: ${few(wrongWay, (x) => x)}.`,
		);
	const cyclic = [...cyclicLinks(ws)].flatMap((id) => ws.links[id] ?? []);
	if (cyclic.length)
		report(
			"warning",
			"Links",
			`These block each other in a circle, so they always count as blocked: ${few(cyclic, (l) => `${l.from} → ${l.to}`)}.`,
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
	ends: RuleEnds,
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
			checkGroup(report, where, item, ends, depth + 1);
		else if (isObj(item) && item.kind === "clause")
			checkClause(report, where, item, ends);
		else if (isObj(item) && item.kind === "progress") {
			unknownFields(report, where, item, FIELDS.progress);
			if (typeof item.id !== "string")
				report("error", where, "Every item in a group needs an id.");
			const is = Array.isArray(item.is) ? item.is : [];
			if (!is.length || is.some((x) => !PROGRESSES.includes(x)))
				report(
					"error",
					where,
					`"is" must be a list of ${PROGRESSES.join(", ")}.`,
				);
		} else
			report(
				"error",
				where,
				'Every item in a group must have the kind "clause", "progress" or "group"; others would be left out.',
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
	ends: RuleEnds,
): void {
	const where = `${rule}, ${label("clause", clause, 0)}`;
	unknownFields(report, where, clause, FIELDS.clause);
	if (typeof clause.id !== "string")
		report("error", where, "Needs an id; it would be left out.");
	const prop = ends.to.find((p) => p.id === clause.propertyId);
	const op = (Object.keys(OP_LABEL) as Operator[]).find(
		(o) => o === clause.op,
	);
	if (!prop)
		report(
			"error",
			where,
			`propertyId ${JSON.stringify(clause.propertyId)} isn’t a property of ${ends.toText}, so the rule never matches.`,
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
		if (!ends.from.some((p) => p.id === operand.propertyId))
			report(
				"error",
				where,
				`Its operand’s propertyId ${JSON.stringify(operand.propertyId)} isn’t a property of ${ends.fromText}, so the rule never matches.`,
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
	let read: ReadFile | undefined;
	let fatal: string | undefined;
	try {
		read = readWorkspaceFile(text);
	} catch (e) {
		if (!(e instanceof FileError)) throw e;
		fatal = e.message;
	}
	const ws = read?.ws;
	if (isObj(data) && isObj(data.workspace)) {
		const w = data.workspace;
		const old = Number(data.version) <= OLD_VERSION;
		const fields = old ? OLD_FIELDS : FIELDS;
		unknownFields(report, "File", data, FIELDS.file);
		unknownFields(report, "Workspace", w, fields.workspace);
		if (typeof w.name !== "string" || !w.name)
			report("warning", "Workspace", "Has no name.");
		if (!old) checkLevels(report, w.levels);
		checkTypes(
			report,
			w.types,
			fields.type,
			new Set(entries(w.levels).map((l) => isObj(l) && l.id)),
		);
		if (!old && ws) checkRelationships(report, w.relationships, ws);
		const nodes = readItems(report, "Node", w.nodes);
		for (const { item, where } of nodes) {
			// Version 1 files give one type as "typeId".
			const { typeId, parentId, ...rest } = item;
			unknownFields(report, where, rest, fields.node);
			if (!old && parentId !== undefined)
				report(
					"error",
					where,
					`"parentId" would be ignored. Add a link from the parent to this node with the relationship "${CONTAINS}".`,
				);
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
			unknownFields(report, where, item, fields.link);
			wrongType(report, where, item, "string", ["needs", "note"]);
			wrongType(report, where, item, "boolean", ["roughAccepted"]);
		}
		// References are only worth checking once everything can be read.
		if (read && ws) {
			checkNodes(report, nodes, ws, old);
			checkLinks(report, links, read, old);
			if (!old) checkViews(report, w.views, ws);
		}
	}
	if (fatal) report("error", "File", `Can’t be imported: ${fatal}`);
	problems.sort(
		(a, b) => Number(b.level === "error") - Number(a.level === "error"),
	);
	return {
		ws: ws && uniquePropertyIds(ws),
		upgraded: read?.upgraded,
		problems,
	};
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
