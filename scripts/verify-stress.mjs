const LONG =
	"Overlong name of a node that somebody pasted from a ticket title without shortening it";
const UNBROKEN =
	"averylongidentifierwithoutanyspaces_that_cannot_wrap_anywhere_at_all_v2";

/** A workspace file full of what breaks layouts: long, unbroken, deep, invalid. */
export function stressWorkspace() {
	const option = (id, label, meaning) => ({ id, label, meaning });
	const types = [
		{
			id: "long",
			name: "Externally hosted third-party integration",
			statusPropertyId: "long-status",
			properties: [
				{
					id: "long-status",
					name: "Current state of the delivery",
					kind: "enum",
					options: [
						option(
							"wait",
							"Waiting for the supplier to answer",
							"notDone",
						),
						option("half", "Half", "partial"),
						option(
							"done",
							"Accepted and signed off by legal",
							"done",
						),
					],
				},
				{
					id: "long-text",
					name: "Responsible organisation or person",
					kind: "text",
					alwaysShow: true,
				},
				{ id: "long-url", name: "Link", kind: "url", alwaysShow: true },
				{ id: "long-max", name: "Score", kind: "number", max: 5 },
			],
		},
		{
			id: "second",
			name: UNBROKEN,
			properties: [
				{ id: "second-note", name: UNBROKEN, kind: "longText" },
			],
		},
	];
	const values = {
		"long-status": "wait",
		"long-text": UNBROKEN,
		"long-url": `https://example.com/${UNBROKEN}/${UNBROKEN}`,
		"long-max": 99, // too high, so the node is flagged
		"second-note": UNBROKEN,
	};
	const typeIds = ["long", "second"];
	const nodes = [
		{ id: "a", name: LONG, description: LONG, typeIds, values },
		{ id: "b", name: UNBROKEN, description: UNBROKEN, typeIds, values },
		{ id: "bare", name: LONG },
		{ id: "bare-short", name: "X" },
		{ id: "nameless", name: "" },
	];
	const link = (from, relationshipId, to, note = "") => ({
		id: `${from}-${relationshipId}-${to}`,
		relationshipId,
		from,
		to,
		note,
	});
	const links = [];
	// Five deep, with leaves of every shape beside each.
	let home = "a";
	for (let i = 1; i <= 4; i++) {
		const id = `deep-${i}`;
		nodes.push(
			{ id, name: `${LONG} ${i}`, typeIds, values },
			{ id: `${id}-x`, name: UNBROKEN, typeIds: ["second"], values: {} },
			{ id: `${id}-y`, name: "Y", typeIds: ["third"] },
		);
		for (const kid of [id, `${id}-x`, `${id}-y`])
			links.push(link(home, "contains", kid));
		home = id;
	}
	nodes.push({ id: "leaf", name: "Leaf", typeIds, values });
	links.push(
		link(home, "contains", "leaf"),
		link("a", "contains", "leaf"), // two homes
		link("b", "contains", "deep-1-x"),
		link("a", "depends-on", "b", LONG),
		link("leaf", "depends-on", "b", UNBROKEN),
		link("bare", "depends-on", "a"),
		link("bare", "long-rel", "b", "short"),
		link("deep-1-x", "long-rel", "bare-short", LONG),
		// Each waits for the other.
		link("bare-short", "depends-on", "nameless"),
		link("nameless", "depends-on", "bare-short"),
	);
	types.push({ id: "third", name: "T", levelId: "three" });
	types[0].levelId = "one";
	types[1].levelId = "two";
	const all = { hiddenTypeIds: [], hiddenRelationshipIds: [] };
	return {
		format: "dependency-tracker",
		version: 3,
		workspace: {
			name: `${LONG} (${UNBROKEN})`,
			levels: [
				{ id: "one", name: LONG },
				{ id: "two", name: UNBROKEN },
				{ id: "three", name: "Three" },
				...Array.from({ length: 12 }, (_, i) => ({
					id: `spare-${i}`,
					name: `Spare level ${i + 1}`,
				})),
			],
			types,
			relationships: [
				{
					id: "long-rel",
					name: "has to be reviewed together with the people responsible for",
					backwards: UNBROKEN,
					blocks: true,
					line: { color: "brown", style: "dotted" },
				},
			],
			nodes,
			links,
			views: [{ id: "v", name: LONG, levels: { downTo: "two" }, ...all }],
		},
	};
}
