import { useLayoutEffect, useRef } from "preact/hooks";
import {
	getState,
	type ModelTab,
	redo,
	setState,
	undo,
	useStore,
} from "../state/store";
import { Icon } from "./icons";
import { LevelsTab } from "./LevelsTab";
import { RelationshipsTab } from "./RelationshipsTab";
import { TypesTab } from "./TypeEditor";

const TABS: [ModelTab, string][] = [
	["levels", "Levels"],
	["types", "Types"],
	["relationships", "Relationships"],
];

/** What the workspace is made of: its levels, types and relationships. */
export function ModelDialog({
	tab,
	id,
	upgraded,
}: {
	tab: ModelTab;
	id?: string;
	upgraded?: boolean;
}) {
	const name = useStore((s) => s.ws.name);
	const canUndo = useStore((s) => s.past.length > 0);
	const canRedo = useStore((s) => s.future.length > 0);
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const close = () => setState({ dialog: null });
	const go = (to: ModelTab) =>
		setState({ dialog: { kind: "model", tab: to, upgraded } });
	return (
		<dialog
			ref={ref}
			class="modal types"
			aria-labelledby="model-title"
			onClose={() => {
				// The palette may have taken its place.
				if (getState().dialog?.kind === "model") close();
			}}
			onKeyDown={(e) => {
				const t = e.target as HTMLElement;
				if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
				if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
					e.preventDefault();
					e.shiftKey ? redo() : undo();
				}
			}}
		>
			<div class="mh">
				<Icon name="types" />
				<h2 id="model-title">Model</h2>
				<span class="muted">{name}</span>
				<button
					type="button"
					class="btn ic"
					aria-label="Close"
					onClick={close}
				>
					<Icon name="x" />
				</button>
			</div>
			<div class="tabs" role="tablist" aria-label="Model">
				{TABS.map(([key, label], i) => (
					<button
						key={key}
						type="button"
						role="tab"
						id={`model-tab-${key}`}
						aria-selected={tab === key}
						aria-controls="model-panel"
						class={tab === key ? "on" : ""}
						tabIndex={tab === key ? 0 : -1}
						onClick={() => go(key)}
						onKeyDown={(e) => {
							const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
							const to = by && TABS[i + by]?.[0];
							if (!to) return;
							go(to);
							document.getElementById(`model-tab-${to}`)?.focus();
						}}
					>
						{label}
					</button>
				))}
			</div>
			<div
				class="model-panel"
				id="model-panel"
				role="tabpanel"
				aria-labelledby={`model-tab-${tab}`}
			>
				{tab === "levels" && <LevelsTab upgraded={upgraded} />}
				{tab === "types" && <TypesTab key={id} initial={id} />}
				{tab === "relationships" && (
					<RelationshipsTab key={id} initial={id} />
				)}
			</div>
			<div class="mf">
				<button
					type="button"
					class="btn o"
					disabled={!canUndo}
					onClick={undo}
					title="Undo (Ctrl+Z)"
				>
					<Icon name="undo" />
					Undo
				</button>
				<button
					type="button"
					class="btn ic o"
					disabled={!canRedo}
					onClick={redo}
					aria-label="Redo"
					title="Redo (Ctrl+Shift+Z)"
				>
					<Icon name="redo" />
				</button>
				<span class="sp" />
				<span class="muted">Changes save as you go.</span>
				<button type="button" class="btn p" onClick={close}>
					Done
				</button>
			</div>
		</dialog>
	);
}
