import { nodeTypes } from "./schema";
import type { GraphNode, JsonValue, NodeType, Workspace } from "./types";

type JsonObject = { [key: string]: JsonValue };

/** One line of the spec view: a parameter, or a property of a body. */
export interface SpecField {
	name: string;
	/** In plain words, e.g. "list of objects" or "string or null". */
	type: string;
	required: boolean;
	description: string;
	/** Defaults and limits, e.g. "Default: 20", "From 1 to 100". */
	notes: string[];
	/** The allowed values, when there is a fixed set. */
	options: string[];
	children: SpecField[];
}

export interface ParameterGroup {
	title: string;
	fields: SpecField[];
}

export interface ResponseView {
	status: string;
	description: string;
	/** Unset when the response has no body. */
	body?: SpecField;
}

export interface EndpointView {
	method: string;
	path: string;
	parameters: ParameterGroup[];
	request?: SpecField;
	/** What to expect when it works. */
	responses: ResponseView[];
	errors: ResponseView[];
}

/** The type's fields that the view shows, as named by the OpenAPI import. */
const SCHEMA_FIELDS = ["parameters", "request schema", "responses"];

export function isSpecField(prop: { name: string; kind: string }): boolean {
	return (
		prop.kind === "jsonSchema" &&
		SCHEMA_FIELDS.includes(prop.name.trim().toLowerCase())
	);
}

function isObj(v: unknown): v is JsonObject {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
	return typeof v === "string" ? v.trim() : "";
}

function list(v: JsonValue | undefined): JsonValue[] {
	return Array.isArray(v) ? v : [];
}

function text(v: JsonValue): string {
	return typeof v === "string" ? v : JSON.stringify(v);
}

/** Joins an `allOf` into the one object it describes. */
function flatten(schema: JsonObject): JsonObject {
	const parts = list(schema.allOf).filter(isObj).map(flatten);
	if (!parts.length) return schema;
	const { allOf: _, ...own } = schema;
	const out: JsonObject = {};
	const properties: JsonObject = {};
	const required: JsonValue[] = [];
	for (const part of [...parts, own]) {
		Object.assign(out, part);
		if (isObj(part.properties)) Object.assign(properties, part.properties);
		required.push(...list(part.required));
	}
	if (Object.keys(properties).length) out.properties = properties;
	if (required.length) out.required = required;
	return out;
}

const PLURAL: Record<string, string> = {
	object: "objects",
	string: "strings",
	integer: "integers",
	number: "numbers",
	boolean: "booleans",
};

function plural(type: string): string {
	if (type === "anything") return type;
	const [first = "", ...rest] = type.split(/(?=[ ,])/);
	if (first === "list") return `lists${rest.join("")}`;
	return (PLURAL[first] ?? first) + rest.join("");
}

function range(
	min: JsonValue | undefined,
	max: JsonValue | undefined,
	unit = "",
): string[] {
	const lo = typeof min === "number" ? min : undefined;
	const hi = typeof max === "number" ? max : undefined;
	const of = (n: number) => (unit && n === 1 ? unit.replace(/s$/, "") : unit);
	if (lo !== undefined && hi !== undefined)
		return lo === hi
			? [`Exactly ${lo}${of(lo)}`]
			: [`From ${lo} to ${hi}${of(hi)}`];
	// "At least 0 characters" says nothing.
	if (lo !== undefined && !(unit && lo === 0))
		return [`At least ${lo}${of(lo)}`];
	if (hi !== undefined) return [`At most ${hi}${of(hi)}`];
	return [];
}

function notesOf(s: JsonObject): string[] {
	const out: string[] = [];
	if (s.deprecated === true) out.push("Deprecated");
	if (s.readOnly === true) out.push("Read only");
	if (s.writeOnly === true) out.push("Write only");
	if (s.default !== undefined)
		out.push(`Default: ${s.default === "" ? "empty" : text(s.default)}`);
	// OpenAPI 3.0 has a flag beside the limit; 3.1 has the limit itself.
	const above = s.exclusiveMinimum === true ? s.minimum : s.exclusiveMinimum;
	const below = s.exclusiveMaximum === true ? s.maximum : s.exclusiveMaximum;
	out.push(
		...range(
			s.exclusiveMinimum === true ? undefined : s.minimum,
			s.exclusiveMaximum === true ? undefined : s.maximum,
		),
	);
	if (typeof above === "number") out.push(`More than ${above}`);
	if (typeof below === "number") out.push(`Less than ${below}`);
	if (typeof s.multipleOf === "number")
		out.push(`A multiple of ${s.multipleOf}`);
	out.push(...range(s.minLength, s.maxLength, " characters"));
	out.push(...range(s.minItems, s.maxItems, " items"));
	if (str(s.pattern)) out.push(`Matches ${str(s.pattern)}`);
	const example = s.example ?? list(s.examples)[0];
	if (
		example !== undefined &&
		example !== null &&
		typeof example !== "object"
	)
		out.push(`Such as ${text(example)}`);
	return out;
}

/** What a schema is, before it is given a name. */
type Shape = Pick<SpecField, "type" | "notes" | "options" | "children">;

const ANYTHING: Shape = {
	type: "anything",
	notes: [],
	options: [],
	children: [],
};

function orNull(shape: Shape): Shape {
	return / or null\b/.test(shape.type) || shape.type === "anything"
		? shape
		: { ...shape, type: `${shape.type} or null` };
}

/** `oneOf` / `anyOf`: a list of types, or one row per shape for objects. */
function shapeOfVariants(variants: JsonValue[]): Shape {
	const isNull = (v: JsonValue) => isObj(v) && v.type === "null";
	const real = variants.filter((v) => !isNull(v));
	const nullable = real.length < variants.length;
	const wrap = (s: Shape) => (nullable ? orNull(s) : s);
	if (!real.length) return { ...ANYTHING, type: "null" };
	if (real.length === 1) return wrap(shapeOf(real[0]!));
	const shapes = real.map(shapeOf);
	if (shapes.every((s) => !s.children.length))
		return wrap({
			type: [...new Set(shapes.map((s) => s.type))].join(" or "),
			notes: [],
			options: shapes.flatMap((s) => s.options),
			children: [],
		});
	return wrap({
		type: `one of ${real.length} options`,
		notes: [],
		options: [],
		children: real.map((v, i) =>
			field((isObj(v) && str(v.title)) || `Option ${i + 1}`, v, true),
		),
	});
}

function shapeOf(value: JsonValue): Shape {
	if (!isObj(value)) return ANYTHING;
	const s = flatten(value);
	const notes = notesOf(s);
	if (typeof s.$ref === "string") {
		// The import leaves a reference only where it could not be followed:
		// an object inside itself, another file, or a broken link.
		const name = s.$ref.split(/[/#]/).pop() || s.$ref;
		return {
			type: name,
			notes: [
				s.$ref.startsWith("#")
					? `Same as ${name} in the spec, not opened here`
					: `Defined in another file: ${s.$ref}`,
			],
			options: [],
			children: [],
		};
	}
	const variants = [...list(s.oneOf), ...list(s.anyOf)];
	if (variants.length && !isObj(s.properties)) {
		const shape = shapeOfVariants(variants);
		const out = { ...shape, notes: [...notes, ...shape.notes] };
		return s.nullable === true ? orNull(out) : out;
	}
	const types = (Array.isArray(s.type) ? s.type : [s.type]).filter(
		(t): t is string => typeof t === "string",
	);
	const nullable = s.nullable === true || types.includes("null");
	let named = types.filter((t) => t !== "null");
	if (!named.length) {
		if (isObj(s.properties) || s.additionalProperties !== undefined)
			named = ["object"];
		else if (s.items !== undefined) named = ["array"];
		else if (s.enum !== undefined || s.const !== undefined)
			named = [typeof (s.const ?? list(s.enum).find((v) => v !== null))];
	}
	let options =
		s.const !== undefined
			? [text(s.const)]
			: list(s.enum)
					.filter((v) => v !== null)
					.map(text);
	let children: SpecField[] = [];
	const words = named.map((t) => {
		if (t === "array") {
			if (s.items === undefined) return "list";
			const item = shapeOf(s.items);
			children = [...children, ...item.children];
			options = [...options, ...item.options];
			const itemNotes = item.notes.map((n) => `Each: ${n}`);
			// A reference's note is about the shape, not about each value.
			notes.push(
				...(isObj(s.items) && s.items.$ref ? item.notes : itemNotes),
			);
			return `list of ${plural(item.type)}`;
		}
		if (t === "object") {
			children = [...children, ...propertiesOf(s)];
			const extra = s.additionalProperties;
			if (!isObj(s.properties) && isObj(extra)) {
				const each = shapeOf(extra);
				children = [...children, ...each.children];
				options = [...options, ...each.options];
				return `map of ${plural(each.type)}`;
			}
			return "object";
		}
		return t;
	});
	if (!words.length) return { ...ANYTHING, notes };
	let type = words.join(" or ");
	if (nullable) type += " or null";
	if (str(s.format)) type += `, ${str(s.format)}`;
	return { type, notes, options, children };
}

function propertiesOf(schema: JsonObject): SpecField[] {
	if (!isObj(schema.properties)) return [];
	const required = new Set(list(schema.required));
	return Object.entries(schema.properties).map(([name, s]) =>
		field(name, s, required.has(name)),
	);
}

function field(name: string, schema: JsonValue, required: boolean): SpecField {
	const s = isObj(schema) ? flatten(schema) : {};
	return { name, required, description: str(s.description), ...shapeOf(s) };
}

const PLACES: [place: string, title: string][] = [
	["path", "Path"],
	["query", "Query"],
	["header", "Headers"],
	["cookie", "Cookies"],
];

function parameterGroups(value: JsonValue | undefined): ParameterGroup[] {
	if (!isObj(value) || !isObj(value.properties)) return [];
	const { properties } = value;
	const place = (name: string) => {
		const p = properties[name];
		return isObj(p) ? str(p["x-in"]) : "";
	};
	const fields = propertiesOf(value);
	const known = PLACES.map(([p]) => p);
	return [
		...PLACES.map(([p, title]) => ({
			title,
			fields: fields.filter((f) => place(f.name) === p),
		})),
		{
			title: "Parameters",
			fields: fields.filter((f) => !known.includes(place(f.name))),
		},
	].filter((g) => g.fields.length);
}

function responseViews(
	value: JsonValue | undefined,
): Pick<EndpointView, "responses" | "errors"> {
	const all: ResponseView[] = Object.entries(isObj(value) ? value : {}).map(
		([status, r]) => ({
			status,
			description: isObj(r) ? str(r.description) : "",
			...(isObj(r) && r.schema !== undefined
				? { body: field("Body", r.schema, true) }
				: {}),
		}),
	);
	const rank = (r: ResponseView) => (r.status.startsWith("2") ? 0 : 1);
	const works = all
		.filter((r) => /^[123]/.test(r.status))
		.sort((a, b) => rank(a) - rank(b));
	// With nothing else declared, "default" is the answer, not an error.
	if (!works.length) works.push(...all.filter((r) => r.status === "default"));
	return { responses: works, errors: all.filter((r) => !works.includes(r)) };
}

/** Reads a node's stored schemas; undefined when it has none to show. */
export function endpointView(
	ws: Workspace,
	node: GraphNode,
): EndpointView | undefined {
	for (const type of nodeTypes(ws, node)) {
		const view = typeView(type, node);
		if (view) return view;
	}
	return undefined;
}

/** What the properties of one of the node's types say about an endpoint. */
function typeView(type: NodeType, node: GraphNode): EndpointView | undefined {
	const prop = (name: string) =>
		type.properties.find((p) => p.name.trim().toLowerCase() === name);
	const [parameters, request, responses] = SCHEMA_FIELDS.map((name) => {
		const p = prop(name);
		return p?.kind === "jsonSchema" ? node.values[p.id] : undefined;
	});
	if (!isObj(parameters) && !isObj(request) && !isObj(responses))
		return undefined;
	const method = prop("method");
	const verb = method && node.values[method.id];
	const path = prop("path");
	return {
		method: (
			method?.options?.find((o) => o.id === verb)?.label ?? str(verb)
		).toUpperCase(),
		path: path ? str(node.values[path.id]) : "",
		parameters: parameterGroups(parameters),
		...(isObj(request) ? { request: field("Body", request, true) } : {}),
		...responseViews(responses),
	};
}

/** Objects this small stay open: folding would hide more than it saves. */
const SMALL = 3;

/** Whether a row starts folded: below the second level, unless it is small. */
export function startsFolded(f: SpecField, depth: number): boolean {
	return (
		depth >= 1 &&
		f.children.length > 0 &&
		(f.children.length > SMALL ||
			f.children.some((c) => c.children.length > 0))
	);
}

/** Whether anything under these fields starts folded. */
export function hasFolded(fields: SpecField[], depth = 0): boolean {
	return fields.some(
		(f) => startsFolded(f, depth) || hasFolded(f.children, depth + 1),
	);
}

export interface SpecRow {
	/** Stable within one body, e.g. "0.2.1". */
	key: string;
	depth: number;
	field: SpecField;
	/** Names of the objects around it, outermost first. */
	inside: string[];
	/** Set only on rows that can be folded. */
	open?: boolean;
}

/** The rows to show. `open` holds the unfolded keys; "all" unfolds everything. */
export function specRows(
	fields: SpecField[],
	open: ReadonlySet<string> | "all",
): SpecRow[] {
	const rows: SpecRow[] = [];
	const walk = (fs: SpecField[], inside: string[], prefix: string) => {
		fs.forEach((f, i) => {
			const key = `${prefix}${i}`;
			const depth = inside.length;
			const folds = startsFolded(f, depth);
			const isOpen = !folds || open === "all" || open.has(key);
			rows.push({
				key,
				depth,
				field: f,
				inside,
				...(folds ? { open: isOpen } : {}),
			});
			if (isOpen) walk(f.children, [...inside, f.name], `${key}.`);
		});
	};
	walk(fields, [], "");
	return rows;
}

/** The keys of every row that can be folded. */
export function foldableKeys(fields: SpecField[]): string[] {
	return specRows(fields, "all")
		.filter((r) => r.open !== undefined)
		.map((r) => r.key);
}
