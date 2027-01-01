import type { GraphIndex } from "../model/graph";
import type { LayoutCard } from "./layout";
import type { Shown } from "./shown";

/** The cards for the layout: nodes that contain others on their own level go above them. */
export function layoutCards(
	shown: Shown,
	idx: GraphIndex,
	height: (id: string) => number,
): LayoutCard[] {
	const level = (id: string) => idx.level.get(id)!;
	const subs = new Map<string, number>();
	const sub = (id: string): number => {
		let v = subs.get(id);
		if (v === undefined) {
			subs.set(id, 0); // guards against circles
			v = Math.max(
				0,
				...(shown.homes.get(id) ?? [])
					.filter((h) => level(h) === level(id))
					.map((h) => sub(h) + 1),
			);
			subs.set(id, v);
		}
		return v;
	};
	return shown.nodes.map(({ id }) => ({
		id,
		level: level(id),
		sub: sub(id),
		height: height(id),
		home: shown.homes.get(id)?.[0],
	}));
}
