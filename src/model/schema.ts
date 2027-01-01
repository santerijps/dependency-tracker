import { newId } from "./id";
import type {
	EnumOption,
	GraphNode,
	NodeType,
	PropertyDef,
	PropertyKind,
	PropertyValue,
	StatusMeaning,
	Workspace,
} from "./types";

export const KIND_LABEL: Record<PropertyKind, string> = {
	text: "Text",
	longText: "Long text",
	number: "Number",
	boolean: "Yes / no",
	enum: "Dropdown",
	multiEnum: "Multi-select",
	date: "Date",
	url: "URL",
	jsonSchema: "JSON schema",
};

export const KINDS = Object.keys(KIND_LABEL) as PropertyKind[];

export function hasOptions(kind: PropertyKind): boolean {
	return kind === "enum" || kind === "multiEnum";
}

export function isEmpty(value: PropertyValue | undefined): boolean {
	return (
		value === undefined ||
		value === null ||
		value === "" ||
		(Array.isArray(value) && value.length === 0)
	);
}

function isDate(value: string): boolean {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!m) return false;
	const [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const d = new Date(Date.UTC(y, mo - 1, da));
	return d.getUTCMonth() === mo - 1 && d.getUTCDate() === da;
}

export function isUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:";
	} catch {
		return false;
	}
}

export function rangeText(prop: PropertyDef): string {
	const { min, max } = prop;
	if (min !== undefined && max !== undefined)
		return `between ${min} and ${max}`;
	if (min !== undefined) return `${min} or more`;
	if (max !== undefined) return `${max} or less`;
	return "";
}

/** Why a value does not fit its property, or undefined when it does. */
export function validate(
	prop: PropertyDef,
	value: PropertyValue | undefined,
): string | undefined {
	if (isEmpty(value)) return prop.required ? "Required." : undefined;
	const options = new Set((prop.options ?? []).map((o) => o.id));
	switch (prop.kind) {
		case "text":
		case "longText":
			return typeof value === "string" ? undefined : "Must be text.";
		case "number": {
			if (typeof value !== "number" || !Number.isFinite(value))
				return "Must be a number.";
			const range = rangeText(prop);
			if (
				(prop.min !== undefined && value < prop.min) ||
				(prop.max !== undefined && value > prop.max)
			)
				return `Must be ${range}.`;
			return undefined;
		}
		case "boolean":
			return typeof value === "boolean"
				? undefined
				: "Must be yes or no.";
		case "enum":
			return typeof value === "string" && options.has(value)
				? undefined
				: "Not one of the options.";
		case "multiEnum":
			return Array.isArray(value) &&
				value.every((v) => typeof v === "string" && options.has(v))
				? undefined
				: "Includes a value that is not an option.";
		case "date":
			return typeof value === "string" && isDate(value)
				? undefined
				: "Must be a date.";
		case "url":
			return typeof value === "string" && isUrl(value)
				? undefined
				: "Must be a web address starting with http:// or https://.";
		case "jsonSchema":
			return (typeof value === "object" && !Array.isArray(value)) ||
				typeof value === "boolean"
				? undefined
				: "Must be a JSON object.";
	}
}

/** The node's types, most specific first. */
export function nodeTypes(
	ws: Workspace,
	node: GraphNode | undefined,
): NodeType[] {
	return (node?.typeIds ?? []).flatMap((id) => ws.types[id] ?? []);
}

/** The properties of all the node's types, in the order of the types. */
export function nodeProperties(
	ws: Workspace,
	node: GraphNode | undefined,
): PropertyDef[] {
	return nodeTypes(ws, node).flatMap((t) => t.properties);
}

/** The type that gives the node its status: the first one that has a status property. */
export function statusType(
	ws: Workspace,
	node: GraphNode | undefined,
): NodeType | undefined {
	return nodeTypes(ws, node).find((t) => t.statusPropertyId);
}

/**
 * Property id → name to show where the types aren't. Names that several of the
 * node's types use get their type in front: "Tracked: Owner".
 */
export function propertyLabels(
	ws: Workspace,
	node: GraphNode | undefined,
): Map<string, string> {
	const key = (p: PropertyDef) => p.name.trim().toLowerCase();
	const types = nodeTypes(ws, node);
	const uses = new Map<string, number>();
	for (const type of types)
		for (const name of new Set(type.properties.map(key)))
			uses.set(name, (uses.get(name) ?? 0) + 1);
	const out = new Map<string, string>();
	for (const type of types)
		for (const p of type.properties) {
			const name = p.name || "Unnamed";
			out.set(
				p.id,
				(uses.get(key(p)) ?? 0) > 1
					? `${type.name || "Untitled type"}: ${name}`
					: name,
			);
		}
	return out;
}

/** Property id → problem, for every value on the node that does not fit its types. */
export function nodeIssues(
	ws: Workspace,
	node: GraphNode,
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const prop of nodeProperties(ws, node)) {
		const problem = validate(prop, node.values[prop.id]);
		if (problem) out[prop.id] = problem;
	}
	return out;
}

/** Parses what the user typed into a value; an error string when it can't. */
export function parseInput(
	prop: PropertyDef,
	text: string,
): { value: PropertyValue | undefined } | { error: string } {
	const trimmed = text.trim();
	if (prop.kind === "text" || prop.kind === "longText")
		return { value: text === "" ? undefined : text };
	if (trimmed === "") return { value: undefined };
	switch (prop.kind) {
		case "number": {
			const n = Number(trimmed.replace(",", "."));
			return Number.isFinite(n)
				? { value: n }
				: { error: "Must be a number." };
		}
		case "jsonSchema":
			try {
				return { value: JSON.parse(trimmed) as PropertyValue };
			} catch {
				return { error: "Isn’t valid JSON." };
			}
		default:
			return { value: trimmed };
	}
}

export function nodesOfType(ws: Workspace, typeId: string): GraphNode[] {
	return Object.values(ws.nodes).filter((n) => n.typeIds.includes(typeId));
}

// ——— Status options ———

const MEANING_WORDS: Record<StatusMeaning, readonly string[]> = {
	done: ["done", "completed", "complete", "finished", "closed", "resolved"],
	partial: ["in progress", "doing", "ongoing", "started", "in review"],
	notDone: ["not done", "not started", "to do", "todo", "planned", "backlog"],
};

/** What a status called this usually means; undefined when the name doesn't say. */
export function guessMeaning(label: string): StatusMeaning | undefined {
	const text = label
		.trim()
		.toLowerCase()
		.replace(/[\s_-]+/g, " ");
	return (["done", "partial", "notDone"] as const).find((m) =>
		MEANING_WORDS[m].includes(text),
	);
}

/**
 * Renames a status option. Its meaning follows the name until someone picks
 * another one.
 */
export function relabelStatus(option: EnumOption, label: string): EnumOption {
	const picked =
		option.meaning && option.meaning !== guessMeaning(option.label);
	return {
		...option,
		label,
		meaning: picked
			? option.meaning
			: (guessMeaning(label) ?? option.meaning),
	};
}

/** What a new status starts with. */
const STATUS_OPTIONS: [string, StatusMeaning][] = [
	["Not started", "notDone"],
	["In progress", "partial"],
	["Done", "done"],
];

/**
 * The options of a property that becomes the status. Those that nobody has named
 * yet become the usual ones; named ones stay, with the meaning of their name.
 */
function toStatusOptions(options: EnumOption[] = []): EnumOption[] {
	const untouched =
		options.length <= STATUS_OPTIONS.length &&
		options.every((o) => !o.meaning && /^Option \d+$/.test(o.label));
	if (untouched)
		return STATUS_OPTIONS.map(([label, meaning], i) => ({
			id: options[i]?.id ?? newId(),
			label,
			meaning,
		}));
	return options.map((o) => ({
		...o,
		meaning: o.meaning ?? guessMeaning(o.label),
	}));
}

// ——— Editing types ———

function putType(ws: Workspace, type: NodeType): Workspace {
	return { ...ws, types: { ...ws.types, [type.id]: type } };
}

export function addType(ws: Workspace, name: string): [Workspace, string] {
	const id = newId();
	return [putType(ws, { id, name, properties: [] }), id];
}

export function updateType(
	ws: Workspace,
	id: string,
	patch: Partial<
		Pick<NodeType, "name" | "statusPropertyId" | "addToNew" | "levelId">
	>,
): Workspace {
	const type = ws.types[id];
	if (!type) return ws;
	const next = { ...type, ...patch };
	const status = next.properties.find((p) => p.id === next.statusPropertyId);
	if (status?.kind !== "enum") next.statusPropertyId = undefined;
	else if (next.statusPropertyId !== type.statusPropertyId)
		next.properties = next.properties.map((p) =>
			p === status ? { ...p, options: toStatusOptions(p.options) } : p,
		);
	return putType(ws, next);
}

/** Deletes the type. Its nodes keep their other types and lose this one's values. */
export function deleteType(ws: Workspace, id: string): Workspace {
	if (!ws.types[id]) return ws;
	const next = mapNodes(ws, (node) => withoutType(ws, node, id));
	const types = { ...ws.types };
	delete types[id];
	const without = (ids: string[] | undefined) => ids?.filter((t) => t !== id);
	return {
		...next,
		types,
		relationships: Object.fromEntries(
			Object.entries(ws.relationships).map(([key, r]) => [
				key,
				{
					...r,
					fromTypeIds: without(r.fromTypeIds),
					toTypeIds: without(r.toTypeIds),
				},
			]),
		),
		views: ws.views.map((v) => ({
			...v,
			hiddenTypeIds: v.hiddenTypeIds.filter((t) => t !== id),
		})),
	};
}

export function defaultOptions(): EnumOption[] {
	return [
		{ id: newId(), label: "Option 1" },
		{ id: newId(), label: "Option 2" },
	];
}

export function addProperty(
	ws: Workspace,
	typeId: string,
	kind: PropertyKind = "text",
): [Workspace, string] {
	const type = ws.types[typeId];
	if (!type) return [ws, ""];
	const id = newId();
	const taken = new Set(type.properties.map((p) => p.name));
	let n = type.properties.length + 1;
	while (taken.has(`Property ${n}`)) n++;
	const prop: PropertyDef = {
		id,
		name: `Property ${n}`,
		kind,
		required: false,
		alwaysShow: false,
		options: hasOptions(kind) ? defaultOptions() : undefined,
	};
	return [
		putType(ws, { ...type, properties: [...type.properties, prop] }),
		id,
	];
}

/**
 * Changes a property's definition. Values that no longer fit are kept and
 * flagged, so changing a kind back loses nothing.
 */
export function updateProperty(
	ws: Workspace,
	typeId: string,
	propId: string,
	patch: Partial<Omit<PropertyDef, "id">>,
): Workspace {
	const type = ws.types[typeId];
	const prop = type?.properties.find((p) => p.id === propId);
	if (!type || !prop) return ws;
	const next: PropertyDef = { ...prop, ...patch };
	if (hasOptions(next.kind) && !next.options?.length)
		next.options = defaultOptions();
	if (next.kind !== "number") {
		next.min = undefined;
		next.max = undefined;
	}
	const properties = type.properties.map((p) => (p.id === propId ? next : p));
	return updateType(putType(ws, { ...type, properties }), typeId, {});
}

/** Removes the property and its values on every node of the type. */
export function removeProperty(
	ws: Workspace,
	typeId: string,
	propId: string,
): Workspace {
	const type = ws.types[typeId];
	if (!type) return ws;
	const properties = type.properties.filter((p) => p.id !== propId);
	const nodes = { ...ws.nodes };
	for (const node of nodesOfType(ws, typeId)) {
		if (!(propId in node.values)) continue;
		const values = { ...node.values };
		delete values[propId];
		nodes[node.id] = { ...node, values };
	}
	return updateType(
		{ ...putType(ws, { ...type, properties }), nodes },
		typeId,
		{},
	);
}

export function moveProperty(
	ws: Workspace,
	typeId: string,
	propId: string,
	delta: number,
): Workspace {
	const type = ws.types[typeId];
	if (!type) return ws;
	const from = type.properties.findIndex((p) => p.id === propId);
	const to = from + delta;
	if (from < 0 || to < 0 || to >= type.properties.length) return ws;
	const properties = [...type.properties];
	properties.splice(to, 0, ...properties.splice(from, 1));
	return putType(ws, { ...type, properties });
}

// ——— Editing node values ———

/** The types a new node starts with, oldest first. */
export function defaultTypeIds(ws: Workspace): string[] {
	return Object.values(ws.types)
		.filter((t) => t.addToNew)
		.map((t) => t.id);
}

function putNode(ws: Workspace, node: GraphNode): Workspace {
	return { ...ws, nodes: { ...ws.nodes, [node.id]: node } };
}

/** The node with one more type; the same node when it has it already. */
function withType(ws: Workspace, node: GraphNode, typeId: string): GraphNode {
	const type = ws.types[typeId];
	if (!type || node.typeIds.includes(typeId)) return node;
	const typeIds = [...node.typeIds];
	const at = type.addToNew
		? -1
		: typeIds.findIndex((id) => ws.types[id]?.addToNew);
	typeIds.splice(at < 0 ? typeIds.length : at, 0, typeId);
	return { ...node, typeIds };
}

/** The node without the type and its values; the same node when it hasn't got it. */
function withoutType(
	ws: Workspace,
	node: GraphNode,
	typeId: string,
): GraphNode {
	if (!node.typeIds.includes(typeId)) return node;
	const values = { ...node.values };
	for (const prop of ws.types[typeId]?.properties ?? [])
		delete values[prop.id];
	return {
		...node,
		typeIds: node.typeIds.filter((id) => id !== typeId),
		values,
	};
}

/** Changes the nodes that `change` gives another object for, copying the list only once. */
function mapNodes(
	ws: Workspace,
	change: (node: GraphNode) => GraphNode,
): Workspace {
	const nodes = { ...ws.nodes };
	let changed = false;
	for (const node of Object.values(ws.nodes)) {
		const next = change(node);
		if (next === node) continue;
		nodes[node.id] = next;
		changed = true;
	}
	return changed ? { ...ws, nodes } : ws;
}

/**
 * Adds a type to the node, keeping all its values. Default types go last, others
 * just before them, so that the most specific types stay first.
 */
export function addNodeType(
	ws: Workspace,
	nodeId: string,
	typeId: string,
): Workspace {
	const node = ws.nodes[nodeId];
	const next = node && withType(ws, node, typeId);
	return next && next !== node ? putNode(ws, next) : ws;
}

/** Takes a type off the node, with the values of that type's properties only. */
export function removeNodeType(
	ws: Workspace,
	nodeId: string,
	typeId: string,
): Workspace {
	const node = ws.nodes[nodeId];
	const next = node && withoutType(ws, node, typeId);
	return next && next !== node ? putNode(ws, next) : ws;
}

/** Puts one of the node's types first: it names the node and its status counts. */
export function putNodeTypeFirst(
	ws: Workspace,
	nodeId: string,
	typeId: string,
): Workspace {
	const node = ws.nodes[nodeId];
	if (!node?.typeIds.includes(typeId) || node.typeIds[0] === typeId)
		return ws;
	return putNode(ws, {
		...node,
		typeIds: [typeId, ...node.typeIds.filter((id) => id !== typeId)],
	});
}

/** Adds the type to every node that doesn't have it. */
export function addTypeToAll(ws: Workspace, typeId: string): Workspace {
	return mapNodes(ws, (node) => withType(ws, node, typeId));
}

export function setValue(
	ws: Workspace,
	nodeId: string,
	propId: string,
	value: PropertyValue | undefined,
): Workspace {
	const node = ws.nodes[nodeId];
	if (!node) return ws;
	const values = { ...node.values };
	if (isEmpty(value)) delete values[propId];
	else values[propId] = value as PropertyValue;
	return putNode(ws, { ...node, values });
}
