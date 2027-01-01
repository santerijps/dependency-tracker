import type { GraphIndex } from "../model/graph";
import type { Evaluation } from "../model/status";
import type { PropertyDef, PropertyValue, Workspace } from "../model/types";
import { name, names } from "./panelParts";

/** What counts towards this node and isn't done: it keeps the node from being done. */
export function openInside(
	ws: Workspace,
	idx: GraphIndex,
	ev: Evaluation,
	id: string,
): string[] {
	return (idx.counted.get(id) ?? [])
		.filter((k) => {
			const p = ev.progress.get(k);
			return p === "warning" || p === "blocked";
		})
		.map((k) => name(ws, k));
}

/** Done options can't be chosen while something that counts towards it is unfinished; says why. */
export function statusLimits(
	prop: PropertyDef,
	value: PropertyValue | undefined,
	openKids: string[],
): { disabled: string[]; note?: string } | undefined {
	if (!openKids.length) return undefined;
	const done = (prop.options ?? []).filter((o) => o.meaning === "done");
	if (!done.length) return undefined;
	const isDone = done.some((o) => o.id === value);
	return {
		disabled: done.map((o) => o.id),
		note: isDone
			? `Counts as in progress until these are done: ${names(openKids)}.`
			: `Can’t be ${done[0]!.label} until these are: ${names(openKids)}.`,
	};
}
