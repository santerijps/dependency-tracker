import { useEffect, useRef, useState } from "preact/hooks";
import {
	addLink,
	addNode,
	deleteLink,
	deleteNode,
	duplicateWorkspace,
	emptyWorkspace,
	subtree,
} from "../model/edit";
import agentGuide from "../../docs/agent-guide.md" with { type: "text" };
import { checkWorkspaceFile, type FileCheck } from "../model/check";
import { serializeWorkspace } from "../model/file";
import {
	ancestors,
	childrenOf,
	indexGraph,
	revealLinks,
	type GraphIndex,
} from "../model/graph";
import { sampleWorkspace } from "../model/sample";
import { defaultTypeIds } from "../model/schema";
import { evaluate, type Evaluation } from "../model/status";
import type { Workspace } from "../model/types";
import {
	deleteWorkspace as dbDelete,
	listWorkspaces,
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
	| { kind: "types"; typeId?: string }
	| { kind: "search" }
	| { kind: "importReport"; fileName: string; check: FileCheck }
	| { kind: "openapi"; targetId?: string }
	| { kind: "endpoint"; id: string }
	| { kind: "shortcuts" }
	| null;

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
	/** true: Undo undoes the last edit; a function: Undo runs it instead. */
	undo: boolean | (() => void);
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
	/** Ids of nodes expanded in place. */
	expanded: ReadonlySet<string>;
	selection: Selection;
	panelOpen: boolean;
	/** The top bar and canvas controls, hidden for more room. */
	chromeHidden: boolean;
	/** Ask the canvas to zoom to these nodes once they are laid out. */
	focus: { ids: string[]; seq: number } | null;
	/** Keep this node where it is on screen through the next layout. */
	anchor: string | null;
	/** Link mode: the next node clicked becomes the dependency of `from`. */
	linking: { from?: string } | null;
	toast: Toast | null;
	dialog: Dialog;
	/** A node whose name field should take focus (just created). */
	editFocus: string | null;
	/** The endpoint whose panel shows its form instead of its spec. */
	editingSpec: string | null;
	peek: Peek | null;
}

let state: AppState = {
	ready: false,
	ws: emptyWorkspace("My workspace"),
	workspaces: [],
	storageOk: true,
	past: [],
	future: [],
	expanded: new Set(),
	selection: null,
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
	if (patch.expanded)
		writeSetting(`expanded:${state.ws.id}`, [...patch.expanded]);
	for (const listener of listeners) listener();
}

/** Subscribe a component to part of the state; it re-renders only when that part changes. */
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

export function showToast(
	message: string,
	undoable: boolean | (() => void) = false,
): void {
	const seq = ++toastSeq;
	setState({ toast: { message, undo: undoable, seq } });
	setTimeout(() => {
		if (state.toast?.seq === seq) setState({ toast: null });
	}, 6000);
}

/* ---------- workspaces ---------- */

/** Make `ws` the open workspace, with fresh history and its saved expansion. */
function open(ws: Workspace): void {
	lastKey = undefined;
	writeSetting("current", ws.id);
	setState({
		ws,
		past: [],
		future: [],
		expanded: new Set(
			readSetting<string[]>(`expanded:${ws.id}`, []).filter(
				(id) => ws.nodes[id],
			),
		),
		selection: null,
		linking: null,
		focus: null,
		anchor: null,
		dialog: null,
		peek: null,
	});
}

export async function init(): Promise<void> {
	try {
		const workspaces = await listWorkspaces();
		const currentId = readSetting<string | undefined>("current", undefined);
		const id =
			workspaces.find((w) => w.id === currentId)?.id ?? workspaces[0]?.id;
		const ws = id ? await loadWorkspace(id) : undefined;
		setState({ workspaces });
		if (ws) open(ws);
		else await createWorkspace(emptyWorkspace("My workspace"));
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
	const ws = await loadWorkspace(id).catch(() => undefined);
	if (ws) open(ws);
	else showToast("That workspace couldn’t be opened.");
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
	return createWorkspace({ ...sampleWorkspace(), id: crypto.randomUUID() });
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
	writeSetting(`expanded:${gone}`, undefined);
	const rest = state.workspaces.filter((w) => w.id !== gone);
	setState({ workspaces: rest, dialog: null });
	const next =
		rest[0] && (await loadWorkspace(rest[0].id).catch(() => undefined));
	if (next) open(next);
	else await createWorkspace(emptyWorkspace("My workspace"));
}

export function exportCurrent(): void {
	const blob = new Blob([serializeWorkspace(state.ws)], {
		type: "application/json",
	});
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `${state.ws.name.replace(/[^\w\- ]+/g, "").trim() || "workspace"}.json`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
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
	if (check.ws && !check.problems.length) await importWorkspace(check.ws);
	else
		setState({
			dialog: { kind: "importReport", fileName: file.name, check },
		});
}

export async function importWorkspace(ws: Workspace): Promise<void> {
	const name = state.workspaces.some((w) => w.name === ws.name)
		? `${ws.name} (imported)`
		: ws.name;
	await createWorkspace({ ...ws, name });
	showToast(`Imported “${name}”`);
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

export function toggleExpand(id: string): void {
	setState((s) => {
		const expanded = new Set(s.expanded);
		if (expanded.has(id)) {
			// Collapsing also collapses everything inside, so it reopens tidy.
			for (const other of subtree(s.ws, id)) expanded.delete(other);
		} else {
			expanded.add(id);
		}
		return { expanded, anchor: id };
	});
}

/** Expanded nodes that are drawn as open groups: they have children. */
export function openGroups(s: AppState): string[] {
	const { idx } = derive(s.ws);
	return [...s.expanded].filter((id) => childrenOf(idx, id).length > 0);
}

/** The top-level node above `id`, or `id` itself. */
function rootOf(ws: Workspace, id: string): string {
	return ancestors(ws, id)[0] ?? id;
}

/**
 * Collapse every open node. The view stays put around the selection's top-level
 * node (else the first one that was open), and the message's Undo reopens
 * exactly what was open.
 */
export function collapseAll(): void {
	const open = openGroups(state);
	if (!open.length) return;
	const before = state.expanded;
	const sel = state.selection;
	const selId =
		sel?.kind === "node"
			? sel.id
			: sel?.kind === "links"
				? state.ws.links[sel.linkIds[0] ?? ""]?.from
				: undefined;
	const anchor =
		selId && state.ws.nodes[selId]
			? rootOf(state.ws, selId)
			: rootOf(state.ws, open[0]!);
	setState({ expanded: new Set(), anchor });
	const wsId = state.ws.id;
	showToast(
		`Collapsed ${open.length} ${open.length === 1 ? "node" : "nodes"}`,
		() => {
			if (state.ws.id !== wsId) return;
			setState({
				expanded: new Set(
					[...before].filter((id) => state.ws.nodes[id]),
				),
				anchor,
				toast: null,
			});
		},
	);
}

export function select(selection: Selection): void {
	setState((s) => ({
		selection,
		panelOpen: selection ? true : s.panelOpen,
	}));
}

/** Expand only the ancestors needed to show the given links, then zoom to their ends. */
export function reveal(linkIds: string[]): void {
	setState((s) => {
		const ids = linkIds.flatMap((id) => {
			const link = s.ws.links[id];
			return link ? [link.from, link.to] : [];
		});
		return {
			expanded: revealLinks(s.ws, s.expanded, linkIds),
			focus: { ids, seq: ++focusSeq },
		};
	});
}

export function zoomTo(ids: string[]): void {
	setState({ focus: { ids, seq: ++focusSeq } });
}

export function openTypes(typeId?: string): void {
	setState({ dialog: { kind: "types", typeId }, peek: null });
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
	setState((s) => ({ expanded: new Set([...s.expanded, rootId]) }));
	showToast(message, true);
}

/** Expands the node's ancestors, selects it and zooms to it. */
export function goTo(id: string): void {
	setState((s) => {
		if (!s.ws.nodes[id]) return {};
		const expanded = new Set(s.expanded);
		for (const a of ancestors(s.ws, id)) expanded.add(a);
		return {
			expanded,
			selection: { kind: "node", id },
			panelOpen: true,
			dialog: null,
			focus: { ids: [id], seq: ++focusSeq },
		};
	});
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

export function createNode(parentId?: string): void {
	const [next, id] = addNode(state.ws, {
		parentId,
		typeIds: defaultTypeIds(state.ws),
	});
	commit(next);
	setState((s) => {
		const expanded = new Set(s.expanded);
		if (parentId) expanded.add(parentId);
		return {
			expanded,
			selection: { kind: "node", id },
			panelOpen: true,
			editFocus: id,
			focus: { ids: [id], seq: ++focusSeq },
		};
	});
}

export function removeNode(id: string, confirmed = false): void {
	const node = state.ws.nodes[id];
	if (!node) return;
	const count = subtree(state.ws, id).size - 1;
	if (count > 0 && !confirmed) {
		setState({ dialog: { kind: "deleteNode", id } });
		return;
	}
	commit(deleteNode(state.ws, id));
	setState({ selection: null, dialog: null });
	showToast(`Deleted “${node.name || "Untitled"}”`, true);
}

export function removeLink(id: string): void {
	if (!state.ws.links[id]) return;
	commit(deleteLink(state.ws, id));
	setState({ selection: null });
	showToast("Deleted link", true);
}

export function startLinking(): void {
	const sel = state.selection;
	setState({
		linking: { from: sel?.kind === "node" ? sel.id : undefined },
	});
}

export function cancelLinking(): void {
	setState({ linking: null });
}

/** Link `from` → `to`; says why when it can't. */
export function link(from: string, to: string): void {
	const result = addLink(state.ws, from, to);
	if (typeof result === "string") {
		showToast(
			result === "self"
				? "A node can’t require itself."
				: result === "duplicate"
					? "That link already exists."
					: "That node no longer exists.",
		);
		setState({ linking: null });
		return;
	}
	commit(result[0]);
	setState({
		linking: null,
		selection: { kind: "links", linkIds: [result[1]] },
		panelOpen: true,
	});
}

/** A node was clicked while in link mode. */
export function linkClick(id: string): void {
	const from = state.linking?.from;
	if (!from)
		setState({ linking: { from: id }, selection: { kind: "node", id } });
	else link(from, id);
}
