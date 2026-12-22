export type PropertyKind =
	| "text"
	| "longText"
	| "number"
	| "boolean"
	| "enum"
	| "multiEnum"
	| "date"
	| "url"
	| "jsonSchema";

/** What a status option means for anything that depends on the node. */
export type StatusMeaning = "done" | "partial" | "notDone";

export interface EnumOption {
	id: string;
	label: string;
	/** Only used when the property is the type's status property. */
	meaning?: StatusMeaning;
}

export interface PropertyDef {
	id: string;
	name: string;
	kind: PropertyKind;
	required: boolean;
	alwaysShow: boolean;
	options?: EnumOption[];
	min?: number;
	max?: number;
}

export interface NodeType {
	id: string;
	name: string;
	properties: PropertyDef[];
	statusPropertyId?: string;
	/** A default type: nodes the user creates start with it. */
	addToNew?: boolean;
}

export type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| { [key: string]: JsonValue };

/** enum: option id; multiEnum: option ids; date: "YYYY-MM-DD"; jsonSchema: parsed JSON. */
export type PropertyValue = JsonValue;

export interface GraphNode {
	id: string;
	name: string;
	description: string;
	/** The types it is made of, most specific first. Without any it is a base node. */
	typeIds: string[];
	/** The `has` relationship: a node has at most one parent. */
	parentId?: string;
	values: Record<string, PropertyValue>;
}

/** The outcome of one `requires` link. */
export type LinkState = "met" | "warning" | "blocked" | "unknown";

export type Operator =
	| "eq"
	| "neq"
	| "in"
	| "notIn"
	| "lt"
	| "lte"
	| "gt"
	| "gte"
	| "before"
	| "after"
	| "contains"
	| "empty"
	| "set";

/** What a clause compares against: a fixed value or a property of the dependent node. */
export type Operand =
	| { from: "value"; value?: PropertyValue }
	| { from: "dependent"; propertyId?: string };

/** `target.<property> <operator> <operand>`. */
export interface Clause {
	kind: "clause";
	id: string;
	/** A property of the target's type; unset while the clause is being built. */
	propertyId?: string;
	op: Operator;
	operand: Operand;
}

export interface Group {
	kind: "group";
	id: string;
	/** "all": every item must hold (AND); "any": at least one (OR). */
	match: "all" | "any";
	items: (Clause | Group)[];
}

export type RuleOutcome = "met" | "warning" | "blocked";

export interface Rule {
	id: string;
	when: Group;
	then: RuleOutcome;
}

/** The `requires` relationship: `from` (dependent) requires `to` (dependency). */
export interface RequiresLink {
	id: string;
	from: string;
	to: string;
	needs: string;
	/** Set when the user chose "Keep as is" on a rough link. */
	roughAccepted?: boolean;
	/** Checked in order; the first that matches decides the link's state. */
	rules?: Rule[];
	/** When no rule matches. Unset: the target's status decides, as without rules. */
	fallback?: RuleOutcome;
}

export interface Workspace {
	id: string;
	name: string;
	nodes: Record<string, GraphNode>;
	links: Record<string, RequiresLink>;
	types: Record<string, NodeType>;
}
