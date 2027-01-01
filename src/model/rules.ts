import { newId } from "./id";
import { isEmpty, nodeProperties } from "./schema";
import type {
	Clause,
	Group,
	Link,
	Operand,
	Operator,
	Progress,
	ProgressClause,
	PropertyDef,
	PropertyKind,
	PropertyValue,
	Rule,
	RuleItem,
	RuleOutcome,
	Workspace,
} from "./types";

export const OP_LABEL: Record<Operator, string> = {
	eq: "equals",
	neq: "doesn’t equal",
	in: "is one of",
	notIn: "is not one of",
	lt: "<",
	lte: "≤",
	gt: ">",
	gte: "≥",
	before: "is before",
	after: "is after",
	contains: "contains",
	empty: "is empty",
	set: "is set",
};

export const OPERATORS: Record<PropertyKind, Operator[]> = {
	text: ["eq", "neq", "contains", "empty", "set"],
	longText: ["contains", "empty", "set"],
	url: ["eq", "neq", "contains", "empty", "set"],
	number: ["eq", "neq", "lt", "lte", "gt", "gte", "empty", "set"],
	boolean: ["eq", "empty", "set"],
	enum: ["eq", "neq", "in", "notIn", "empty", "set"],
	multiEnum: ["contains", "empty", "set"],
	date: ["eq", "before", "after", "empty", "set"],
	jsonSchema: ["empty", "set"],
};

export const OUTCOME_LABEL: Record<RuleOutcome, string> = {
	met: "Ready",
	warning: "Warning",
	blocked: "Blocked",
};

export const PROGRESS_LABEL: Record<Progress, string> = {
	done: "done",
	partial: "in progress",
	notDone: "not started",
	unknown: "unknown",
};

/** What rules look at: the two ends of a link, and how finished the second is. */
export interface RuleContext {
	link: Pick<Link, "from" | "to"> & {
		/** A relationship's rules name properties of types that an end may not have; those count as empty. */
		anyType?: boolean;
	};
	progress: Progress;
}

/** Operators that compare against something. */
export function takesOperand(op: Operator): boolean {
	return op !== "empty" && op !== "set";
}

/** Operators whose operand is a list of options. */
export function takesList(op: Operator): boolean {
	return op === "in" || op === "notIn";
}

const TEXTISH: PropertyKind[] = ["text", "longText", "url", "enum"];

/** Kinds of dependent property that can stand on the right of a clause. */
export function comparableKinds(kind: PropertyKind): PropertyKind[] {
	switch (kind) {
		case "number":
			return ["number"];
		case "date":
			return ["date"];
		case "boolean":
			return ["boolean"];
		case "jsonSchema":
			return [];
		default:
			return TEXTISH;
	}
}

// ——— Building ———

export function newClause(): Clause {
	return {
		kind: "clause",
		id: newId(),
		op: "eq",
		operand: { from: "value" },
	};
}

export function newProgressClause(): ProgressClause {
	return { kind: "progress", id: newId(), is: ["done"] };
}

export function newGroup(match: Group["match"] = "all"): Group {
	return { kind: "group", id: newId(), match, items: [newClause()] };
}

export function newRule(then: RuleOutcome = "met"): Rule {
	return { id: newId(), when: newGroup(), then };
}

/**
 * Replaces the item with `id` anywhere in the tree by `fn(item)`; `null`
 * removes it. Groups left empty by a removal stay, so the user sees them.
 */
export function mapItem(
	group: Group,
	id: string,
	fn: (item: RuleItem) => RuleItem | null,
): Group {
	if (group.id === id) {
		const out = fn(group);
		return out?.kind === "group" ? out : group;
	}
	const items: RuleItem[] = [];
	for (const item of group.items) {
		if (item.id === id) {
			const out = fn(item);
			if (out) items.push(out);
		} else if (item.kind === "group") items.push(mapItem(item, id, fn));
		else items.push(item);
	}
	return { ...group, items };
}

/** A clause whose property changed: keeps what still makes sense. */
export function retarget(
	clause: Clause,
	prop: PropertyDef | undefined,
): Clause {
	const ops = prop ? OPERATORS[prop.kind] : [];
	const op = ops.includes(clause.op) ? clause.op : (ops[0] ?? "eq");
	return {
		...clause,
		propertyId: prop?.id,
		op,
		operand: { from: "value" },
	};
}

// ——— Evaluating ———

type Plain = string | number | boolean | string[];

/** A value made comparable across types: options become their labels. */
function plain(
	prop: PropertyDef,
	value: PropertyValue | undefined,
): Plain | undefined {
	if (isEmpty(value)) return undefined;
	const label = (id: unknown) =>
		prop.options?.find((o) => o.id === id)?.label ?? String(id);
	if (prop.kind === "enum") return label(value);
	if (prop.kind === "multiEnum")
		return Array.isArray(value) ? value.map(label) : undefined;
	if (typeof value === "string" || typeof value === "number") return value;
	if (typeof value === "boolean") return value;
	return undefined;
}

function norm(v: Plain): Plain {
	if (typeof v === "string") return v.trim().toLowerCase();
	if (Array.isArray(v)) return v.map((x) => x.trim().toLowerCase());
	return v;
}

function equal(a: Plain, b: Plain): boolean {
	const x = norm(a);
	const y = norm(b);
	if (Array.isArray(x) || Array.isArray(y))
		return JSON.stringify(x) === JSON.stringify(y);
	return x === y;
}

function propertyOf(
	ws: Workspace,
	link: RuleContext["link"],
	end: "from" | "to",
	propertyId: string | undefined,
): PropertyDef | undefined {
	const fits = (p: PropertyDef) => p.id === propertyId;
	const own = nodeProperties(ws, ws.nodes[link[end]]).find(fits);
	if (own || !link.anyType) return own;
	return Object.values(ws.types)
		.flatMap((t) => t.properties)
		.find(fits);
}

export function targetProperty(
	ws: Workspace,
	link: RuleContext["link"],
	propertyId: string | undefined,
): PropertyDef | undefined {
	return propertyOf(ws, link, "to", propertyId);
}

export function dependentProperty(
	ws: Workspace,
	link: RuleContext["link"],
	propertyId: string | undefined,
): PropertyDef | undefined {
	return propertyOf(ws, link, "from", propertyId);
}

/** The right-hand side, or undefined when it is missing or unset. */
function operandValue(
	ws: Workspace,
	link: RuleContext["link"],
	prop: PropertyDef,
	operand: Operand,
): Plain | undefined | "incomplete" {
	if (operand.from === "dependent") {
		const dep = dependentProperty(ws, link, operand.propertyId);
		if (!dep) return "incomplete";
		return plain(dep, ws.nodes[link.from]?.values[dep.id]);
	}
	if (isEmpty(operand.value)) return "incomplete";
	// A list of options ("is one of"): each becomes its label.
	if (Array.isArray(operand.value) && prop.kind !== "multiEnum")
		return plain({ ...prop, kind: "multiEnum" }, operand.value);
	if (prop.kind === "multiEnum")
		return plain({ ...prop, kind: "enum" }, operand.value);
	return plain(prop, operand.value);
}

export type ClauseResult = boolean | "incomplete";

export function clauseResult(
	ws: Workspace,
	link: RuleContext["link"],
	clause: Clause,
): ClauseResult {
	const prop = targetProperty(ws, link, clause.propertyId);
	if (!prop || !OPERATORS[prop.kind].includes(clause.op)) return "incomplete";
	const raw = ws.nodes[link.to]?.values[prop.id];
	if (clause.op === "empty") return isEmpty(raw);
	if (clause.op === "set") return !isEmpty(raw);
	const right = operandValue(ws, link, prop, clause.operand);
	if (right === "incomplete") return "incomplete";
	const left = plain(prop, raw);
	// Nothing to compare: the condition can't be shown to hold.
	if (left === undefined || right === undefined) return false;
	switch (clause.op) {
		case "eq":
			return equal(left, right);
		case "neq":
			return !equal(left, right);
		case "in":
		case "notIn": {
			const list = Array.isArray(right) ? right : [right];
			const hit = list.some((r) => equal(left, r));
			return clause.op === "in" ? hit : !hit;
		}
		case "contains": {
			const l = norm(left);
			const r = norm(right);
			if (Array.isArray(l)) return l.includes(String(r));
			return typeof l === "string" && l.includes(String(r));
		}
		case "lt":
		case "lte":
		case "gt":
		case "gte":
		case "before":
		case "after": {
			if (typeof left !== typeof right || Array.isArray(left))
				return false;
			const a = left as number | string;
			const b = right as number | string;
			if (clause.op === "lt" || clause.op === "before") return a < b;
			if (clause.op === "lte") return a <= b;
			if (clause.op === "gt" || clause.op === "after") return a > b;
			return a >= b;
		}
	}
	return false;
}

export function itemResult(
	ws: Workspace,
	on: RuleContext,
	item: RuleItem,
): ClauseResult {
	if (item.kind === "group") return groupResult(ws, on, item);
	if (item.kind === "progress")
		return item.is.length ? item.is.includes(on.progress) : "incomplete";
	return clauseResult(ws, on.link, item);
}

export function groupResult(
	ws: Workspace,
	on: RuleContext,
	group: Group,
): ClauseResult {
	if (group.items.length === 0) return "incomplete";
	const results = group.items.map((item) => itemResult(ws, on, item));
	// An unfinished rule never matches, so a half-built rule changes nothing.
	if (results.includes("incomplete")) return "incomplete";
	return group.match === "all"
		? results.every(Boolean)
		: results.some(Boolean);
}

export interface RuleVerdict {
	/** Undefined when there are no rules, or none match and there is no fallback. */
	outcome?: RuleOutcome;
	/** Index of the matching rule; -1 when the fallback decided. */
	hit?: number;
}

export function applyRules(
	ws: Workspace,
	on: RuleContext,
	{ rules = [], fallback }: { rules?: Rule[]; fallback?: RuleOutcome },
): RuleVerdict {
	if (rules.length === 0) return {};
	for (const [i, rule] of rules.entries())
		if (groupResult(ws, on, rule.when) === true)
			return { outcome: rule.then, hit: i };
	return fallback ? { outcome: fallback, hit: -1 } : {};
}

// ——— Describing ———

function plainText(v: Plain | undefined): string {
	if (v === undefined) return "nothing";
	if (Array.isArray(v)) return v.join(", ") || "nothing";
	if (typeof v === "boolean") return v ? "yes" : "no";
	return String(v);
}

/**
 * A clause in words with the values it saw, phrased for when it holds:
 * "Staging is Deployed", "API version 3.2 ≥ Min inventory API 3".
 */
export function describeClause(
	ws: Workspace,
	link: RuleContext["link"],
	clause: Clause,
): string {
	const prop = targetProperty(ws, link, clause.propertyId);
	if (!prop) return "a property that no longer exists";
	const name = prop.name || "Unnamed";
	const left = plainText(plain(prop, ws.nodes[link.to]?.values[prop.id]));
	if (clause.op === "empty") return `${name} is empty`;
	if (clause.op === "set") return `${name} is ${left}`;
	let right: string;
	if (clause.operand.from === "dependent") {
		const dep = dependentProperty(ws, link, clause.operand.propertyId);
		right = dep
			? `${dep.name} ${plainText(plain(dep, ws.nodes[link.from]?.values[dep.id]))}`
			: "a removed property";
	} else {
		const r = operandValue(ws, link, prop, clause.operand);
		right = r === "incomplete" ? "…" : plainText(r);
	}
	switch (clause.op) {
		case "eq":
		case "in":
			return `${name} is ${left}`;
		case "neq":
			return `${name} is ${left}, not ${right}`;
		case "notIn":
			return `${name} is ${left}, not one of ${right}`;
		case "contains":
			return `${name} “${left}” contains “${right}”`;
		default:
			return `${name} ${left} ${OP_LABEL[clause.op]} ${right}`;
	}
}

/** The clauses that made a rule match, flattened, for "why" text. */
export function matchingClauses(
	ws: Workspace,
	on: RuleContext,
	group: Group,
): string[] {
	const out: string[] = [];
	for (const item of group.items) {
		if (itemResult(ws, on, item) !== true) continue;
		if (item.kind === "group") out.push(...matchingClauses(ws, on, item));
		else if (item.kind === "progress")
			out.push(
				`${ws.nodes[on.link.to]?.name || "Untitled"} is ${PROGRESS_LABEL[on.progress]}`,
			);
		else out.push(describeClause(ws, on.link, item));
	}
	return out;
}
