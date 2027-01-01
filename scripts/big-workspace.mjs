const LEVELS = [
	["Company", 1, ["Company", "Partner"]],
	["Portfolio", 4, ["Portfolio", "Programme"]],
	["Product", 10, ["Product", "Brand"]],
	["System", 30, ["App", "API", "Website", "Database", "Queue"]],
	["Service", 60, ["Service", "Worker", "Gateway"]],
	["Module", 100, ["Module", "Library", "Package"]],
	["Epic", 120, ["Epic", "Initiative"]],
	["Feature", 200, ["Feature", "Endpoint", "Report", "Integration"]],
	["Story", 300, ["Story", "Bug", "Spike"]],
	["Task", 400, ["Task", "Chore"]],
	["Subtask", 350, ["Subtask", "Checklist"]],
	["Component", 250, ["Component", "Screen", "Form"]],
	["Operation", 100, ["Query", "Event", "Job"]],
	["Field", 75, ["Field", "Setting"]],
];

const own = (id, name, patch = {}) => ({
	id,
	name,
	backwards: `${name}, backwards`,
	blocks: false,
	hides: false,
	counts: false,
	line: { color: "teal", style: "solid" },
	...patch,
});
const OWN = [
	own("deploys-after", "deploys after", {
		backwards: "deploys before",
		blocks: true,
	}),
	own("tested-by", "tested by", { backwards: "tests", blocks: true }),
	own("shares-code", "shares code with", { bothWays: true }),
	...[
		"replaces",
		"owned by",
		"documents",
		"reads from",
		"writes to",
		"funded by",
		"conflicts with",
		"duplicates",
	].map((name) => own(name.replaceAll(" ", "-"), name)),
];
const RELATIONSHIPS = ["contains", "depends-on", "relates-to"].concat(
	OWN.map((r) => r.id),
);

const AREAS =
	"Payments Orders Catalogue Search Identity Stock Shipping Returns Pricing Loyalty Reviews Invoices Messaging Accounts Checkout Suppliers Reporting Warehouse Campaigns Support".split(
		" ",
	);
const PARTS =
	"limits history export import rules totals alerts settings summary queue archive sync approval filters labels templates audit retries totals rounding currency address receipt schedule token cache template preview batch search notes".split(
		" ",
	);
const VERBS = "Show Edit Add Check Move Split Merge Send Store Load".split(" ");

/** Mulberry32: the same data every time. */
function random(seed) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** A made-up workspace file at full size: 2,000 nodes, 4,000 links, 14 levels, 38 types. */
export function bigWorkspace(totalLinks = 4000) {
	const rnd = random(7);
	const pick = (list) => list[Math.floor(rnd() * list.length)];
	const nodes = [];
	const links = [];
	const byLevel = [];
	const home = new Map();
	const area = new Map();
	const taken = new Set();
	const add = (relationshipId, from, to) => {
		const key = `${relationshipId}:${from}:${to}`;
		if (from === to || taken.has(key)) return false;
		taken.add(key);
		links.push({ id: key, relationshipId, from, to });
		return true;
	};
	LEVELS.forEach(([name, count, types], level) => {
		const row = [];
		for (let i = 0; i < count; i++) {
			const id = `${name.toLowerCase()}-${i + 1}`;
			const type = pick(types);
			// Mostly on the level above, sometimes one is skipped.
			const above =
				level > 1 && rnd() < 0.1
					? byLevel[level - 2]
					: byLevel[level - 1];
			const parent = above && pick(above);
			const a =
				(level > 3 && parent && area.get(parent.id)) ||
				AREAS[i % AREAS.length];
			area.set(id, a);
			const label =
				level === 0
					? "Retail group"
					: level < 3
						? `${a} ${name.toLowerCase()}`
						: level < 6
							? `${a} ${level === 3 ? type : `${pick(PARTS)} ${type.toLowerCase()}`}`
							: level < 8
								? `${a} ${pick(PARTS)}`
								: `${pick(VERBS)} ${a.toLowerCase()} ${pick(PARTS)}`;
			row.push({
				id,
				name: `${label}${level > 0 && level < 6 ? ` ${i + 1}` : ""}`,
				type,
				level,
				done: rnd() < 0.45,
			});
			if (parent) {
				home.set(id, parent.id);
				add("contains", parent.id, id);
				if (level > 3 && rnd() < 0.05)
					add("contains", pick(above).id, id);
			}
		}
		byLevel.push(row);
		nodes.push(...row);
	});
	// A few nodes that many others share.
	for (let i = 0; i < 8; i++) {
		const shared = pick(byLevel[7]);
		for (let n = 0; n < 6; n++)
			add("contains", pick(byLevel[6]).id, shared.id);
	}
	/** The home of a node on a level, or the nearest above it. */
	const upTo = (id, level) => {
		let at = id;
		while (home.has(at) && levelOf.get(at) > level) at = home.get(at);
		return at;
	};
	const levelOf = new Map(nodes.map((n) => [n.id, n.level]));
	const inside = [3, 4].map((level) => {
		const groups = new Map();
		for (const n of nodes) {
			if (n.level < 5) continue;
			const key = upTo(n.id, level);
			groups.set(key, [...(groups.get(key) ?? []), n]);
		}
		return groups;
	});
	const detailed = nodes.filter((n) => n.level > 5);
	// Half stays in the same service, a third in the same system, the rest goes anywhere.
	while (links.length < totalLinks) {
		const from = pick(detailed);
		const r = rnd();
		const pool =
			r < 0.5
				? inside[1].get(upTo(from.id, 4))
				: r < 0.82
					? inside[0].get(upTo(from.id, 3))
					: detailed;
		let to = pick(pool ?? detailed);
		// Most of what is depended on is done; otherwise everything is red.
		for (let n = 0; n < 4 && !to.done && rnd() < 0.9; n++)
			to = pick(pool ?? detailed);
		const k = rnd();
		const rel =
			k < 0.8
				? "depends-on"
				: k < 0.87
					? "deploys-after"
					: k < 0.9
						? "tested-by"
						: pick(RELATIONSHIPS.slice(2));
		if (!home.has(to.id) || home.get(to.id) !== from.id)
			add(rel, from.id, to.id);
	}
	const option = (id, label, meaning) => ({ id, label, meaning });
	return {
		format: "dependency-tracker",
		version: 3,
		workspace: {
			name: "Full size",
			levels: LEVELS.map(([name]) => ({ id: name.toLowerCase(), name })),
			types: [
				...LEVELS.flatMap(([level, , types]) =>
					types.map((name) => ({
						id: name.toLowerCase(),
						name,
						levelId: level.toLowerCase(),
						properties: [],
					})),
				),
				{
					id: "tracked",
					name: "Tracked",
					statusPropertyId: "status",
					properties: [
						{
							id: "status",
							name: "Status",
							kind: "enum",
							options: [
								option("to-do", "To do", "notDone"),
								option("done", "Done", "done"),
							],
						},
					],
				},
			],
			relationships: OWN,
			nodes: nodes.map(({ id, name, type, done }) => ({
				id,
				name,
				typeIds: [type.toLowerCase(), "tracked"],
				values: { status: done ? "done" : "to-do" },
			})),
			links,
		},
	};
}
