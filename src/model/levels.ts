import { newId } from "./id";
import {
	NO_LEVEL,
	type GraphNode,
	type LevelChoice,
	type Workspace,
} from "./types";

/** The position of the node's level, from 0. No level comes after the last. */
export function levelOf(ws: Workspace, node: GraphNode | undefined): number {
	const main = node?.typeIds.find((id) => ws.types[id]);
	const levelId = main && ws.types[main]?.levelId;
	const i = levelId ? ws.levels.findIndex((l) => l.id === levelId) : -1;
	return i < 0 ? ws.levels.length : i;
}

/** The id at a position: of a level, or NO_LEVEL after the last. */
export function levelId(ws: Workspace, at: number): string {
	return ws.levels[at]?.id ?? NO_LEVEL;
}

export function levelName(ws: Workspace, at: number): string {
	const level = ws.levels[at];
	return level ? level.name || "Unnamed level" : "No level";
}

/** The positions of the chosen levels. */
export function chosenLevels(ws: Workspace, choice: LevelChoice): Set<number> {
	const none = ws.levels.length;
	const at = (id: string) =>
		id === NO_LEVEL ? none : ws.levels.findIndex((l) => l.id === id);
	if ("only" in choice)
		return new Set(choice.only.map(at).filter((i) => i >= 0));
	// A level that is gone leaves the top one.
	const last = Math.max(at(choice.downTo), 0);
	return new Set([...Array(last + 1).keys(), none]);
}

/** "All 14", "Feature and above", "Feature", "2 of 14" or "None". */
export function levelsText(ws: Workspace, choice: LevelChoice): string {
	const chosen = chosenLevels(ws, choice);
	const all = ws.levels.length;
	if (!all) return chosen.size ? "No level" : "None";
	const named = [...chosen].filter((i) => i < all);
	if (named.length === all && chosen.has(all)) return `All ${all}`;
	if (!chosen.size) return "None";
	if (!named.length) return "No level";
	if ("downTo" in choice) {
		const last = Math.max(...named);
		return last ? `${levelName(ws, last)} and above` : levelName(ws, 0);
	}
	if (named.length === 1 && chosen.size === 1)
		return levelName(ws, named[0]!);
	return `${named.length} of ${all}`;
}

export function addLevel(
	ws: Workspace,
	name: string,
	at = ws.levels.length,
): [Workspace, string] {
	const id = newId();
	const levels = [...ws.levels];
	levels.splice(at, 0, { id, name });
	return [{ ...ws, levels }, id];
}

export function renameLevel(
	ws: Workspace,
	id: string,
	name: string,
): Workspace {
	return {
		...ws,
		levels: ws.levels.map((l) => (l.id === id ? { ...l, name } : l)),
	};
}

export function moveLevel(ws: Workspace, id: string, to: number): Workspace {
	const from = ws.levels.findIndex((l) => l.id === id);
	if (from < 0 || from === to || to < 0 || to >= ws.levels.length) return ws;
	const levels = [...ws.levels];
	levels.splice(to, 0, ...levels.splice(from, 1));
	return { ...ws, levels };
}

/** Deletes the level; its types move to No level. */
export function deleteLevel(ws: Workspace, id: string): Workspace {
	if (!ws.levels.some((l) => l.id === id)) return ws;
	return {
		...ws,
		levels: ws.levels.filter((l) => l.id !== id),
		types: Object.fromEntries(
			Object.entries(ws.types).map(([key, t]) => [
				key,
				t.levelId === id ? { ...t, levelId: undefined } : t,
			]),
		),
		views: ws.views.map((v) => {
			if ("only" in v.levels)
				return {
					...v,
					levels: { only: v.levels.only.filter((x) => x !== id) },
				};
			if (v.levels.downTo !== id) return v;
			// The level above takes its place.
			const at = ws.levels.findIndex((l) => l.id === id);
			const above = ws.levels[at - 1] ?? ws.levels[at + 1];
			return { ...v, levels: { downTo: above?.id ?? NO_LEVEL } };
		}),
	};
}

export function setTypeLevel(
	ws: Workspace,
	typeId: string,
	id: string | undefined,
): Workspace {
	const type = ws.types[typeId];
	if (!type) return ws;
	return {
		...ws,
		types: { ...ws.types, [typeId]: { ...type, levelId: id } },
	};
}
