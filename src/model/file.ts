import { newId } from "./edit";
import type {
	Clause,
	EnumOption,
	Group,
	Operand,
	Operator,
	Rule,
	RuleOutcome,
	GraphNode,
	JsonValue,
	NodeType,
	PropertyDef,
	PropertyKind,
	RequiresLink,
	StatusMeaning,
	Workspace,
} from "./types";
import { uniquePropertyIds } from "./upgrade";

export const FILE_FORMAT = "dependency-tracker";
/** 2: a node has a list of types. Version 1, with one `typeId`, can still be read. */
export const FILE_VERSION = 2;

interface WorkspaceFile {
	format: typeof FILE_FORMAT;
	version: number;
	workspace: Workspace;
}

export function serializeWorkspace(ws: Workspace): string {
	const file: WorkspaceFile = {
		format: FILE_FORMAT,
		version: FILE_VERSION,
		workspace: ws,
	};
	return `${JSON.stringify(file, null, "\t")}\n`;
}

/** Thrown with a message that can be shown to the user as is. */
export class FileError extends Error {}

export const KINDS: readonly PropertyKind[] = [
	"text",
	"longText",
	"number",
	"boolean",
	"enum",
	"multiEnum",
	"date",
	"url",
	"jsonSchema",
];
export const MEANINGS: readonly StatusMeaning[] = [
	"done",
	"partial",
	"notDone",
];

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown, where: string): string {
	if (typeof v !== "string") throw new FileError(`${where} must be text.`);
	return v;
}

function optStr(v: unknown, where: string): string | undefined {
	return v === undefined || v === null ? undefined : str(v, where);
}

function records(v: unknown, where: string): Obj[] {
	if (Array.isArray(v)) return v.filter(isObj);
	if (isObj(v)) return Object.values(v).filter(isObj);
	throw new FileError(`${where} is missing.`);
}

function isJson(v: unknown): v is JsonValue {
	if (v === null || ["string", "number", "boolean"].includes(typeof v))
		return true;
	if (Array.isArray(v)) return v.every(isJson);
	return isObj(v) && Object.values(v).every(isJson);
}

function parseOption(o: Obj, where: string): EnumOption {
	const meaning = o.meaning;
	return {
		id: str(o.id, `${where} id`),
		label: str(o.label, `${where} label`),
		meaning: MEANINGS.includes(meaning as StatusMeaning)
			? (meaning as StatusMeaning)
			: undefined,
	};
}

function parseProperty(p: Obj, where: string): PropertyDef {
	const kind = p.kind as PropertyKind;
	if (!KINDS.includes(kind))
		throw new FileError(`${where} has an unknown kind.`);
	return {
		id: str(p.id, `${where} id`),
		name: str(p.name, `${where} name`),
		kind,
		required: p.required === true,
		alwaysShow: p.alwaysShow === true,
		options: Array.isArray(p.options)
			? p.options
					.filter(isObj)
					.map((o, i) => parseOption(o, `${where} option ${i + 1}`))
			: undefined,
		min: typeof p.min === "number" ? p.min : undefined,
		max: typeof p.max === "number" ? p.max : undefined,
	};
}

function parseType(t: Obj, i: number): NodeType {
	const where = `Type ${i + 1}`;
	const properties = Array.isArray(t.properties)
		? t.properties
				.filter(isObj)
				.map((p, j) => parseProperty(p, `${where}, property ${j + 1}`))
		: [];
	const statusPropertyId = optStr(t.statusPropertyId, `${where} status`);
	return {
		id: str(t.id, `${where} id`),
		name: str(t.name, `${where} name`),
		properties,
		statusPropertyId: properties.some((p) => p.id === statusPropertyId)
			? statusPropertyId
			: undefined,
		addToNew: t.addToNew === true ? true : undefined,
	};
}

/** Ids of a node's types. Version 1 files have a single `typeId`. */
function parseTypeIds(n: Obj, where: string): string[] {
	if (Array.isArray(n.typeIds))
		return [...new Set(n.typeIds.filter((id) => typeof id === "string"))];
	const typeId = optStr(n.typeId, `${where} type`);
	return typeId ? [typeId] : [];
}

function parseNode(n: Obj, i: number): GraphNode {
	const where = `Node ${i + 1}`;
	const values: GraphNode["values"] = {};
	if (isObj(n.values))
		for (const [k, v] of Object.entries(n.values))
			if (isJson(v)) values[k] = v;
	return {
		id: str(n.id, `${where} id`),
		name: typeof n.name === "string" ? n.name : "",
		description: typeof n.description === "string" ? n.description : "",
		typeIds: parseTypeIds(n, where),
		parentId: optStr(n.parentId, `${where} parent`),
		values,
	};
}

const OPERATORS: readonly Operator[] = [
	"eq",
	"neq",
	"in",
	"notIn",
	"lt",
	"lte",
	"gt",
	"gte",
	"before",
	"after",
	"contains",
	"empty",
	"set",
];
export const OUTCOMES: readonly RuleOutcome[] = ["met", "warning", "blocked"];

function parseOperand(o: unknown): Operand {
	if (isObj(o) && o.from === "dependent")
		return {
			from: "dependent",
			propertyId:
				typeof o.propertyId === "string" ? o.propertyId : undefined,
		};
	return {
		from: "value",
		value: isObj(o) && isJson(o.value) ? o.value : undefined,
	};
}

/** Rule trees are rebuilt leniently: unreadable parts are dropped, not fatal. */
function parseItem(v: unknown, depth: number): Clause | Group | undefined {
	if (!isObj(v) || typeof v.id !== "string") return undefined;
	if (v.kind === "group") {
		if (depth > 8) return undefined;
		return {
			kind: "group",
			id: v.id,
			match: v.match === "any" ? "any" : "all",
			items: (Array.isArray(v.items) ? v.items : [])
				.map((x) => parseItem(x, depth + 1))
				.filter((x) => x !== undefined),
		};
	}
	if (v.kind !== "clause" || !OPERATORS.includes(v.op as Operator))
		return undefined;
	return {
		kind: "clause",
		id: v.id,
		propertyId: typeof v.propertyId === "string" ? v.propertyId : undefined,
		op: v.op as Operator,
		operand: parseOperand(v.operand),
	};
}

function parseRules(v: unknown): Rule[] | undefined {
	if (!Array.isArray(v)) return undefined;
	const rules: Rule[] = [];
	for (const r of v) {
		if (!isObj(r) || typeof r.id !== "string") continue;
		const when = parseItem(r.when, 0);
		if (when?.kind !== "group") continue;
		rules.push({
			id: r.id,
			when,
			then: OUTCOMES.includes(r.then as RuleOutcome)
				? (r.then as RuleOutcome)
				: "met",
		});
	}
	return rules.length ? rules : undefined;
}

function parseLink(l: Obj, i: number): RequiresLink {
	const where = `Link ${i + 1}`;
	return {
		id: str(l.id, `${where} id`),
		from: str(l.from, `${where} from`),
		to: str(l.to, `${where} to`),
		needs: typeof l.needs === "string" ? l.needs : "",
		roughAccepted: l.roughAccepted === true ? true : undefined,
		rules: parseRules(l.rules),
		fallback: OUTCOMES.includes(l.fallback as RuleOutcome)
			? (l.fallback as RuleOutcome)
			: undefined,
	};
}

/**
 * Reads an exported workspace. References to missing nodes or types are dropped;
 * anything else malformed is an error. The result gets a fresh id.
 */
export function parseWorkspaceFile(text: string): Workspace {
	return uniquePropertyIds(readWorkspaceFile(text));
}

/** The same with every property id as in the file, even when types share one. */
export function readWorkspaceFile(text: string): Workspace {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new FileError("This isn’t a JSON file.");
	}
	if (!isObj(data) || data.format !== FILE_FORMAT || !isObj(data.workspace))
		throw new FileError(
			"This isn’t a Dependency Tracker workspace export.",
		);
	if (typeof data.version !== "number")
		throw new FileError(`The file’s version must be ${FILE_VERSION}.`);
	if (data.version > FILE_VERSION)
		throw new FileError(
			"This file was made by a newer version of the app.",
		);
	const w = data.workspace;
	const types = Object.fromEntries(
		records(w.types ?? {}, "Types").map((t, i) => {
			const type = parseType(t, i);
			return [type.id, type];
		}),
	);
	const nodes: Workspace["nodes"] = {};
	records(w.nodes, "Nodes").forEach((n, i) => {
		const node = parseNode(n, i);
		nodes[node.id] = node;
	});
	for (const node of Object.values(nodes)) {
		if (
			node.parentId &&
			(!nodes[node.parentId] || node.parentId === node.id)
		)
			node.parentId = undefined;
		node.typeIds = node.typeIds.filter((id) => Object.hasOwn(types, id));
	}
	breakParentLoops(nodes);
	const links: Workspace["links"] = {};
	records(w.links ?? {}, "Links").forEach((l, i) => {
		const link = parseLink(l, i);
		if (nodes[link.from] && nodes[link.to] && link.from !== link.to)
			links[link.id] = link;
	});
	return {
		id: newId(),
		name: typeof w.name === "string" && w.name ? w.name : "Imported",
		nodes,
		links,
		types,
	};
}

/** A parent chain that loops back on itself makes its first node top-level. */
function breakParentLoops(nodes: Workspace["nodes"]): void {
	for (const start of Object.values(nodes)) {
		const seen = new Set<string>([start.id]);
		let at = start.parentId ? nodes[start.parentId] : undefined;
		while (at) {
			if (seen.has(at.id)) {
				start.parentId = undefined;
				break;
			}
			seen.add(at.id);
			at = at.parentId ? nodes[at.parentId] : undefined;
		}
	}
}
