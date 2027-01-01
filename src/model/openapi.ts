import { addNode, newId, updateNode } from "./edit";
import { homesOf, indexGraph, kidsOf } from "./graph";
import { addLevel, setTypeLevel } from "./levels";
import { addNodeType, nodeTypes } from "./schema";
import type {
	EnumOption,
	JsonValue,
	NodeType,
	PropertyDef,
	PropertyKind,
	Workspace,
} from "./types";

type JsonObject = { [key: string]: JsonValue };

/** A problem with the file, with the lines around it when known. */
export class SpecError extends Error {
	constructor(
		message: string,
		readonly line?: number,
		readonly excerpt?: { n: number; text: string; bad: boolean }[],
	) {
		super(message);
	}
}

const METHODS = [
	"get",
	"put",
	"post",
	"delete",
	"options",
	"head",
	"patch",
	"trace",
] as const;

export interface Operation {
	/** Upper case, e.g. "GET". */
	method: string;
	path: string;
	summary: string;
	operationId?: string;
	/** Path, query, header and cookie parameters as one object schema. */
	parameters?: JsonObject;
	/** The request body's schema (JSON if offered, else the first media type). */
	request?: JsonValue;
	/** Status code → { description, schema }. */
	responses?: JsonObject;
}

export interface ApiSpec {
	openapi: string;
	title: string;
	version: string;
	description: string;
	baseUrl?: string;
	operations: Operation[];
	/** Things that were skipped, in words. */
	warnings: string[];
}

function isObj(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function excerpt(text: string, line: number) {
	const lines = text.split(/\r?\n/);
	const out = [];
	for (
		let n = Math.max(1, line - 2);
		n <= Math.min(lines.length, line + 1);
		n++
	)
		out.push({ n, text: lines[n - 1] ?? "", bad: n === line });
	return out;
}

/** Reads JSON or YAML. The YAML parser is loaded only when needed. */
export async function parseSpecText(text: string): Promise<unknown> {
	if (!text.trim()) throw new SpecError("The file is empty.");
	if (/^\s*[{[]/.test(text)) {
		try {
			return JSON.parse(text);
		} catch {
			// YAML reads JSON too, and says where the problem is.
		}
	}
	const { parse, YAMLParseError } = await import("yaml");
	try {
		return parse(text, { maxAliasCount: 1000 });
	} catch (e) {
		if (e instanceof YAMLParseError) {
			const line = e.linePos?.[0].line;
			const what = (e.message.split("\n")[0] ?? "")
				.replace(/ at line \d+, column \d+:?$/, "")
				.replace(/^[A-Z_]+: /, "");
			throw new SpecError(
				line ? `Error on line ${line}: ${what}.` : `${what}.`,
				line,
				line ? excerpt(text, line) : undefined,
			);
		}
		throw new SpecError("This file couldn’t be read as JSON or YAML.");
	}
}

/** Follows a local JSON pointer such as "#/components/schemas/Pet". */
function pointer(doc: unknown, ref: string): unknown {
	let at: unknown = doc;
	for (const raw of ref.slice(2).split("/")) {
		if (raw === "" && ref === "#/") break;
		const key = decodeURIComponent(raw)
			.replace(/~1/g, "/")
			.replace(/~0/g, "~");
		if (Array.isArray(at)) at = at[Number(key)];
		else if (isObj(at)) at = at[key];
		else return undefined;
	}
	return at;
}

/** Inlines every internal `$ref`. Cycles and external refs stay as `$ref`. */
class Resolver {
	external = new Set<string>();
	missing = new Set<string>();
	cyclic = 0;
	private memo = new Map<string, JsonValue>();
	constructor(private doc: unknown) {}

	resolve(
		value: unknown,
		seen: readonly string[] = [],
	): JsonValue | undefined {
		if (value === undefined) return undefined;
		if (value === null || typeof value !== "object") {
			return typeof value === "string" ||
				typeof value === "number" ||
				typeof value === "boolean"
				? value
				: null;
		}
		if (Array.isArray(value))
			return value.map((v) => this.resolve(v, seen) ?? null);
		const ref = (value as { $ref?: unknown }).$ref;
		if (typeof ref === "string") {
			const { $ref: _, ...rest } = value as Record<string, unknown>;
			const siblings = this.object(rest, seen);
			if (!ref.startsWith("#")) {
				this.external.add(ref);
				return { $ref: ref, ...siblings };
			}
			if (seen.includes(ref)) {
				this.cyclic++;
				return { $ref: ref, ...siblings };
			}
			let target = this.memo.get(ref);
			if (target === undefined) {
				const raw = pointer(this.doc, ref);
				if (raw === undefined) {
					this.missing.add(ref);
					return { $ref: ref, ...siblings };
				}
				target = this.resolve(raw, [...seen, ref]) ?? null;
				// Only memoise what did not cut a cycle short on the way.
				if (!seen.length) this.memo.set(ref, target);
			}
			return isObj(target) ? { ...target, ...siblings } : target;
		}
		return this.object(value as Record<string, unknown>, seen);
	}

	object(
		value: Record<string, unknown>,
		seen: readonly string[],
	): JsonObject {
		const out: JsonObject = {};
		for (const [k, v] of Object.entries(value)) {
			const r = this.resolve(v, seen);
			if (r !== undefined) out[k] = r;
		}
		return out;
	}
}

function str(v: unknown): string {
	return typeof v === "string" ? v : "";
}

/** The schema of the preferred media type in a `content` map. */
function contentSchema(content: unknown): JsonValue | undefined {
	if (!isObj(content)) return undefined;
	const types = Object.keys(content);
	const pick =
		types.find((t) => /^application\/(.+\+)?json/.test(t)) ?? types[0];
	if (!pick) return undefined;
	const media = content[pick];
	const schema = isObj(media)
		? (media.schema as JsonValue | undefined)
		: undefined;
	return schema ?? {};
}

function parametersSchema(params: unknown[]): JsonObject | undefined {
	const properties: JsonObject = {};
	const required: string[] = [];
	for (const p of params) {
		if (!isObj(p) || typeof p.name !== "string") continue;
		const schema =
			(isObj(p.schema) ? p.schema : contentSchema(p.content)) ?? {};
		properties[p.name] = {
			...(isObj(schema) ? (schema as JsonObject) : {}),
			...(typeof p.description === "string"
				? { description: p.description }
				: {}),
			"x-in": str(p.in),
		};
		if (p.required === true) required.push(p.name);
	}
	if (!Object.keys(properties).length) return undefined;
	return {
		type: "object",
		properties,
		...(required.length ? { required } : {}),
	};
}

/** Checks the document is OpenAPI 3.x and lists its operations. */
export function readSpec(doc: unknown): ApiSpec {
	if (!isObj(doc)) throw new SpecError("This isn’t an OpenAPI document.");
	if (typeof doc.swagger === "string")
		throw new SpecError(
			`This is a Swagger ${doc.swagger} file. Only OpenAPI 3.x is supported; convert it to OpenAPI 3 first.`,
		);
	const version = str(doc.openapi);
	if (!version)
		throw new SpecError(
			"This isn’t an OpenAPI document: it has no “openapi” version field.",
		);
	if (!version.startsWith("3."))
		throw new SpecError(
			`Only OpenAPI 3.x is supported; this file is OpenAPI ${version}.`,
		);
	const resolver = new Resolver(doc);
	const info = isObj(doc.info) ? doc.info : {};
	const operations: Operation[] = [];
	const paths = isObj(doc.paths) ? doc.paths : {};
	for (const [path, rawItem] of Object.entries(paths)) {
		const item = resolver.resolve(rawItem);
		if (!isObj(item)) continue;
		const shared = Array.isArray(item.parameters) ? item.parameters : [];
		for (const method of METHODS) {
			const op = item[method];
			if (!isObj(op)) continue;
			// Operation parameters override path ones with the same name and place.
			const own = Array.isArray(op.parameters) ? op.parameters : [];
			const key = (p: unknown) =>
				isObj(p) ? `${str(p.in)}:${str(p.name)}` : "";
			const ownKeys = new Set(own.map(key));
			const params = [
				...shared.filter((p) => !ownKeys.has(key(p))),
				...own,
			];
			const body = isObj(op.requestBody) ? op.requestBody : undefined;
			const responses: JsonObject = {};
			if (isObj(op.responses))
				for (const [status, r] of Object.entries(op.responses)) {
					if (!isObj(r)) continue;
					const schema = contentSchema(r.content);
					responses[status] = {
						description: str(r.description),
						...(schema !== undefined ? { schema } : {}),
					};
				}
			operations.push({
				method: method.toUpperCase(),
				path,
				summary:
					str(op.summary) || str(op.description).split("\n")[0] || "",
				operationId: str(op.operationId) || undefined,
				parameters: parametersSchema(params),
				request: body ? contentSchema(body.content) : undefined,
				responses: Object.keys(responses).length
					? responses
					: undefined,
			});
		}
	}
	if (!operations.length)
		throw new SpecError("This document has no operations under “paths”.");
	const warnings: string[] = [];
	if (resolver.external.size)
		warnings.push(
			`${resolver.external.size} reference${resolver.external.size === 1 ? "" : "s"} to other files kept as $ref (only references inside the file are resolved).`,
		);
	if (resolver.missing.size)
		warnings.push(
			`${resolver.missing.size} $ref${resolver.missing.size === 1 ? "" : "s"} point${resolver.missing.size === 1 ? "s" : ""} to nothing in the file: ${[...resolver.missing].slice(0, 3).join(", ")}.`,
		);
	if (resolver.cyclic)
		warnings.push("Recursive schemas are kept as $ref where they repeat.");
	const servers = Array.isArray(doc.servers) ? doc.servers : [];
	const baseUrl = servers
		.map((s) => (isObj(s) ? str(s.url) : ""))
		.find((u) => /^https?:\/\//.test(u));
	return {
		openapi: version,
		title: str(info.title) || "API",
		version: str(info.version),
		description: str(info.description),
		baseUrl,
		operations,
		warnings,
	};
}

// ——— Types used by imports ———

interface Field {
	name: string;
	kind: PropertyKind;
	required?: boolean;
	alwaysShow?: boolean;
}

const API_FIELDS = {
	version: { name: "Version", kind: "text", alwaysShow: true },
	baseUrl: { name: "Base URL", kind: "url" },
} satisfies Record<string, Field>;

const ENDPOINT_FIELDS = {
	method: { name: "Method", kind: "enum", required: true, alwaysShow: true },
	path: { name: "Path", kind: "text", required: true, alwaysShow: true },
	operationId: { name: "Operation ID", kind: "text" },
	parameters: { name: "Parameters", kind: "jsonSchema" },
	request: { name: "Request schema", kind: "jsonSchema" },
	responses: { name: "Responses", kind: "jsonSchema" },
} satisfies Record<string, Field>;

const METHOD_LABELS = METHODS.map((m) => m.toUpperCase());

/**
 * Finds a type by name (any case), adding it or any missing field. A field
 * whose name is taken by another kind is left alone and not filled.
 */
function ensureType<K extends string>(
	ws: Workspace,
	name: string,
	fields: Record<K, Field>,
): [Workspace, NodeType, Partial<Record<K, PropertyDef>>] {
	let type = Object.values(ws.types).find(
		(t) => t.name.trim().toLowerCase() === name.toLowerCase(),
	);
	type = type
		? { ...type, properties: [...type.properties] }
		: { id: newId(), name, properties: [] };
	const out: Partial<Record<K, PropertyDef>> = {};
	for (const [key, f] of Object.entries(fields) as [K, Field][]) {
		const i = type.properties.findIndex(
			(p) => p.name.trim().toLowerCase() === f.name.toLowerCase(),
		);
		let prop = type.properties[i];
		if (prop && prop.kind !== f.kind) continue;
		if (!prop) {
			prop = {
				id: newId(),
				name: f.name,
				kind: f.kind,
				required: f.required ?? false,
				alwaysShow: f.alwaysShow ?? false,
			};
			type.properties.push(prop);
		}
		if (f.kind === "enum" && key === "method") {
			const options: EnumOption[] = [...(prop.options ?? [])];
			for (const label of METHOD_LABELS)
				if (!options.some((o) => o.label.toUpperCase() === label))
					options.push({ id: newId(), label });
			prop = { ...prop, options };
			type.properties[i < 0 ? type.properties.length - 1 : i] = prop;
		}
		out[key] = prop;
	}
	return [{ ...ws, types: { ...ws.types, [type.id]: type } }, type, out];
}

// ——— Importing ———

export type RowStatus = "new" | "changed" | "unchanged";

export interface ImportRow {
	method: string;
	path: string;
	status: RowStatus;
	/** What changed, for "changed" rows. */
	changes: string[];
	nodeId: string;
}

export interface ImportResult {
	ws: Workspace;
	rootId: string;
	rows: ImportRow[];
	/** Endpoints under the target that the spec no longer has; they are kept. */
	missing: string[];
}

function same(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
	return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Gives types made by the import a level: APIs are beside the top one, and
 * endpoints on the lowest, which must be another.
 */
function placeTypes(
	ws0: Workspace,
	before: Workspace,
	apiId: string,
	endpointId: string,
): Workspace {
	let ws = ws0;
	if (!before.types[apiId]) {
		if (!ws.levels.length) [ws] = addLevel(ws, "API");
		ws = setTypeLevel(ws, apiId, ws.levels[0]!.id);
	}
	if (!before.types[endpointId]) {
		const api = ws.types[apiId]?.levelId;
		if (!ws.levels.length || ws.levels.at(-1)!.id === api)
			[ws] = addLevel(ws, "Endpoint");
		ws = setTypeLevel(ws, endpointId, ws.levels.at(-1)!.id);
	}
	return ws;
}

/**
 * Adds the spec as a new node, or merges it into `targetId`:
 * operations are matched by method and path; matched nodes keep their name,
 * links and status, and get the spec's latest schemas.
 */
export function importSpec(
	ws0: Workspace,
	spec: ApiSpec,
	targetId?: string,
): ImportResult {
	const [wsApi, apiType, apiProps] = ensureType(ws0, "API", API_FIELDS);
	const [wsTypes, endpointType, ep] = ensureType(
		wsApi,
		"Endpoint",
		ENDPOINT_FIELDS,
	);
	let ws = placeTypes(wsTypes, ws0, apiType.id, endpointType.id);
	let rootId: string;
	const target = targetId ? ws.nodes[targetId] : undefined;
	if (target) {
		rootId = target.id;
		if (
			target.typeIds.includes(apiType.id) &&
			apiProps.version &&
			spec.version
		)
			ws = updateNode(ws, rootId, {
				values: {
					...target.values,
					[apiProps.version.id]: spec.version,
				},
			});
	} else {
		const values: JsonObject = {};
		if (apiProps.version && spec.version)
			values[apiProps.version.id] = spec.version;
		if (apiProps.baseUrl && spec.baseUrl)
			values[apiProps.baseUrl.id] = spec.baseUrl;
		[ws, rootId] = addNode(ws, {
			name: spec.title,
			description: spec.description,
			typeIds: [apiType.id],
			values,
		});
	}
	const methodOf = (value: JsonValue | undefined) =>
		ep.method?.options?.find((o) => o.id === value)?.label.toUpperCase();
	// Existing endpoints under the root, by "METHOD path".
	const existing = new Map<string, string>();
	if (ep.method && ep.path)
		for (const id of kidsOf(indexGraph(ws), rootId)) {
			const node = ws.nodes[id]!;
			const m = methodOf(node.values[ep.method.id]);
			const p = node.values[ep.path.id];
			if (m && typeof p === "string") existing.set(`${m} ${p}`, node.id);
		}
	const rows: ImportRow[] = [];
	const seen = new Set<string>();
	for (const op of spec.operations) {
		const key = `${op.method} ${op.path}`;
		seen.add(key);
		const values: JsonObject = {};
		const set = (
			prop: PropertyDef | undefined,
			v: JsonValue | undefined,
		) => {
			if (prop && v !== undefined) values[prop.id] = v;
		};
		const option = ep.method?.options?.find(
			(o) => o.label.toUpperCase() === op.method,
		);
		set(ep.method, option?.id);
		set(ep.path, op.path);
		set(ep.operationId, op.operationId);
		set(ep.parameters, op.parameters);
		set(ep.request, op.request);
		set(ep.responses, op.responses);
		const nodeId = existing.get(key);
		const node = nodeId ? ws.nodes[nodeId] : undefined;
		if (!node) {
			let id: string;
			[ws, id] = addNode(
				ws,
				{
					name: key,
					description: op.summary,
					typeIds: [endpointType.id],
					values,
				},
				rootId,
			);
			rows.push({
				method: op.method,
				path: op.path,
				status: "new",
				changes: [],
				nodeId: id,
			});
			continue;
		}
		const changes: string[] = [];
		const compare: [PropertyDef | undefined, string][] = [
			[ep.operationId, "operation ID"],
			[ep.parameters, "parameters"],
			[ep.request, "request schema"],
			[ep.responses, "responses"],
		];
		for (const [prop, label] of compare)
			if (prop && !same(node.values[prop.id], values[prop.id]))
				changes.push(label);
		// Only fill in what the spec owns; the user's own values stay.
		const merged = { ...node.values };
		for (const [prop] of compare) {
			if (!prop) continue;
			if (values[prop.id] === undefined) delete merged[prop.id];
			else merged[prop.id] = values[prop.id]!;
		}
		ws = updateNode(addNodeType(ws, node.id, endpointType.id), node.id, {
			description: node.description || op.summary,
			values: merged,
		});
		rows.push({
			method: op.method,
			path: op.path,
			status: changes.length ? "changed" : "unchanged",
			changes,
			nodeId: node.id,
		});
	}
	const missing = [...existing]
		.filter(([k]) => !seen.has(k))
		.map(([, id]) => id);
	return { ws, rootId, rows, missing };
}

/** Nodes worth offering as merge targets: same name as the spec, or holding its endpoints. */
export function mergeCandidates(ws: Workspace, spec: ApiSpec): string[] {
	const title = spec.title.trim().toLowerCase();
	const keys = new Set(spec.operations.map((o) => `${o.method} ${o.path}`));
	const score = new Map<string, number>();
	const matched = new Set<string>();
	const idx = indexGraph(ws);
	const add = (id: string, n: number) =>
		score.set(id, (score.get(id) ?? 0) + n);
	for (const node of Object.values(ws.nodes)) {
		if (node.name.trim().toLowerCase() === title) add(node.id, 2);
		const homes = homesOf(idx, node.id);
		if (!homes.length) continue;
		const byName = (type: NodeType, n: string) =>
			type.properties.find((p) => p.name.trim().toLowerCase() === n);
		const type = nodeTypes(ws, node).find(
			(t) => byName(t, "method") && byName(t, "path"),
		);
		const m = type && byName(type, "method");
		const p = type && byName(type, "path");
		if (!m || !p) continue;
		const v = node.values[m.id];
		const method = (
			m.options?.find((o) => o.id === v)?.label ?? ""
		).toUpperCase();
		if (!keys.has(`${method} ${String(node.values[p.id])}`)) continue;
		// Any matching endpoint counts 1; more matches rank higher.
		for (const home of homes) {
			if (!matched.has(home)) add(home, 1);
			matched.add(home);
			add(home, 1 / keys.size);
		}
	}
	return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
