import { ReactFlowProvider } from "@xyflow/react";
import { useEffect } from "preact/hooks";
import { childrenOf } from "../model/graph";
import {
	cancelLinking,
	collapseAll,
	createNode,
	derive,
	getState,
	redo,
	removeLink,
	openTypes,
	removeNode,
	select,
	setState,
	startLinking,
	toggleChrome,
	toggleExpand,
	hasSelection,
	togglePanel,
	undo,
	useStore,
} from "../state/store";
import { Canvas } from "./Canvas";
import {
	Dialogs,
	ImportInput,
	ShowChrome,
	StorageBanner,
	ToastBar,
	TopBar,
} from "./chrome";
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
	return target instanceof HTMLElement && target.matches(".react-flow__node")
		? target
		: null;
}

const DIRS: Record<string, [number, number]> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
};

/** Moves focus to the nearest node in the arrow's direction. */
function moveFocus(from: HTMLElement, [dx, dy]: [number, number]): void {
	const a = from.getBoundingClientRect();
	const ax = a.left + a.width / 2;
	const ay = a.top + a.height / 2;
	let best: HTMLElement | undefined;
	let bestScore = Infinity;
	for (const el of document.querySelectorAll<HTMLElement>(
		".react-flow__node",
	)) {
		if (el === from) continue;
		const b = el.getBoundingClientRect();
		const along =
			(b.left + b.width / 2 - ax) * dx + (b.top + b.height / 2 - ay) * dy;
		const across = Math.abs(
			(b.left + b.width / 2 - ax) * dy + (b.top + b.height / 2 - ay) * dx,
		);
		if (along <= 1) continue;
		// Prefer what is straight ahead over what is merely close.
		const score = along + across * 2;
		if (score < bestScore) {
			bestScore = score;
			best = el;
		}
	}
	best?.focus();
}

function useShortcuts() {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = getState();
			const mod = e.metaKey || e.ctrlKey;
			const key = e.key.toLowerCase();
			if (mod && key === "k" && !e.shiftKey && !e.altKey) {
				e.preventDefault();
				if (!s.dialog) setState({ dialog: { kind: "search" } });
				return;
			}
			if (s.dialog || isTyping(e.target)) return;
			const card = focusedNode(e.target);
			const cardId = card?.dataset.id;
			if (mod && key === "z") e.shiftKey ? redo() : undo();
			else if (mod && key === "y") redo();
			else if (mod || e.altKey) return;
			else if (card && DIRS[e.key]) moveFocus(card, DIRS[e.key]!);
			else if (card && cardId && (e.key === "Enter" || e.key === " ")) {
				const selected =
					s.selection?.kind === "node" && s.selection.id === cardId;
				if (
					selected &&
					e.key === "Enter" &&
					childrenOf(derive(s.ws).idx, cardId).length
				) {
					toggleExpand(cardId);
					// The card is redrawn as a group (or back): keep focus on it.
					focusNode(cardId);
				} else select({ kind: "node", id: cardId });
			} else if (e.key === "Escape") {
				if (s.peek) setState({ peek: null });
				else if (s.linking) cancelLinking();
				else setState({ selection: null });
			} else if (e.key === "/") setState({ dialog: { kind: "search" } });
			else if (e.key === "?") setState({ dialog: { kind: "shortcuts" } });
			else if (e.key === "\\") togglePanel();
			else if (key === "f") toggleChrome();
			else if (key === "c") collapseAll();
			else if (key === "t") openTypes();
			else if (key === "n") createNode();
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
				!(e.target instanceof HTMLButtonElement) &&
				childrenOf(derive(s.ws).idx, s.selection.id).length
			)
				toggleExpand(s.selection.id);
			else return;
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
				{chromeHidden ? <ShowChrome /> : <TopBar />}
				<StorageBanner />
				<main class="body">
					<Canvas />
					{panelShown && <Inspector />}
				</main>
				<Peek />
				<ToastBar />
				<Dialogs />
				<ImportInput />
			</div>
		</ReactFlowProvider>
	);
}
