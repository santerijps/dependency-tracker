import { newId } from "./edit";
import type {
	EnumOption,
	GraphNode,
	JsonValue,
	NodeType,
	PropertyDef,
	PropertyKind,
	RequiresLink,
	StatusMeaning,
	Workspace,
} from "./types";

export const FILE_FORMAT = "dependency-tracker";
export const FILE_VERSION = 1;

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

const KINDS: readonly PropertyKind[] = [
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
const MEANINGS: readonly StatusMeaning[] = ["done", "partial", "notDone"];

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
	};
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
		typeId: optStr(n.typeId, `${where} type`),
		parentId: optStr(n.parentId, `${where} parent`),
		values,
	};
}

function parseLink(l: Obj, i: number): RequiresLink {
	const where = `Link ${i + 1}`;
	return {
		id: str(l.id, `${where} id`),
		from: str(l.from, `${where} from`),
		to: str(l.to, `${where} to`),
		needs: typeof l.needs === "string" ? l.needs : "",
		roughAccepted: l.roughAccepted === true ? true : undefined,
	};
}

/**
 * Reads an exported workspace. References to missing nodes or types are dropped;
 * anything else malformed is an error. The result gets a fresh id.
 */
export function parseWorkspaceFile(text: string): Workspace {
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
	if (typeof data.version !== "number" || data.version > FILE_VERSION)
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
		if (node.typeId && !types[node.typeId]) node.typeId = undefined;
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
