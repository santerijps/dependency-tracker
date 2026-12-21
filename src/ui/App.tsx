import { ReactFlowProvider } from "@xyflow/react";
import { useEffect } from "preact/hooks";
import { childrenOf } from "../model/graph";
import {
	cancelLinking,
	createNode,
	derive,
	getState,
	redo,
	removeLink,
	removeNode,
	setState,
	startLinking,
	toggleExpand,
	togglePanel,
	undo,
	useStore,
} from "../state/store";
import { Canvas } from "./Canvas";
import {
	Dialogs,
	ImportInput,
	StorageBanner,
	ToastBar,
	TopBar,
} from "./chrome";
import { Inspector } from "./Inspector";
import { Peek } from "./Peek";

function isTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
	);
}

function useShortcuts() {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = getState();
			if (s.dialog || isTyping(e.target)) return;
			const mod = e.metaKey || e.ctrlKey;
			const key = e.key.toLowerCase();
			if (mod && key === "z") e.shiftKey ? redo() : undo();
			else if (mod && key === "y") redo();
			else if (mod || e.altKey) return;
			else if (e.key === "Escape") {
				if (s.peek) setState({ peek: null });
				else if (s.linking) cancelLinking();
				else setState({ selection: null });
			} else if (e.key === "\\") togglePanel();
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
	const panelOpen = useStore((s) => s.panelOpen);
	useShortcuts();
	if (!ready) return <p class="boot">Opening your workspace…</p>;
	return (
		<ReactFlowProvider>
			<div class="app">
				<TopBar />
				<StorageBanner />
				<main class="body">
					<Canvas />
					{panelOpen && <Inspector />}
				</main>
				<Peek />
				<ToastBar />
				<Dialogs />
				<ImportInput />
			</div>
		</ReactFlowProvider>
	);
}
