import { newId } from "./id";
import {
	builtInRelationships,
	circleOf,
	circleWith,
	fixedParts,
	LINE_COLORS,
} from "./relationships";
import {
	type EnumOption,
	type GraphNode,
	type JsonValue,
	type Level,
	type LevelChoice,
	type LineColor,
	type Link,
	NO_LEVEL,
	type NodeType,
	type Operand,
	type Operator,
	type Progress,
	type PropertyDef,
	type PropertyKind,
	type Relationship,
	type Rule,
	type RuleItem,
	type RuleOutcome,
	type StatusMeaning,
	type View,
	type Workspace,
} from "./types";
import {
	type OldLink,
	type OldNode,
	type OldWorkspace,
	linksForParents,
	uniquePropertyIds,
} from "./upgrade";

export const FILE_FORMAT = "dependency-tracker";
/**
 * 3: levels, relationships and views. Versions 1 and 2, with a parent on each
 * node and one kind of link, can still be read.
 */
export const FILE_VERSION = 3;
/** The last version with parents. */
export const OLD_VERSION = 2;

interface WorkspaceFile {
	format: typeof FILE_FORMAT;
	version: number;
	workspace: Workspace | OldWorkspace;
}

export function serializeWorkspace(ws: Workspace | OldWorkspace): string {
	const file: WorkspaceFile = {
		format: FILE_FORMAT,
		version: "relationships" in ws ? FILE_VERSION : OLD_VERSION,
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
		levelId: optStr(t.levelId, `${where} level`),
	};
}

/** Ids of a node's types. Version 1 files have a single `typeId`. */
function parseTypeIds(n: Obj, where: string): string[] {
	if (Array.isArray(n.typeIds))
		return [...new Set(n.typeIds.filter((id) => typeof id === "string"))];
	const typeId = optStr(n.typeId, `${where} type`);
	return typeId ? [typeId] : [];
}

function parseNode(n: Obj, i: number): GraphNode & { parentId?: string } {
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
export const PROGRESSES: readonly Progress[] = [
	"done",
	"partial",
	"notDone",
	"unknown",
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
function parseItem(v: unknown, depth: number): RuleItem | undefined {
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
	if (v.kind === "progress")
		return {
			kind: "progress",
			id: v.id,
			is: PROGRESSES.filter(
				(p) => Array.isArray(v.is) && v.is.includes(p),
			),
		};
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

function parseOutcome(v: unknown): RuleOutcome | undefined {
	return OUTCOMES.find((o) => o === v);
}

/** What a link has in every version. */
function parseLinkEnds(l: Obj, i: number) {
	const where = `Link ${i + 1}`;
	return {
		id: str(l.id, `${where} id`),
		from: str(l.from, `${where} from`),
		to: str(l.to, `${where} to`),
		roughAccepted: l.roughAccepted === true ? true : undefined,
		rules: parseRules(l.rules),
		fallback: parseOutcome(l.fallback),
	};
}

function words(v: unknown): string {
	return typeof v === "string" ? v : "";
}

function idList(v: unknown): string[] | undefined {
	return Array.isArray(v)
		? [...new Set(v.filter((x) => typeof x === "string"))]
		: undefined;
}

function parseRelationship(r: Obj, i: number): Relationship {
	const where = `Relationship ${i + 1}`;
	const id = str(r.id, `${where} id`);
	const line = isObj(r.line) ? r.line : {};
	const bothWays = r.bothWays === true ? true : undefined;
	const may = (v: unknown) => v === true && !bothWays;
	const fixed = fixedParts(id);
	const name = str(r.name, `${where} name`);
	const blocks = fixed?.blocks ?? may(r.blocks);
	return {
		id,
		name,
		backwards: words(r.backwards),
		bothWays,
		blocks,
		hides: may(r.hides),
		counts: may(r.counts),
		noCircles: blocks && r.noCircles === true ? true : undefined,
		fromTypeIds: idList(r.fromTypeIds),
		toTypeIds: idList(r.toTypeIds),
		rules: blocks ? parseRules(r.rules) : undefined,
		fallback: blocks ? parseOutcome(r.fallback) : undefined,
		line: {
			color:
				LINE_COLORS.find((c) => c === line.color) ??
				("purple" satisfies LineColor),
			style: line.style === "dotted" ? "dotted" : "solid",
		},
		...fixed,
	};
}

function parseLevels(v: unknown): Level[] {
	if (v === undefined) return [];
	if (!Array.isArray(v)) throw new FileError("Levels must be a list.");
	const seen = new Set<string>();
	return v
		.filter(isObj)
		.map((l, i) => ({
			id: str(l.id, `Level ${i + 1} id`),
			name: words(l.name),
		}))
		.filter(({ id }) => !seen.has(id) && seen.add(id));
}

function parseViews(
	v: unknown,
	ws: Pick<Workspace, "levels" | "types" | "relationships">,
): View[] {
	const known = (ids: string[] | undefined, has: (id: string) => boolean) =>
		(ids ?? []).filter(has);
	const isLevel = (id: string) =>
		id === NO_LEVEL || ws.levels.some((l) => l.id === id);
	const levels = (c: unknown): LevelChoice => {
		if (isObj(c) && typeof c.downTo === "string" && isLevel(c.downTo))
			return { downTo: c.downTo };
		return { only: known(isObj(c) ? idList(c.only) : [], isLevel) };
	};
	if (!Array.isArray(v)) return [];
	return v.filter(isObj).map((x, i) => ({
		id: str(x.id, `View ${i + 1} id`),
		name: words(x.name),
		levels: levels(x.levels),
		hiddenTypeIds: known(idList(x.hiddenTypeIds), (id) =>
			Object.hasOwn(ws.types, id),
		),
		hiddenRelationshipIds: known(idList(x.hiddenRelationshipIds), (id) =>
			Object.hasOwn(ws.relationships, id),
		),
	}));
}

/**
 * Reads an exported workspace of any version. References to what is missing are
 * dropped; anything else malformed is an error. The result gets a fresh id.
 */
export function parseWorkspaceFile(text: string): Workspace {
	return uniquePropertyIds(readWorkspaceFile(text).ws);
}

export interface ReadFile {
	ws: Workspace;
	/** The file was of an older version, and has been brought up to date. */
	upgraded: boolean;
	/** Links left out because something would be inside itself. */
	circles: { link: Link; ids: string[]; what: string }[];
}

/** The same, with every property id as in the file, even when types share one. */
export function readWorkspaceFile(text: string): ReadFile {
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
	const name = typeof w.name === "string" && w.name ? w.name : "Imported";
	const types = Object.fromEntries(
		records(w.types ?? {}, "Types").map((t, i) => {
			const type = parseType(t, i);
			return [type.id, type];
		}),
	);
	const nodes: Record<string, GraphNode & { parentId?: string }> = {};
	records(w.nodes, "Nodes").forEach((n, i) => {
		const node = parseNode(n, i);
		node.typeIds = node.typeIds.filter((id) => Object.hasOwn(types, id));
		nodes[node.id] = node;
	});
	const fits = (l: { from: string; to: string }) =>
		Object.hasOwn(nodes, l.from) &&
		Object.hasOwn(nodes, l.to) &&
		l.from !== l.to;

	if (data.version <= OLD_VERSION) {
		for (const node of Object.values(nodes))
			if (
				node.parentId &&
				(!Object.hasOwn(nodes, node.parentId) ||
					node.parentId === node.id)
			)
				node.parentId = undefined;
		breakParentLoops(nodes);
		for (const type of Object.values(types)) type.levelId = undefined;
		const links: Record<string, OldLink> = {};
		records(w.links ?? {}, "Links").forEach((l, i) => {
			const link = { ...parseLinkEnds(l, i), needs: words(l.needs) };
			if (fits(link)) links[link.id] = link;
		});
		return {
			ws: linksForParents({ id: newId(), name, nodes, links, types }),
			upgraded: true,
			circles: [],
		};
	}

	for (const node of Object.values(nodes)) delete node.parentId;
	const levels = parseLevels(w.levels);
	for (const type of Object.values(types))
		if (!levels.some((l) => l.id === type.levelId))
			type.levelId = undefined;
	const relationships = builtInRelationships();
	records(w.relationships ?? {}, "Relationships").forEach((r, i) => {
		const rel = parseRelationship(r, i);
		for (const key of ["fromTypeIds", "toTypeIds"] as const)
			rel[key] = rel[key]?.filter((id) => Object.hasOwn(types, id));
		relationships[rel.id] = rel;
	});
	let ws: Workspace = {
		id: newId(),
		name,
		levels,
		types,
		relationships,
		nodes,
		links: {},
		views: parseViews(w.views, { levels, types, relationships }),
	};
	const links: Link[] = [];
	records(w.links ?? {}, "Links").forEach((l, i) => {
		const link: Link = {
			...parseLinkEnds(l, i),
			relationshipId: str(
				l.relationshipId,
				`Link ${i + 1} relationshipId`,
			),
			note: words(l.note),
		};
		if (!fits(link) || !Object.hasOwn(relationships, link.relationshipId))
			return;
		links.push(link);
	});
	const circles: ReadFile["circles"] = [];
	ws = { ...ws, links: Object.fromEntries(links.map((l) => [l.id, l])) };
	if (
		Object.values(relationships).some(
			(r) =>
				(r.hides || r.counts || r.noCircles) &&
				circleOf(ws, r) !== undefined,
		)
	) {
		// Rare, so the slow way: each link is added only if it closes no circle.
		const kept: Workspace = { ...ws, links: {} };
		for (const link of links) {
			const circle = circleWith(kept, link);
			if (circle) circles.push({ link, ...circle });
			else kept.links[link.id] = link;
		}
		ws = kept;
	}
	return { ws, upgraded: false, circles };
}

/** A parent chain that loops back on itself makes its first node top-level. */
function breakParentLoops(nodes: Record<string, OldNode>): void {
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
