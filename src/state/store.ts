import { useEffect, useRef, useState } from "preact/hooks";
import { indexGraph, revealLinks, type GraphIndex } from "../model/graph";
import { sampleWorkspace } from "../model/sample";
import { evaluate, type Evaluation } from "../model/status";
import type { Workspace } from "../model/types";

export type Selection =
	{ kind: "node"; id: string } | { kind: "links"; linkIds: string[] } | null;

export interface AppState {
	ws: Workspace;
	/** Ids of nodes expanded in place. */
	expanded: ReadonlySet<string>;
	selection: Selection;
	panelOpen: boolean;
	/** Ask the canvas to zoom to these nodes once they are laid out. */
	focus: { ids: string[]; seq: number } | null;
	/** Keep this node where it is on screen through the next layout. */
	anchor: string | null;
}

let state: AppState = {
	ws: sampleWorkspace(),
	expanded: new Set(),
	selection: null,
	panelOpen: false,
	focus: null,
	anchor: null,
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

/* ---------- actions ---------- */

let focusSeq = 0;

export function toggleExpand(id: string): void {
	setState((s) => {
		const expanded = new Set(s.expanded);
		if (expanded.has(id)) {
			expanded.delete(id);
			// Collapsing also collapses everything inside, so it reopens tidy.
			for (const other of [...expanded])
				if (isInside(s.ws, other, id)) expanded.delete(other);
		} else {
			expanded.add(id);
		}
		return { expanded, anchor: id };
	});
}

function isInside(ws: Workspace, id: string, ancestorId: string): boolean {
	let parentId = ws.nodes[id]?.parentId;
	const seen = new Set<string>();
	while (parentId && !seen.has(parentId)) {
		if (parentId === ancestorId) return true;
		seen.add(parentId);
		parentId = ws.nodes[parentId]?.parentId;
	}
	return false;
}

export function select(selection: Selection): void {
	setState((s) => ({ selection, panelOpen: selection ? true : s.panelOpen }));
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

export function togglePanel(): void {
	setState((s) => ({ panelOpen: !s.panelOpen }));
}
