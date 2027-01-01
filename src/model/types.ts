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
	/** The level of nodes whose first type this is. Unset: No level. */
	levelId?: string;
}

/** A named step in the workspace's ordered list, top first. */
export interface Level {
	id: string;
	name: string;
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
	values: Record<string, PropertyValue>;
}

/** The outcome of one link that can block. "met" is shown as "Ready". */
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

/** How finished a node is, in words: the states of its progress. */
export type Progress = "done" | "partial" | "notDone" | "unknown";

/** The target's progress is one of these, whatever its types. */
export interface ProgressClause {
	kind: "progress";
	id: string;
	is: Progress[];
}

export type RuleItem = Clause | ProgressClause | Group;

export interface Group {
	kind: "group";
	id: string;
	/** "all": every item must hold (AND); "any": at least one (OR). */
	match: "all" | "any";
	items: RuleItem[];
}

export type RuleOutcome = "met" | "warning" | "blocked";

export interface Rule {
	id: string;
	when: Group;
	then: RuleOutcome;
}

export type LineColor =
	"grey" | "blue" | "purple" | "teal" | "pink" | "brown" | "olive" | "indigo";

/** A kind of link. Its three switches say all that it does. */
export interface Relationship {
	/** Built in: "contains", "depends-on" and "relates-to". */
	id: string;
	/** As in "A contains B". */
	name: string;
	/** As in "B is part of A"; the name itself when it is the same both ways. */
	backwards: string;
	bothWays?: boolean;
	/** The second node can block the first. */
	blocks: boolean;
	/** Closing the first node hides the second: the first is a home of the second. */
	hides: boolean;
	/** The second's progress counts towards the first's. */
	counts: boolean;
	/** Links of this relationship may not form a circle. */
	noCircles?: boolean;
	/** The types it goes from and to. Unset: any. */
	fromTypeIds?: string[];
	toTypeIds?: string[];
	/** For links without rules of their own. */
	rules?: Rule[];
	fallback?: RuleOutcome;
	/** Dashed isn't offered: it is for lines that moved up from hidden nodes. */
	line: { color: LineColor; style: "solid" | "dotted" };
}

/** `from —relationship→ to`, such as "Checkout depends on Payments". */
export interface Link {
	id: string;
	relationshipId: string;
	from: string;
	to: string;
	note: string;
	/** Set when the user chose "Keep as is" on a rough link. */
	roughAccepted?: boolean;
	/** Checked in order; the first that matches decides the link's state. */
	rules?: Rule[];
	/** When no rule matches. Unset: the target's progress decides, as without rules. */
	fallback?: RuleOutcome;
}

/** Stands for the nodes whose main type has no level, in a list of level ids. */
export const NO_LEVEL = "none";

export type LevelChoice =
	| { downTo: string }
	/** Level ids, or NO_LEVEL. */
	| { only: string[] };

/** A saved choice of what the map shows. */
export interface View {
	id: string;
	name: string;
	levels: LevelChoice;
	hiddenTypeIds: string[];
	hiddenRelationshipIds: string[];
}

export interface Workspace {
	id: string;
	name: string;
	/** Top first. */
	levels: Level[];
	types: Record<string, NodeType>;
	relationships: Record<string, Relationship>;
	nodes: Record<string, GraphNode>;
	links: Record<string, Link>;
	views: View[];
}
