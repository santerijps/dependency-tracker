import { ReactFlowProvider } from "@xyflow/react";
import { useEffect } from "preact/hooks";
import {
	cancelLinking,
	linkAs,
	createNode,
	getState,
	redo,
	removeLink,
	openModel,
	openSearch,
	leaveOnly,
	mapOf,
	showOnly,
	removeNode,
	select,
	setState,
	startLinking,
	toggleChrome,
	toggleContents,
	toTopLevel,
	hasSelection,
	linkClick,
	togglePanel,
	undo,
	useStore,
	zoomTo,
} from "../state/store";
import { relationshipList } from "../model/relationships";
import { Canvas } from "./Canvas";
import {
	Dialogs,
	ImportInput,
	ShowChrome,
	StorageBanner,
	ToastBar,
	TopBar,
} from "./chrome";
import { FilterBar, OnlyBar } from "./Filters";
import { Foot } from "./Foot";
import { Inspector } from "./Inspector";
import { focusNode } from "./Palette";
import { Peek } from "./Peek";

function isTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
	);
}

/** The node card that has keyboard focus, if any. */
function focusedNode(target: EventTarget | null): HTMLElement | null {
	return target instanceof HTMLElement &&
		target.matches(".react-flow__node-card")
		? target
		: null;
}

const DIRS: Record<string, [number, number]> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
};

/** The card straight ahead in the arrow's direction. */
function nearest(from: string, [dx, dy]: [number, number]): string | undefined {
	const el = (id: string) =>
		document.querySelector<HTMLElement>(
			`.react-flow__node-card[data-id="${CSS.escape(id)}"]`,
		);
	const a = el(from)?.getBoundingClientRect();
	if (!a) return undefined;
	let best: string | undefined;
	let bestScore = Infinity;
	for (const other of document.querySelectorAll<HTMLElement>(
		".react-flow__node-card",
	)) {
		if (other.dataset.id === from) continue;
		const b = other.getBoundingClientRect();
		const x = b.left + b.width / 2 - a.left - a.width / 2;
		const y = b.top + b.height / 2 - a.top - a.height / 2;
		const along = x * dx + y * dy;
		const across = Math.abs(x * dy + y * dx);
		// To the side means in the same row.
		if (along <= 1 || (dx && across > (a.height + b.height) / 2)) continue;
		// Prefer what is straight ahead over what is merely close.
		const score = along + across * 2;
		if (score < bestScore) {
			bestScore = score;
			best = other.dataset.id;
		}
	}
	return best;
}

/** Up goes to a home and down to what is inside; without any, to the nearest. */
function moveFocus(from: string, dir: [number, number]): void {
	const s = getState();
	const { shown } = mapOf(s.ws, s.choice);
	const next =
		dir[1] < 0
			? shown.homes.get(from)?.[0]
			: dir[1] > 0
				? shown.nodes.find((n) => shown.homes.get(n.id)?.includes(from))
						?.id
				: undefined;
	const to = next ?? nearest(from, dir);
	if (!to) return;
	zoomTo([to]);
	focusNode(to);
}

/** Enter on a selected node: opens it, or closes it. */
function openOrClose(id: string): boolean {
	const s = getState();
	const { shown } = mapOf(s.ws, s.choice);
	if (
		![shown.openable, shown.closable, shown.filtered].some((x) => x.has(id))
	)
		return false;
	toggleContents(id);
	return true;
}

function useShortcuts() {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = getState();
			// One that was closed just now may not have said so yet.
			const inDialog =
				s.dialog && document.querySelector("dialog[open]") !== null;
			const mod = e.metaKey || e.ctrlKey;
			const key = e.key.toLowerCase();
			const find = mod && !e.altKey && key === "k" && !e.shiftKey;
			const command = mod && !e.altKey && key === "p" && e.shiftKey;
			if (find || command) {
				e.preventDefault();
				// The Model dialog saves as you go, so it can make way.
				if (!inDialog || s.dialog?.kind === "model")
					openSearch(command ? ">" : undefined);
				return;
			}
			if (inDialog || isTyping(e.target)) return;
			const card = focusedNode(e.target);
			const cardId = card?.dataset.id;
			const edge =
				e.target instanceof Element &&
				e.target.closest<SVGElement>(".react-flow__edge");
			if (edge && !mod && (e.key === "Enter" || e.key === " ")) {
				const line = mapOf(s.ws, s.choice).shown.lines.find(
					(l) => l.id === edge.dataset.id,
				);
				if (line)
					select({
						kind: "links",
						linkIds: line.links.map((l) => l.id),
					});
				e.preventDefault();
				return;
			}
			if (mod && key === "z") e.shiftKey ? redo() : undo();
			else if (mod && key === "y") redo();
			else if (mod || e.altKey) return;
			else if (cardId && DIRS[e.key]) moveFocus(cardId, DIRS[e.key]!);
			else if (cardId && (e.key === "Enter" || e.key === " ")) {
				if (s.linking) linkClick(cardId);
				else if (
					s.selection?.kind !== "node" ||
					s.selection.id !== cardId
				)
					select({ kind: "node", id: cardId });
				else if (e.key === "Enter") openOrClose(cardId);
			} else if (e.key === "Escape") {
				if (s.peek) setState({ peek: null });
				else if (s.linking) cancelLinking();
				else if (s.selection) setState({ selection: null });
				else if (s.choice.only) leaveOnly();
			} else if (e.key === "/") openSearch();
			else if (e.key === ">") openSearch(">");
			else if (s.linking && /^[1-9]$/.test(e.key)) {
				const rel = relationshipList(s.ws)[Number(e.key) - 1];
				if (rel) linkAs(rel.id);
			} else if (e.key === "?")
				setState({ dialog: { kind: "shortcuts" } });
			else if (e.key === "\\") togglePanel();
			else if (key === "f") toggleChrome();
			else if (key === "c") toTopLevel();
			else if (key === "t") openModel();
			else if (key === "o") {
				const id =
					cardId ??
					(s.selection?.kind === "node" ? s.selection.id : undefined);
				if (!id) return;
				showOnly([id]);
				focusNode(id);
			} else if (key === "n") createNode();
			else if (key === "l") (s.linking ? cancelLinking : startLinking)();
			else if (e.key === "Delete" || e.key === "Backspace") {
				const sel = s.selection;
				if (sel?.kind === "node") removeNode(sel.id);
				else if (sel?.kind === "links" && sel.linkIds.length === 1)
					removeLink(sel.linkIds[0]!);
				else return;
			} else if (
				e.key === "Enter" &&
				s.selection?.kind === "node" &&
				!(
					e.target instanceof Element && e.target.closest("button, a")
				) &&
				!edge &&
				openOrClose(s.selection.id)
			) {
				// Done.
			} else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}

export function App() {
	const ready = useStore((s) => s.ready);
	// The panel only ever shows the selection; with nothing selected it closes.
	const panelShown = useStore((s) => s.panelOpen && hasSelection(s));
	const chromeHidden = useStore((s) => s.chromeHidden);
	useShortcuts();
	if (!ready) return <p class="boot">Opening your workspace…</p>;
	return (
		<ReactFlowProvider>
			<div class={`app${chromeHidden ? " bare" : ""}`}>
				{chromeHidden ? (
					<ShowChrome />
				) : (
					<>
						<TopBar />
						<FilterBar />
					</>
				)}
				<StorageBanner />
				<OnlyBar />
				<main class="body">
					<Canvas />
					{panelShown && <Inspector />}
				</main>
				{!chromeHidden && <Foot />}
				<Peek />
				<ToastBar />
				<Dialogs />
				<ImportInput />
			</div>
		</ReactFlowProvider>
	);
}
