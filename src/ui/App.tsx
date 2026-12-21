import { ReactFlowProvider } from "@xyflow/react";
import { useEffect } from "preact/hooks";
import { childrenOf } from "../model/graph";
import {
	derive,
	getState,
	setState,
	toggleExpand,
	togglePanel,
	useStore,
} from "../state/store";
import { Canvas } from "./Canvas";
import { Icon } from "./icons";
import { Inspector } from "./Inspector";

function Logo() {
	return (
		<svg class="logo" viewBox="0 0 32 32" aria-hidden="true">
			<rect width="32" height="32" rx="7" fill="#101113" />
			<path
				d="M10 10.5 L22 10.5 M10 10.5 L16 21.5"
				stroke="#e9eaec"
				stroke-width="2"
				fill="none"
			/>
			<path
				d="M22 10.5 L16 21.5"
				stroke="#ff6a5c"
				stroke-width="2"
				stroke-dasharray="2.5 2"
				fill="none"
			/>
			<rect x="5" y="6" width="9" height="9" rx="2" fill="#7d9bff" />
			<rect x="18" y="6" width="9" height="9" rx="2" fill="#e9eaec" />
			<rect x="11.5" y="18" width="9" height="9" rx="2" fill="#4cc79a" />
		</svg>
	);
}

function TopBar() {
	const wsName = useStore((s) => s.ws.name);
	const panelOpen = useStore((s) => s.panelOpen);
	return (
		<header class="top">
			<span class="ws">
				<Logo />
				<span>{wsName}</span>
			</span>
			<span class="sp" />
			<button
				type="button"
				class={`btn ic${panelOpen ? " on" : ""}`}
				aria-label={panelOpen ? "Hide side panel" : "Show side panel"}
				aria-pressed={panelOpen}
				title="Toggle side panel (\)"
				onClick={togglePanel}
			>
				<Icon name="panel" />
			</button>
		</header>
	);
}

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
			if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey)
				return;
			const { selection, ws } = getState();
			if (e.key === "Escape") setState({ selection: null });
			else if (e.key === "\\") togglePanel();
			else if (
				e.key === "Enter" &&
				selection?.kind === "node" &&
				childrenOf(derive(ws).idx, selection.id).length
			) {
				// Let focused buttons handle their own Enter.
				if (e.target instanceof HTMLButtonElement) return;
				toggleExpand(selection.id);
			} else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}

export function App() {
	const panelOpen = useStore((s) => s.panelOpen);
	useShortcuts();
	return (
		<ReactFlowProvider>
			<div class="app">
				<TopBar />
				<main class="body">
					<Canvas />
					{panelOpen && <Inspector />}
				</main>
			</div>
		</ReactFlowProvider>
	);
}
