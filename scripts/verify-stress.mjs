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
	// Five levels deep, with leaves of every shape beside each.
	let parentId = "a";
	for (let i = 1; i <= 4; i++) {
		const id = `deep-${i}`;
		nodes.push(
			{ id, name: `${LONG} ${i}`, parentId, typeIds, values },
			{ id: `${id}-x`, name: UNBROKEN, parentId, typeIds, values },
			{ id: `${id}-y`, name: "Y", parentId },
		);
		parentId = id;
	}
	nodes.push({ id: "leaf", name: "Leaf", parentId, typeIds, values });
	const links = [
		["a", "b", LONG],
		["leaf", "b", UNBROKEN],
		["bare", "a", ""],
		["bare", "b", "short"],
		["deep-1-x", "bare-short", LONG],
	].map(([from, to, needs]) => ({ id: `${from}--${to}`, from, to, needs }));
	return {
		format: "dependency-tracker",
		version: 2,
		workspace: { name: `${LONG} (${UNBROKEN})`, types, nodes, links },
	};
}
