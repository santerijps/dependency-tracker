import { newId } from "./id";
import { chosenLevels } from "./levels";
import type { View, Workspace } from "./types";

/** The part of a view that is a choice of what to show. */
export type ViewChoice = Pick<
	View,
	"levels" | "hiddenTypeIds" | "hiddenRelationshipIds"
>;

const part = (c: ViewChoice): ViewChoice => ({
	levels: c.levels,
	hiddenTypeIds: c.hiddenTypeIds,
	hiddenRelationshipIds: c.hiddenRelationshipIds,
});

function sameIds(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((id) => b.includes(id));
}

/** The view that shows what is chosen now. */
export function viewOf(ws: Workspace, c: ViewChoice): View | undefined {
	const levels = [...chosenLevels(ws, c.levels)].sort().join();
	return ws.views.find(
		(v) =>
			[...chosenLevels(ws, v.levels)].sort().join() === levels &&
			sameIds(v.hiddenTypeIds, c.hiddenTypeIds) &&
			sameIds(v.hiddenRelationshipIds, c.hiddenRelationshipIds),
	);
}

export function addView(ws: Workspace, name: string, c: ViewChoice): Workspace {
	return { ...ws, views: [...ws.views, { id: newId(), name, ...part(c) }] };
}

export function updateView(
	ws: Workspace,
	id: string,
	patch: Partial<Omit<View, "id">>,
): Workspace {
	return {
		...ws,
		views: ws.views.map((v) => (v.id === id ? { ...v, ...patch } : v)),
	};
}

export function setViewChoice(
	ws: Workspace,
	id: string,
	c: ViewChoice,
): Workspace {
	return updateView(ws, id, part(c));
}

export function deleteView(ws: Workspace, id: string): Workspace {
	return { ...ws, views: ws.views.filter((v) => v.id !== id) };
}
