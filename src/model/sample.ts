import {
	builtInRelationships,
	CONTAINS,
	DEPENDS_ON,
	RELATES_TO,
} from "./relationships";
import type {
	GraphNode,
	Link,
	NodeType,
	PropertyValue,
	Rule,
	StatusMeaning,
	Workspace,
} from "./types";

function statusType(
	id: string,
	name: string,
	options: [string, StatusMeaning][],
	extra: NodeType["properties"] = [],
) {
	const type: NodeType = {
		id,
		name,
		statusPropertyId: `${id}-status`,
		properties: [
			{
				id: `${id}-status`,
				name: "Status",
				kind: "enum",
				required: true,
				alwaysShow: true,
				options: options.map(([label, meaning]) => ({
					id: label.toLowerCase().replace(/\s+/g, "-"),
					label,
					meaning,
				})),
			},
			...extra,
		],
	};
	return type;
}

const deploy = [
	{ id: "not-deployed", label: "Not deployed" },
	{ id: "deployed", label: "Deployed" },
];

const TYPES: NodeType[] = [
	statusType(
		"app",
		"App",
		[
			["Planned", "notDone"],
			["In progress", "partial"],
			["Done", "done"],
		],
		[
			{
				id: "app-release",
				name: "Release",
				kind: "text",
				required: false,
				alwaysShow: true,
			},
		],
	),
	statusType(
		"feature",
		"Feature",
		[
			["Planned", "notDone"],
			["In progress", "partial"],
			["Done", "done"],
		],
		[
			{
				id: "feature-target",
				name: "Target",
				kind: "date",
				required: false,
				alwaysShow: true,
			},
			{
				id: "feature-min-inventory",
				name: "Min inventory API",
				kind: "number",
				required: false,
				alwaysShow: false,
			},
		],
	),
	statusType("story", "Story", [
		["To do", "notDone"],
		["Doing", "partial"],
		["Done", "done"],
	]),
	statusType(
		"service",
		"Service",
		[
			["In progress", "notDone"],
			["In review", "partial"],
			["Done", "done"],
		],
		[
			{
				id: "service-owner",
				name: "Owner",
				kind: "text",
				required: false,
				alwaysShow: false,
			},
			{
				id: "service-staging",
				name: "Staging",
				kind: "enum",
				required: false,
				alwaysShow: true,
				options: deploy,
			},
			{
				id: "service-prod",
				name: "Prod",
				kind: "enum",
				required: false,
				alwaysShow: true,
				options: deploy,
			},
			{
				id: "service-version",
				name: "API version",
				kind: "number",
				required: false,
				alwaysShow: false,
			},
			{
				id: "service-sla",
				name: "SLA (%)",
				kind: "number",
				required: false,
				alwaysShow: false,
				min: 0,
				max: 100,
			},
			{
				id: "service-docs",
				name: "Docs",
				kind: "url",
				required: false,
				alwaysShow: false,
			},
		],
	),
	{
		id: "endpoint",
		name: "Endpoint",
		properties: [
			{
				id: "endpoint-method",
				name: "Method",
				kind: "enum",
				required: true,
				alwaysShow: true,
				options: ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => ({
					id: m.toLowerCase(),
					label: m,
				})),
			},
			{
				id: "endpoint-path",
				name: "Path",
				kind: "text",
				required: true,
				alwaysShow: true,
			},
		],
	},
];

type NodeSpec = [
	id: string,
	name: string,
	description: string,
	typeId?: string,
	parentId?: string,
	values?: Record<string, PropertyValue>,
];

const NODES: NodeSpec[] = [
	[
		"web",
		"Web shop",
		"Customer-facing storefront",
		"app",
		undefined,
		{ "app-status": "in-progress", "app-release": "2027.1" },
	],
	[
		"checkout",
		"Checkout",
		"",
		"feature",
		"web",
		{ "feature-status": "in-progress" },
	],
	[
		"pay-card",
		"Pay with card",
		"Card form and 3-D Secure",
		"story",
		"checkout",
		{ "story-status": "to-do" },
	],
	[
		"guest",
		"Guest checkout",
		"Buy without an account",
		"story",
		"checkout",
		{ "story-status": "to-do" },
	],
	[
		"search",
		"Product search",
		"Find products, show stock",
		"feature",
		"web",
		{
			"feature-status": "in-progress",
			"feature-target": "2027-03-31",
			"feature-min-inventory": 3,
		},
	],
	[
		"search-box",
		"Search box",
		"Type-ahead suggestions",
		"story",
		"search",
		{ "story-status": "doing" },
	],
	[
		"filters",
		"Filters",
		"Price, brand and size",
		"story",
		"search",
		{ "story-status": "to-do" },
	],
	[
		"stock-badge",
		"Stock badge",
		"Show “3 left” on results",
		"story",
		"search",
		{ "story-status": "to-do" },
	],
	["mobile", "Mobile app", "Native wrapper. Scope still unclear."],
	[
		"payments",
		"Payments API",
		"Card and invoice payments",
		"service",
		undefined,
		{
			"service-status": "in-progress",
			"service-owner": "Payments team",
			"service-staging": "deployed",
			"service-prod": "not-deployed",
			"service-version": 3.2,
			"service-sla": 99.9,
			"service-docs": "https://docs.example.com/payments",
		},
	],
	[
		"pay-create",
		"Create payment",
		"",
		"endpoint",
		"payments",
		{ "endpoint-method": "post", "endpoint-path": "/payments" },
	],
	[
		"pay-get",
		"Get payment",
		"",
		"endpoint",
		"payments",
		{ "endpoint-method": "get", "endpoint-path": "/payments/{id}" },
	],
	[
		"pay-refund",
		"Refund payment",
		"",
		"endpoint",
		"payments",
		{
			"endpoint-method": "post",
			"endpoint-path": "/payments/{id}/refunds",
		},
	],
	[
		"inventory",
		"Inventory service",
		"Stock levels and reservations",
		"service",
		undefined,
		{
			"service-status": "done",
			"service-owner": "Stock team",
			"service-staging": "deployed",
			"service-prod": "not-deployed",
			"service-version": 3.2,
			"service-sla": 99.5,
		},
	],
	[
		"identity",
		"Identity service",
		"Sign-in and tokens",
		"service",
		undefined,
		{ "service-status": "done", "service-prod": "deployed" },
	],
];

/** Met once in prod; staging with a new enough API is only a warning. */
const STAGING_PROD_RULES: Rule[] = [
	{
		id: "rule-prod",
		then: "met",
		when: {
			kind: "group",
			id: "rule-prod-when",
			match: "all",
			items: [
				{
					kind: "clause",
					id: "rule-prod-1",
					propertyId: "service-prod",
					op: "eq",
					operand: { from: "value", value: "deployed" },
				},
			],
		},
	},
	{
		id: "rule-staging",
		then: "warning",
		when: {
			kind: "group",
			id: "rule-staging-when",
			match: "all",
			items: [
				{
					kind: "clause",
					id: "rule-staging-1",
					propertyId: "service-staging",
					op: "eq",
					operand: { from: "value", value: "deployed" },
				},
				{
					kind: "clause",
					id: "rule-staging-2",
					propertyId: "service-version",
					op: "gte",
					operand: {
						from: "dependent",
						propertyId: "feature-min-inventory",
					},
				},
			],
		},
	},
];

/** The type of nodes on each level; the services are beside the app. */
const LEVELS: [id: string, name: string, typeIds: string[]][] = [
	["product", "Product", ["app", "service"]],
	["feature", "Feature", ["feature"]],
	["story", "Story", ["story", "endpoint"]],
];

/** Nodes with a second home. */
const ALSO_IN: [home: string, node: string][] = [["mobile", "pay-card"]];

const LINKS: [from: string, to: string, needs: string][] = [
	["pay-card", "payments", "card authorisation endpoint"],
	["search", "inventory", "stock levels per product"],
	["mobile", "payments", "refunds?"],
	["payments", "identity", "token introspection"],
];

/** A small web shop: the sample workspace shown in the designs. */
export function sampleWorkspace(): Workspace {
	const nodes: Record<string, GraphNode> = {};
	const links: Record<string, Link> = {};
	const link = (
		relationshipId: string,
		from: string,
		to: string,
		note = "",
	) => {
		const id = `${from}--${to}`;
		links[id] = { id, relationshipId, from, to, note };
	};
	for (const [id, name, description, typeId, homeId, values] of NODES) {
		nodes[id] = {
			id,
			name,
			description,
			typeIds: typeId ? [typeId] : [],
			values: values ?? {},
		};
		if (homeId) link(CONTAINS, homeId, id);
	}
	for (const [home, node] of ALSO_IN) link(CONTAINS, home, node);
	for (const [from, to, note] of LINKS) link(DEPENDS_ON, from, to, note);
	link(RELATES_TO, "filters", "stock-badge", "same result list");
	links["search--inventory"]!.rules = STAGING_PROD_RULES;
	links["search--inventory"]!.fallback = "blocked";
	return {
		id: "sample",
		name: "Sample: web shop",
		levels: LEVELS.map(([id, name]) => ({ id, name })),
		types: Object.fromEntries(
			TYPES.map((t) => [
				t.id,
				{
					...t,
					levelId: LEVELS.find(([, , ids]) =>
						ids.includes(t.id),
					)?.[0],
				},
			]),
		),
		relationships: builtInRelationships(),
		nodes,
		links,
		views: [
			{
				id: "products",
				name: "Products only",
				levels: { only: ["product"] },
				hiddenTypeIds: [],
				hiddenRelationshipIds: [],
			},
			{
				id: "apps",
				name: "Apps and features",
				levels: { downTo: "feature" },
				hiddenTypeIds: ["service"],
				hiddenRelationshipIds: [],
			},
		],
	};
}
