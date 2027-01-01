import { statusType } from "../model/schema";
import type { Evaluation } from "../model/status";
import type { PropertyDef } from "../model/types";

/**
 * When the node's status follows its children: the options that don't say what
 * they add up to, which can't be chosen, and why.
 */
export function statusLimits(
	ev: Evaluation,
	nodeId: string,
	prop: PropertyDef,
): { disabled: string[]; note: string } | undefined {
	const node = ev.seen.nodes[nodeId];
	if (
		!ev.follows.has(nodeId) ||
		statusType(ev.seen, node)?.statusPropertyId !== prop.id
	)
		return undefined;
	const options = prop.options ?? [];
	const now = options.find((o) => o.id === node?.values[prop.id]);
	return {
		disabled: options
			.filter((o) => !now || o.meaning !== now.meaning)
			.map((o) => o.id),
		note: "Follows the statuses of what is in it.",
	};
}
