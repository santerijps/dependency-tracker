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
	typeId?: string;
	/** The `has` relationship: a node has at most one parent. */
	parentId?: string;
	values: Record<string, PropertyValue>;
}

/** The outcome of one `requires` link. */
export type LinkState = "met" | "warning" | "blocked" | "unknown";

/** The `requires` relationship: `from` (dependent) requires `to` (dependency). */
export interface RequiresLink {
	id: string;
	from: string;
	to: string;
	needs: string;
	/** Set when the user chose "Keep as is" on a rough link. */
	roughAccepted?: boolean;
}

export interface Workspace {
	id: string;
	name: string;
	nodes: Record<string, GraphNode>;
	links: Record<string, RequiresLink>;
	types: Record<string, NodeType>;
}
