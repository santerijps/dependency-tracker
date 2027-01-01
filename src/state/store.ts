import { useEffect, useRef, useState } from "preact/hooks";
import {
	addLink,
	addNode,
	deleteLink,
	deleteNode,
	duplicateWorkspace,
	emptyWorkspace,
	type LinkProblem,
	linkProblem,
	newId,
} from "../model/edit";
import agentGuide from "../../docs/agent-guide.md" with { type: "text" };
import { checkWorkspaceFile, type FileCheck } from "../model/check";
import { serializeWorkspace } from "../model/file";
import { chosenLevels, levelId } from "../model/levels";
import { goesWith, type GraphIndex, indexGraph } from "../model/graph";
import {
	circleText,
	DEPENDS_ON,
	RELATES_TO,
	typeProblem,
	wording,
} from "../model/relationships";
import {
	type Choice,
	cleanChoice,
	close,
	open as openContents,
	setLevels,
	reveal as revealIn,
	show,
	type Shown,
	startChoice,
} from "../map/shown";
import { sampleWorkspace } from "../model/sample";
import { defaultTypeIds } from "../model/schema";
import { evaluate, type Evaluation } from "../model/status";
import type { LevelChoice, Link, View, Workspace } from "../model/types";
import type { OldWorkspace } from "../model/upgrade";
import {
	deleteOld,
	deleteWorkspace as dbDelete,
	listWorkspaces,
	loadOld,
	loadWorkspace,
	metaOf,
	readSetting,
	saveWorkspace,
	writeSetting,
	type WorkspaceMeta,
} from "./persist";

export type Selection =
	{ kind: "node"; id: string } | { kind: "links"; linkIds: string[] } | null;

export type Dialog =
	| { kind: "deleteNode"; id: string }
	| { kind: "deleteWorkspace" }
	| { kind: "renameWorkspace" }
	| { kind: "newWorkspace" }
	| { kind: "message"; title: string; text: string }
	| {
			kind: "model";
			tab: ModelTab;
			/** The level, type or relationship to start with. */
			id?: string;
			/** Shown once, after a workspace was brought up to date. */
			upgraded?: boolean;
	  }
	| { kind: "deleteOld" }
	| { kind: "view"; id?: string }
	/** The palette; a query that starts with ">" finds only commands. */
	| { kind: "search"; query?: string; seq: number }
	| { kind: "importReport"; fileName: string; check: FileCheck }
	| { kind: "openapi"; targetId?: string }
	| { kind: "endpoint"; id: string }
	| { kind: "shortcuts" }
	| null;

export type ModelTab = "levels" | "types" | "relationships";

/** The quick peek: a node's full property list next to its card. */
export interface Peek {
	id: string;
	/** The card's box on screen. */
	rect: { left: number; top: number; right: number; bottom: number };
	/** Opened by tap or button, so it stays until dismissed. */
	pinned: boolean;
}

export interface Toast {
	message: string;
	action?: { label: string; run: () => void };
	seq: number;
}

export interface AppState {
	ready: boolean;
	ws: Workspace;
	workspaces: WorkspaceMeta[];
	/** False when the browser refuses storage; edits then live only in this tab. */
	storageOk: boolean;
	past: Workspace[];
	future: Workspace[];
	/** There is a copy from before levels and relationships. */
	hasOld: boolean;
	/** What the map shows. */
	choice: Choice;
	/** What it showed before "Show only", and between one of those and the next. */
	trail: Choice[];
	selection: Selection;
	/**
	 * The side panel shows what is done and started in this node, for as long as
	 * this is what is selected: the node, or one chosen in that list.
	 */
	progress: { id: string; selection: Selection } | null;
	panelOpen: boolean;
	/** The top bar and canvas controls, hidden for more room. */
	chromeHidden: boolean;
	/** Ask the canvas to zoom to these nodes, or to all of them, once they are laid out. */
	focus: { ids?: string[]; seq: number } | null;
	/** Keep this node where it is on screen through the next layout. */
	anchor: string | null;
	/**
	 * Link mode: the next node clicked is linked to `from`, with this relationship
	 * or, until one is chosen, the one used last.
	 */
	linking: { from?: string; relationshipId?: string } | null;
	toast: Toast | null;
	dialog: Dialog;
	/** A node whose name field should take focus (just created). */
	editFocus: string | null;
	/** The endpoint whose panel shows its form instead of its spec. */
	editingSpec: string | null;
	peek: Peek | null;
	/** As many nodes as the user agreed to draw at once. */
	agreed: number;
}

const ASK_ABOVE = 300;

/** So many nodes that the map asks before it draws them. A few more than agreed to are fine. */
export function asksFirst(nodes: number, agreed: number): boolean {
	return nodes > Math.max(ASK_ABOVE, agreed * 1.1);
}

const noWorkspace = emptyWorkspace("My workspace");

let state: AppState = {
	ready: false,
	ws: noWorkspace,
	workspaces: [],
	storageOk: true,
	past: [],
	future: [],
	hasOld: false,
	choice: startChoice(noWorkspace, indexGraph(noWorkspace)),
	trail: [],
	selection: null,
	progress: null,
	panelOpen: false,
	chromeHidden: readSetting<boolean>("chromeHidden", false),
	focus: null,
	anchor: null,
	linking: null,
	toast: null,
	dialog: null,
	editFocus: null,
	editingSpec: null,
	peek: null,
	agreed: 0,
};
const listeners = new Set<() => void>();

export function getState(): AppState {
	return state;
}

export function setState(
	update: Partial<AppState> | ((s: AppState) => Partial<AppState>),
): void {
	const patch = typeof update === "function" ? update(state) : update;
	state = { ...state, ...patch };
	if (patch.choice || patch.trail)
		writeSetting(`map:${state.ws.id}`, {
			choice: state.choice,
			trail: state.trail,
		});
	for (const listener of listeners) listener();
}

/** Subscribe a component to part of the state; it re-renders only when that part changes. */
/**
 * A part of the state. The selector may only use the state: with a changing value from the
 * component, the result would be out of date until the state changes again.
 */
export function useStore<T>(selector: (s: AppState) => T): T {
	const [value, setValue] = useState(() => selector(state));
	const selectorRef = useRef(selector);
	selectorRef.current = selector;
	useEffect(() => {
		const check = () => {
			const next = selectorRef.current(state);
			setValue((prev) => (Object.is(prev, next) ? prev : next));
		};
		listeners.add(check);
		check();
		return () => {
			listeners.delete(check);
		};
	}, []);
	return value;
}

export interface Derived {
	idx: GraphIndex;
	ev: Evaluation;
}

const derivedCache = new WeakMap<Workspace, Derived>();

/** Index and status evaluation, computed once per workspace version. */
export function derive(ws: Workspace): Derived {
	let d = derivedCache.get(ws);
	if (!d) {
		const idx = indexGraph(ws);
		d = { idx, ev: evaluate(ws, idx) };
		derivedCache.set(ws, d);
	}
	return d;
}

export function useDerived(): Derived & { ws: Workspace } {
	const ws = useStore((s) => s.ws);
	return { ws, ...derive(ws) };
}

const shownCache = new WeakMap<
	Workspace,
	{ from: Choice; choice: Choice; shown: Shown }
>();

/** What the map shows: the choice without what no longer exists, and its result. */
export function mapOf(
	ws: Workspace,
	from: Choice,
): { choice: Choice; shown: Shown } {
	let found = shownCache.get(ws);
	if (found?.from !== from) {
		const { idx, ev } = derive(ws);
		const choice = cleanChoice(ws, from);
		found = { from, choice, shown: show(ws, idx, ev, choice) };
		shownCache.set(ws, found);
	}
	return found;
}

export function useMap(): Derived & {
	ws: Workspace;
	choice: Choice;
	shown: Shown;
} {
	const d = useDerived();
	const choice = useStore((s) => s.choice);
	return { ...d, ...mapOf(d.ws, choice) };
}

/* ---------- saving ---------- */

const SAVE_DELAY = 300;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let unsaved: Workspace | undefined;

async function writeNow(ws: Workspace): Promise<void> {
	if (!state.storageOk) return;
	try {
		await saveWorkspace(ws);
		const meta = metaOf(ws);
		setState((s) => ({
			workspaces: [
				...s.workspaces.filter((w) => w.id !== ws.id),
				meta,
			].sort((a, b) => a.name.localeCompare(b.name)),
		}));
	} catch {
		setState({ storageOk: false });
	}
}

function scheduleSave(ws: Workspace): void {
	unsaved = ws;
	clearTimeout(saveTimer);
	saveTimer = setTimeout(flushSave, SAVE_DELAY);
}

export async function flushSave(): Promise<void> {
	clearTimeout(saveTimer);
	const ws = unsaved;
	unsaved = undefined;
	if (ws) await writeNow(ws);
}

/* ---------- history ---------- */

const HISTORY_LIMIT = 100;
const COALESCE_MS = 1000;
let lastKey: string | undefined;
let lastAt = 0;

/**
 * Replace the workspace with an edited version and remember the old one for undo.
 * Edits with the same `coalesce` key in quick succession (typing) undo as one step.
 */
export function commit(next: Workspace, coalesce?: string): void {
	const prev = state.ws;
	if (next === prev) return;
	const now = Date.now();
	const merge =
		coalesce !== undefined &&
		coalesce === lastKey &&
		now - lastAt < COALESCE_MS;
	lastKey = coalesce;
	lastAt = now;
	setState((s) => ({
		ws: next,
		past: merge ? s.past : [...s.past, prev].slice(-HISTORY_LIMIT),
		future: [],
	}));
	scheduleSave(next);
}

export function undo(): void {
	const prev = state.past[state.past.length - 1];
	if (!prev) return;
	lastKey = undefined;
	setState((s) => ({
		ws: prev,
		past: s.past.slice(0, -1),
		future: [s.ws, ...s.future],
		toast: null,
	}));
	scheduleSave(prev);
}

export function redo(): void {
	const next = state.future[0];
	if (!next) return;
	lastKey = undefined;
	setState((s) => ({
		ws: next,
		past: [...s.past, s.ws],
		future: s.future.slice(1),
	}));
	scheduleSave(next);
}

let toastSeq = 0;

export function showToast(message: string, action?: Toast["action"]): void {
	const seq = ++toastSeq;
	setState({ toast: { message, action, seq } });
	setTimeout(() => {
		if (state.toast?.seq === seq) setState({ toast: null });
	}, 6000);
}

/** For a toast about an edit that Undo takes back. */
export const UNDO = { label: "Undo", run: undo };

/* ---------- workspaces ---------- */

interface SavedMap {
	choice: Choice;
	trail: Choice[];
}

/** Make `ws` the open workspace, with fresh history and what its map showed last. */
function open(ws: Workspace, hasOld = false): void {
	const saved = readSetting<SavedMap | undefined>(`map:${ws.id}`, undefined);
	lastKey = undefined;
	writeSetting("current", ws.id);
	setState({
		ws,
		past: [],
		future: [],
		hasOld,
		choice: saved?.choice ?? startChoice(ws, derive(ws).idx),
		trail: saved?.trail ?? [],
		selection: null,
		agreed: 0,
		linking: null,
		focus: null,
		anchor: null,
		dialog: null,
		peek: null,
	});
}

/** Opens a stored workspace; false when it can't be read. */
async function openStored(id: string): Promise<boolean> {
	const loaded = await loadWorkspace(id).catch(() => undefined);
	if (!loaded) return false;
	const old = await loadOld(id).catch(() => undefined);
	writeSetting(`expanded:${id}`, undefined);
	open(loaded.ws, !!old);
	if (loaded.upgraded) welcome(loaded.ws);
	return true;
}

/** After an upgrade: the suggested levels, to check. */
function welcome(ws: Workspace): void {
	if (ws.levels.length)
		setState({
			dialog: { kind: "model", tab: "levels", upgraded: true },
		});
}

export async function init(): Promise<void> {
	try {
		const workspaces = await listWorkspaces();
		const currentId = readSetting<string | undefined>("current", undefined);
		const id =
			workspaces.find((w) => w.id === currentId)?.id ?? workspaces[0]?.id;
		setState({ workspaces });
		if (!id || !(await openStored(id)))
			await createWorkspace(emptyWorkspace("My workspace"));
	} catch {
		setState({ storageOk: false });
		open(emptyWorkspace("My workspace"));
	}
	setState({ ready: true });
	addEventListener("pagehide", () => void flushSave());
	addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") void flushSave();
	});
}

export async function switchWorkspace(id: string): Promise<void> {
	if (id === state.ws.id) return;
	await flushSave();
	if (!(await openStored(id)))
		showToast("That workspace couldn’t be opened.");
}

export async function createWorkspace(ws: Workspace): Promise<void> {
	await flushSave();
	open(ws);
	await writeNow(ws);
}

export function newWorkspace(name: string): Promise<void> {
	return createWorkspace(emptyWorkspace(name.trim() || "Untitled workspace"));
}

export function openSample(): Promise<void> {
	return createWorkspace({ ...sampleWorkspace(), id: newId() });
}

export function renameWorkspace(name: string): void {
	const trimmed = name.trim();
	if (trimmed) commit({ ...state.ws, name: trimmed });
}

export function duplicateCurrent(): Promise<void> {
	return createWorkspace(
		duplicateWorkspace(state.ws, `${state.ws.name} (copy)`),
	);
}

export async function deleteCurrent(): Promise<void> {
	const gone = state.ws.id;
	clearTimeout(saveTimer);
	unsaved = undefined;
	await dbDelete(gone).catch(() => undefined);
	writeSetting(`map:${gone}`, undefined);
	writeSetting(`relationship:${gone}`, undefined);
	const rest = state.workspaces.filter((w) => w.id !== gone);
	setState({ workspaces: rest, dialog: null });
	if (!rest[0] || !(await openStored(rest[0].id)))
		await createWorkspace(emptyWorkspace("My workspace"));
}

/** Opens the hidden file picker that imports a workspace JSON file. */
export function pickImportFile(): void {
	document.getElementById("import-file")?.click();
}

function download(ws: Workspace | OldWorkspace, suffix = ""): void {
	const blob = new Blob([serializeWorkspace(ws)], {
		type: "application/json",
	});
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `${ws.name.replace(/[^\w\- ]+/g, "").trim() || "workspace"}${suffix}.json`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCurrent(): void {
	download(state.ws);
}

/** Exports the copy from before levels and relationships. */
export async function exportOld(): Promise<void> {
	const old = await loadOld(state.ws.id).catch(() => undefined);
	if (old) download(old, " (before upgrade)");
	else showToast("The old copy couldn’t be read.");
}

export async function deleteOldCopy(): Promise<void> {
	try {
		await deleteOld(state.ws.id);
		setState({ hasOld: false });
		showToast("Deleted the old copy");
	} catch {
		showToast("The old copy couldn’t be deleted.");
	}
}

/** Imports a file without problems at once; otherwise shows them first. */
export async function importFile(file: File): Promise<void> {
	let text: string;
	try {
		text = await file.text();
	} catch {
		setState({
			dialog: {
				kind: "message",
				title: "Couldn’t import this file",
				text: "The file couldn’t be read. Nothing was imported.",
			},
		});
		return;
	}
	const check = checkWorkspaceFile(text);
	if (check.ws && !check.problems.length)
		await importWorkspace(check.ws, check.upgraded);
	else
		setState({
			dialog: { kind: "importReport", fileName: file.name, check },
		});
}

export async function importWorkspace(
	ws: Workspace,
	upgraded = false,
): Promise<void> {
	const name = state.workspaces.some((w) => w.name === ws.name)
		? `${ws.name} (imported)`
		: ws.name;
	await createWorkspace({ ...ws, name });
	showToast(`Imported “${name}”`);
	if (upgraded) welcome(ws);
}

/** Copies the guide that lets an AI agent write a workspace file. */
export async function copyAgentGuide(): Promise<void> {
	const app = new URL(".", location.href).href;
	const text = `${agentGuide}
The app is hosted at ${app} and the checker at ${app}check-workspace.mjs
`;
	try {
		await navigator.clipboard.writeText(text);
		showToast("Copied. Paste it to your AI agent.");
	} catch {
		showToast("The browser didn’t allow copying.");
	}
}

/* ---------- graph actions ---------- */

let focusSeq = 0;

/** A request to zoom to nodes, or to everything. */
const zoomRequest = (ids?: string[]) => ({
	focus: { ids, seq: ++focusSeq },
});

/** Changes what the map shows, and fits all of it on the screen. */
export function setChoice(change: (c: Choice, ws: Workspace) => Choice): void {
	setState((s) => ({
		choice: change(mapOf(s.ws, s.choice).choice, s.ws),
		peek: null,
		...zoomRequest(),
	}));
}

/** Chooses levels, as in the menu. */
export function chooseLevels(levels: LevelChoice): void {
	setChoice((c) => setLevels(c, levels));
	setState({ trail: [] });
}

/** Shows or hides the level at a position. */
export function toggleLevel(at: number): void {
	const { ws, choice } = state;
	const next = chosenLevels(ws, mapOf(ws, choice).choice.levels);
	if (!next.delete(at)) next.add(at);
	chooseLevels({
		only: [...next].sort((a, b) => a - b).map((i) => levelId(ws, i)),
	});
}

type Filter = "hiddenTypeIds" | "hiddenRelationshipIds";

/** Shows or hides one type or relationship. */
export function toggleFilter(filter: Filter, id: string): void {
	setChoice((c) => ({
		...c,
		[filter]: c[filter].includes(id)
			? c[filter].filter((x) => x !== id)
			: [...c[filter], id],
	}));
}

/** Hides every type or relationship but one. */
export function filterOnly(filter: Filter, id: string): void {
	setChoice((c, ws) => ({
		...c,
		[filter]: Object.keys(
			filter === "hiddenTypeIds" ? ws.types : ws.relationships,
		).filter((x) => x !== id),
	}));
}

export function openView(view: View): void {
	setChoice((c) => ({
		...setLevels(c, view.levels),
		hiddenTypeIds: view.hiddenTypeIds,
		hiddenRelationshipIds: view.hiddenRelationshipIds,
	}));
	setState({ trail: [] });
}

/** The type and relationship filters are turned off. */
export function clearFilters(): void {
	setChoice((c) => ({
		...c,
		hiddenTypeIds: [],
		hiddenRelationshipIds: [],
	}));
}

/** The button on a card: opens the node, or closes it when it is open. */
export function toggleContents(id: string): void {
	const { ws } = state;
	const name = ws.nodes[id]?.name || "Untitled";
	const { choice, shown } = mapOf(ws, state.choice);
	if (!shown.openable.has(id) && !shown.closable.has(id)) {
		if (shown.filtered.has(id))
			showToast(`The type filter hides what is in “${name}”.`, {
				label: "Clear filters",
				run: () => {
					setState({ toast: null });
					clearFilters();
				},
			});
		return;
	}
	const next = shown.openable.has(id)
		? openContents(choice, id)
		: close(choice, id);
	setState({ choice: next, anchor: id, peek: null });
	const now = mapOf(ws, next).shown;
	if (!shown.openable.has(id) && now.nodes.length === shown.nodes.length)
		showToast(
			`Everything in “${name}” is also in a node that is still open.`,
		);
}

/** Back to what a workspace shows at first. Undo returns to what was shown. */
export function toTopLevel(): void {
	const { ws, choice, trail } = state;
	setState({
		choice: {
			...startChoice(ws, derive(ws).idx),
			lines: choice.lines,
		},
		trail: [],
		peek: null,
		...zoomRequest(),
	});
	showToast("Showing the top level", {
		label: "Undo",
		run: () => {
			if (state.ws.id !== ws.id) return;
			setState({ choice, trail, toast: null, ...zoomRequest() });
		},
	});
}

/** Shows only these nodes and what they are linked to. */
export function showOnly(ids: string[]): void {
	const only = ids.filter((id) => state.ws.nodes[id]);
	if (!only.length) return;
	setState((s) => {
		const { choice } = mapOf(s.ws, s.choice);
		return {
			trail: choice.only ? [...s.trail, choice].slice(-50) : [choice],
			choice: { ...choice, opened: [], closed: [], extra: [], only },
			selection: { kind: "node", id: only.at(-1)! },
			dialog: null,
			peek: null,
			...zoomRequest(),
		};
	});
}

/** One step back from "Show only", or all the way to the map. */
export function leaveOnly(toMap = false): void {
	setState((s) => {
		const at = toMap
			? s.trail.findLastIndex((c) => !c.only)
			: s.trail.length - 1;
		const to = s.trail[at] ?? {
			...startChoice(s.ws, derive(s.ws).idx),
			lines: s.choice.lines,
		};
		const last = to.only?.at(-1);
		return {
			choice: to,
			trail: s.trail.slice(0, Math.max(at, 0)),
			selection: last ? { kind: "node", id: last } : s.selection,
			peek: null,
			...zoomRequest(),
		};
	});
}

let searchSeq = 0;

/** Opens the palette; with `query` ">", for commands only. */
export function openSearch(query?: string): void {
	setState({
		dialog: { kind: "search", query, seq: ++searchSeq },
		peek: null,
	});
}

/** Opens one way down to each of the nodes. */
function revealed(s: AppState, ids: string[]): Choice {
	const { idx, ev } = derive(s.ws);
	let { choice } = mapOf(s.ws, s.choice);
	for (const id of ids) choice = revealIn(s.ws, idx, ev, choice, id);
	return choice;
}

export function select(selection: Selection): void {
	setState((s) => ({
		selection,
		panelOpen: selection ? true : s.panelOpen,
	}));
}

/** Opens the list of what is done and started in a node, if anything in it has a status. */
export function openProgress(id: string): void {
	select({ kind: "node", id });
	if (derive(state.ws).ev.completion.has(id)) keepProgress(id);
}

/** Goes to a node from that list, which stays open. */
export function goToPart(root: string, id: string): void {
	goTo(id);
	keepProgress(root);
}

function keepProgress(id: string): void {
	setState((s) => ({ progress: { id, selection: s.selection }, peek: null }));
}

/** Shows the ends of the links, then zooms to them. */
export function reveal(linkIds: string[]): void {
	const ids = [
		...new Set(
			linkIds.flatMap((id) => {
				const link = state.ws.links[id];
				return link ? [link.from, link.to] : [];
			}),
		),
	];
	const { selection } = state;
	const { choice, shown } = mapOf(state.ws, state.choice);
	if (!choice.only)
		setState((s) => ({ choice: revealed(s, ids), ...zoomRequest(ids) }));
	else if (ids.every((id) => shown.ids.has(id))) zoomTo(ids);
	else {
		showOnly([...new Set([...choice.only, ...ids])]);
		setState({ selection });
	}
}

export function zoomTo(ids: string[]): void {
	setState(zoomRequest(ids));
}

export function fitAll(): void {
	setState(zoomRequest());
}

export function openModel(tab: ModelTab = "levels", id?: string): void {
	setState({ dialog: { kind: "model", tab, id }, peek: null });
}

export function showPeek(peek: Peek | null): void {
	setState({ peek });
}

export function toggleChrome(): void {
	setState((s) => {
		writeSetting("chromeHidden", !s.chromeHidden);
		return { chromeHidden: !s.chromeHidden };
	});
}

/** Commits a finished OpenAPI import and shows its root node. */
export function finishImport(
	next: Workspace,
	rootId: string,
	message: string,
): void {
	commit(next);
	setState({ dialog: null });
	goTo(rootId);
	setState((s) => ({ choice: openContents(s.choice, rootId) }));
	showToast(message, UNDO);
}

/** Selects a node and zooms to it, after showing it if it is hidden. */
export function goTo(id: string): void {
	if (!state.ws.nodes[id]) return;
	const { choice, shown } = mapOf(state.ws, state.choice);
	if (choice.only && !shown.ids.has(id)) return showOnly([id]);
	setState((s) => ({
		choice: revealed(s, [id]),
		selection: { kind: "node", id },
		panelOpen: true,
		dialog: null,
		...zoomRequest([id]),
	}));
}

/** Whether something selected still exists, so the side panel has something to show. */
export function hasSelection(s: AppState): boolean {
	const sel = s.selection;
	if (!sel) return false;
	if (sel.kind === "node") return sel.id in s.ws.nodes;
	return sel.linkIds.some((id) => id in s.ws.links);
}

export function togglePanel(): void {
	setState((s) => ({ panelOpen: !s.panelOpen }));
}

/** Makes a node, inside another or not, and shows its form. */
export function createNode(homeId?: string, typeId?: string): void {
	const typeIds = new Set([
		...(typeId ? [typeId] : []),
		...defaultTypeIds(state.ws),
	]);
	const [next, id] = addNode(state.ws, { typeIds: [...typeIds] }, homeId);
	commit(next);
	setState((s) => {
		const { choice, shown } = mapOf(s.ws, s.choice);
		return {
			choice: shown.ids.has(id)
				? choice
				: choice.only
					? { ...choice, only: [...choice.only, id] }
					: revealed(s, [id]),
			selection: { kind: "node", id },
			panelOpen: true,
			editFocus: id,
			...zoomRequest([id]),
		};
	});
}

export function removeNode(id: string, confirmed = false): void {
	const node = state.ws.nodes[id];
	if (!node) return;
	const { idx } = derive(state.ws);
	if (!confirmed && goesWith(idx, id).gone.size > 1) {
		setState({ dialog: { kind: "deleteNode", id } });
		return;
	}
	commit(deleteNode(state.ws, id, idx));
	setState({ selection: null, dialog: null });
	showToast(`Deleted “${node.name || "Untitled"}”`, UNDO);
}

export function removeLink(id: string): void {
	if (!state.ws.links[id]) return;
	commit(deleteLink(state.ws, id));
	setState((s) => ({
		selection: s.selection?.kind === "links" ? null : s.selection,
	}));
	showToast("Deleted link", UNDO);
}

export function startLinking(): void {
	const sel = state.selection;
	setState({
		linking: { from: sel?.kind === "node" ? sel.id : undefined },
	});
}

/** The relationship that new links get unless another is chosen: the last one used. */
export function usualRelationship(ws: Workspace): string {
	const last = readSetting<string | undefined>(
		`relationship:${ws.id}`,
		undefined,
	);
	return last && ws.relationships[last] ? last : DEPENDS_ON;
}

/** Chooses the relationship in link mode. Kept for the links after it. */
export function linkAs(relationshipId: string): void {
	if (!state.linking || !state.ws.relationships[relationshipId]) return;
	rememberRelationship(relationshipId);
	setState({ linking: { ...state.linking, relationshipId } });
}

export function cancelLinking(): void {
	setState({ linking: null });
}

/** Why a link can't be made, in a sentence. */
export function problemText(ws: Workspace, problem: LinkProblem): string {
	switch (problem.kind) {
		case "self":
			return "A node can’t be linked to itself.";
		case "duplicate":
			return "That link already exists.";
		case "missing":
			return "That no longer exists.";
		case "types":
			return `That relationship goes ${problem.why}.`;
		case "circle":
			return `That closes a circle, and ${problem.circle.what}: ${circleText(ws, problem.circle.ids)}.`;
	}
}

/** The relationship for a new link: the last one used here, if it allows these types. */
function relationshipFor(ws: Workspace, from: string, to: string): string {
	const order = [
		usualRelationship(ws),
		DEPENDS_ON,
		...Object.keys(ws.relationships),
	];
	const fits = order.find((id) => {
		const rel = ws.relationships[id];
		return rel && !typeProblem(ws, rel, from, to);
	});
	return fits ?? RELATES_TO;
}

/** Remembered for the next new link. */
export function rememberRelationship(id: string): void {
	writeSetting(`relationship:${state.ws.id}`, id);
}

/** Link `from` → `to`; says why when it can't. */
export function link(
	from: string,
	to: string,
	relationshipId = relationshipFor(state.ws, from, to),
): void {
	const result = addLink(state.ws, relationshipId, from, to);
	setState({ linking: null });
	if (!Array.isArray(result)) {
		showToast(
			result.kind === "duplicate"
				? `“${state.ws.nodes[from]?.name || "Untitled"}” ${wording(state.ws.relationships[relationshipId])} that already.`
				: problemText(state.ws, result),
		);
		// The one that is there can be given another relationship.
		if (result.kind === "duplicate")
			select({ kind: "links", linkIds: [result.linkId] });
		return;
	}
	commit(result[0]);
	select({ kind: "links", linkIds: [result[1]] });
}

/** Why the link can't be changed like this; undefined when it can. */
export function whyNot(
	ws: Workspace,
	l: Link,
	patch: Partial<Link>,
): string | undefined {
	const problem = linkProblem(ws, { ...l, ...patch });
	return problem && problemText(ws, problem);
}

/** A node was clicked while in link mode. */
export function linkClick(id: string): void {
	const { from, relationshipId } = state.linking ?? {};
	if (!from) {
		setState({
			linking: { from: id, relationshipId },
			selection: { kind: "node", id },
		});
		return;
	}
	const { ws } = state;
	const usual = usualRelationship(ws);
	const used = relationshipId ?? relationshipFor(ws, from, id);
	link(from, id, used);
	if (!relationshipId && used !== usual && state.ws !== ws)
		showToast(
			`“${wording(ws.relationships[usual])}” doesn’t go between these, so it is “${wording(ws.relationships[used])}”.`,
		);
}
