import { Fragment, type ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { goesWith } from "../model/graph";
import { addView, updateView } from "../model/views";
import {
	copyAgentGuide,
	createNode,
	deleteCurrent,
	duplicateCurrent,
	exportCurrent,
	importFile,
	newWorkspace,
	openSample,
	openModel,
	openSearch,
	pickImportFile,
	linkAs,
	usualRelationship,
	commit,
	deleteOldCopy,
	derive,
	exportOld,
	getState,
	mapOf,
	redo,
	removeNode,
	renameWorkspace,
	setState,
	startLinking,
	cancelLinking,
	switchWorkspace,
	toggleChrome,
	hasSelection,
	togglePanel,
	undo,
	useStore,
} from "../state/store";
import { Icon } from "./icons";
import { ImportReport } from "./ImportReport";
import { OpenApiDialog } from "./OpenApiDialog";
import { SpecDialog } from "./SpecView";
import { Palette } from "./Palette";
import { ModelDialog } from "./ModelDialog";
import { names } from "./panelParts";
import { MOD, plural } from "./format";
import { relationshipList, wording } from "../model/relationships";

export function Logo() {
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

export function ImportInput() {
	return (
		<input
			id="import-file"
			type="file"
			accept=".json,application/json"
			hidden
			onChange={(e) => {
				const file = e.currentTarget.files?.[0];
				e.currentTarget.value = "";
				if (file) void importFile(file);
			}}
		/>
	);
}

function WorkspaceMenu() {
	const ws = useStore((s) => s.ws);
	const workspaces = useStore((s) => s.workspaces);
	const hasOld = useStore((s) => s.hasOld);
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const onDown = (e: PointerEvent) => {
			if (!root.current?.contains(e.target as Node)) setOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				setOpen(false);
				root.current?.querySelector<HTMLElement>(".ws")?.focus();
			}
		};
		addEventListener("pointerdown", onDown);
		addEventListener("keydown", onKey);
		return () => {
			removeEventListener("pointerdown", onDown);
			removeEventListener("keydown", onKey);
		};
	}, [open]);
	const run = (fn: () => void) => () => {
		setOpen(false);
		fn();
	};
	return (
		<div class="ws-menu" ref={root}>
			<button
				type="button"
				class="btn ws"
				aria-expanded={open}
				aria-haspopup="true"
				onClick={() => setOpen(!open)}
			>
				<Logo />
				<span class="ws-name">{ws.name}</span>
				<Icon name="down" />
			</button>
			{open && (
				<div class="menu" role="group" aria-label="Workspaces">
					<div class="menu-label">Workspaces</div>
					{workspaces.map((w) => (
						<button
							key={w.id}
							type="button"
							class={`mi${w.id === ws.id ? " on" : ""}`}
							aria-current={w.id === ws.id}
							onClick={run(() => void switchWorkspace(w.id))}
						>
							<Icon name="ws" />
							<span class="mi-text">{w.name}</span>
							<small>
								{w.nodeCount}{" "}
								{w.nodeCount === 1 ? "node" : "nodes"}
							</small>
						</button>
					))}
					<div class="menu-sep" />
					<button
						type="button"
						class="mi"
						onClick={run(() =>
							setState({ dialog: { kind: "newWorkspace" } }),
						)}
					>
						<Icon name="plus" />
						New workspace
					</button>
					<button
						type="button"
						class="mi"
						onClick={run(() =>
							setState({ dialog: { kind: "renameWorkspace" } }),
						)}
					>
						<Icon name="pen" />
						Rename
					</button>
					<button
						type="button"
						class="mi"
						onClick={run(() => void duplicateCurrent())}
					>
						<Icon name="copy" />
						Duplicate
					</button>
					<button
						type="button"
						class="mi"
						onClick={run(() => void openSample())}
					>
						<Icon name="ws" />
						Open sample workspace
					</button>
					<div class="menu-sep" />
					<button
						type="button"
						class="mi"
						onClick={run(exportCurrent)}
					>
						<Icon name="download" />
						Export as JSON
					</button>
					<button
						type="button"
						class="mi"
						onClick={run(pickImportFile)}
					>
						<Icon name="upload" />
						Import JSON as new workspace
					</button>
					<button
						type="button"
						class="mi"
						onClick={run(() =>
							setState({ dialog: { kind: "openapi" } }),
						)}
					>
						<Icon name="api" />
						Import OpenAPI spec…
					</button>
					<button
						type="button"
						class="mi"
						onClick={run(() => void copyAgentGuide())}
					>
						<Icon name="copy" />
						Copy instructions for AI
					</button>
					{hasOld && (
						<>
							<div class="menu-sep" />
							<div class="menu-label">
								Copy from before levels
							</div>
							<button
								type="button"
								class="mi"
								onClick={run(() => void exportOld())}
							>
								<Icon name="download" />
								Export old copy
							</button>
							<button
								type="button"
								class="mi dng"
								onClick={run(() =>
									setState({ dialog: { kind: "deleteOld" } }),
								)}
							>
								<Icon name="trash" />
								Delete old copy…
							</button>
						</>
					)}
					<div class="menu-sep" />
					<button
						type="button"
						class="mi dng"
						onClick={run(() =>
							setState({ dialog: { kind: "deleteWorkspace" } }),
						)}
					>
						<Icon name="trash" />
						Delete workspace…
					</button>
				</div>
			)}
		</div>
	);
}

const SHORTCUTS: [string[], string][] = [
	[["/"], "Search nodes and commands"],
	[[MOD, "K"], "The same, also while typing"],
	[[MOD, "Shift", "P"], "Commands only; also >"],
	[["N"], "New node"],
	[["L"], "Link mode: click one node, then the other"],
	[["L", "1–9"], "Link mode with a relationship, by its number"],
	[["Tab"], "Move between nodes, links and controls"],
	[["←", "→"], "Move to the next node in the row"],
	[["↑", "↓"], "Move to what it is part of, or to what is in it"],
	[["Enter"], "Select a node; again to open or close it"],
	[["O"], "Show only the selected node and what it is linked to"],
	[["Delete"], "Delete the selection"],
	[["Esc"], "Close, cancel, clear the selection, or leave “Show only”"],
	[["\\"], "Show or hide the side panel"],
	[["F"], "Show or hide the toolbar and controls"],
	[["C"], "Back to the top level"],
	[["T"], "Edit levels, types and relationships"],
	[[MOD, "Z"], "Undo"],
	[[MOD, "Shift", "Z"], "Redo"],
	[["?"], "This list"],
];

export function TopBar() {
	const selected = useStore(hasSelection);
	const panelOpen = useStore((s) => s.panelOpen) && selected;
	const canUndo = useStore((s) => s.past.length > 0);
	const canRedo = useStore((s) => s.future.length > 0);
	const linking = useStore((s) => s.linking !== null);
	return (
		<header class="top">
			<WorkspaceMenu />
			<span class="sp" />
			<button
				type="button"
				class="btn o search-btn"
				title="Search, or run a command (/ or Ctrl+K)"
				onClick={() => openSearch()}
			>
				<Icon name="search" />
				<span class="lbl">Search</span>
				<kbd class="lbl">/</kbd>
			</button>
			<button
				type="button"
				class="btn o"
				title="New node (N)"
				onClick={() => createNode()}
			>
				<Icon name="plus" />
				<span class="lbl">Node</span>
			</button>
			<button
				type="button"
				class={`btn o${linking ? " on" : ""}`}
				title="Link two nodes (L)"
				aria-pressed={linking}
				onClick={() => (linking ? cancelLinking() : startLinking())}
			>
				<Icon name="link" />
				<span class="lbl">Link</span>
			</button>
			<button
				type="button"
				class="btn o"
				title="Model: levels, types and relationships (T)"
				onClick={() => openModel()}
			>
				<Icon name="types" />
				<span class="lbl">Model</span>
			</button>
			<span class="vr" />
			<button
				type="button"
				class="btn ic"
				aria-label="Undo"
				title="Undo (Ctrl+Z)"
				disabled={!canUndo}
				onClick={undo}
			>
				<Icon name="undo" />
			</button>
			<button
				type="button"
				class="btn ic"
				aria-label="Redo"
				title="Redo (Ctrl+Shift+Z)"
				disabled={!canRedo}
				onClick={redo}
			>
				<Icon name="redo" />
			</button>
			<button
				type="button"
				class="btn ic"
				aria-label="Keyboard shortcuts"
				title="Keyboard shortcuts (?)"
				onClick={() => setState({ dialog: { kind: "shortcuts" } })}
			>
				<Icon name="keyboard" />
			</button>
			<button
				type="button"
				class="btn ic"
				aria-label="Hide toolbar and controls"
				title="Hide toolbar and controls (F)"
				onClick={toggleChrome}
			>
				<Icon name="expand" />
			</button>
			<button
				type="button"
				class={`btn ic${panelOpen ? " on" : ""}`}
				aria-label={panelOpen ? "Hide side panel" : "Show side panel"}
				aria-pressed={panelOpen}
				title={
					selected
						? "Toggle side panel (\\)"
						: "Select a node or link to see its details"
				}
				disabled={!selected}
				onClick={togglePanel}
			>
				<Icon name="panel" />
			</button>
		</header>
	);
}

function Modal({
	title,
	children,
	actions,
	onSubmit,
}: {
	title: string;
	children: ComponentChildren;
	actions: ComponentChildren;
	onSubmit?: () => void;
}) {
	const mine = useRef(getState().dialog);
	const ref = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const close = () => setState({ dialog: null });
	return (
		<dialog
			ref={ref}
			class="modal"
			aria-labelledby="modal-title"
			onClose={() => {
				// By now, another dialog may be open.
				if (getState().dialog === mine.current) close();
			}}
		>
			<form
				method="dialog"
				onSubmit={(e) => {
					e.preventDefault();
					if (onSubmit) onSubmit();
					close();
				}}
			>
				<h2 id="modal-title">{title}</h2>
				<div class="modal-body">{children}</div>
				<div class="modal-actions">{actions}</div>
			</form>
		</dialog>
	);
}

function NameDialog({
	title,
	initial,
	submit,
	label,
	onSubmit,
}: {
	title: string;
	initial: string;
	submit: string;
	label: string;
	onSubmit: (name: string) => void;
}) {
	const [value, setValue] = useState(initial);
	return (
		<Modal
			title={title}
			onSubmit={() => onSubmit(value)}
			actions={
				<>
					<button
						type="button"
						class="btn o"
						onClick={() => setState({ dialog: null })}
					>
						Cancel
					</button>
					<button type="submit" class="btn p">
						{submit}
					</button>
				</>
			}
		>
			<label class="field" for="dialog-name">
				<span>{label}</span>
				<input
					id="dialog-name"
					class="input"
					value={value}
					autoFocus
					onInput={(e) => setValue(e.currentTarget.value)}
				/>
			</label>
		</Modal>
	);
}

export function Dialogs() {
	const dialog = useStore((s) => s.dialog);
	const ws = useStore((s) => s.ws);
	if (!dialog) return null;
	const cancel = (
		<button
			type="button"
			class="btn o"
			onClick={() => setState({ dialog: null })}
		>
			Cancel
		</button>
	);
	switch (dialog.kind) {
		case "deleteNode": {
			const node = ws.nodes[dialog.id];
			if (!node) return null;
			const { idx } = derive(ws);
			const { gone, kept } = goesWith(idx, dialog.id);
			const links = Object.values(ws.links).filter(
				(l) => gone.has(l.from) || gone.has(l.to),
			).length;
			const nameOf = (id: string) => ws.nodes[id]?.name || "Untitled";
			const inside = [...gone].filter((id) => id !== dialog.id);
			return (
				<Modal
					title={`Delete “${nameOf(dialog.id)}” and ${plural(inside.length, "node")} inside it?`}
					onSubmit={() => removeNode(dialog.id, true)}
					actions={
						<>
							{cancel}
							<button type="submit" class="btn dng-fill">
								Delete
							</button>
						</>
					}
				>
					<p>
						<b>Goes too:</b> {names(inside.map(nameOf))}
						{links > 0 && `, and ${plural(links, "link")}`}.
					</p>
					{kept.size > 0 && (
						<p>
							<b>Stays:</b> {names([...kept].map(nameOf))}, also
							part of something else.
						</p>
					)}
					<p>You can undo this.</p>
				</Modal>
			);
		}
		case "deleteOld":
			return (
				<Modal
					title="Delete the old copy?"
					onSubmit={() => void deleteOldCopy()}
					actions={
						<>
							{cancel}
							<button type="submit" class="btn dng-fill">
								Delete old copy
							</button>
						</>
					}
				>
					<p>
						“{ws.name}” itself stays as it is. Only the copy from
						before it got levels is deleted. It can’t be undone.
					</p>
				</Modal>
			);
		case "view": {
			const view = ws.views.find((v) => v.id === dialog.id);
			return (
				<NameDialog
					title={view ? "Rename view" : "Save this view"}
					initial={view?.name ?? ""}
					label="Name"
					submit={view ? "Rename" : "Save"}
					onSubmit={(text) => {
						const name = text.trim() || "Untitled view";
						const { choice } = mapOf(ws, getState().choice);
						commit(
							view
								? updateView(ws, view.id, { name })
								: addView(ws, name, choice),
						);
					}}
				/>
			);
		}
		case "deleteWorkspace":
			return (
				<Modal
					title={`Delete “${ws.name}”?`}
					onSubmit={() => void deleteCurrent()}
					actions={
						<>
							<button
								type="button"
								class="btn o"
								onClick={exportCurrent}
							>
								<Icon name="download" />
								Export JSON first
							</button>
							{cancel}
							<button type="submit" class="btn dng-fill">
								Delete workspace
							</button>
						</>
					}
				>
					<p>
						This removes its {Object.keys(ws.nodes).length} nodes,
						links and types from this browser. It can’t be undone.
					</p>
				</Modal>
			);
		case "renameWorkspace":
			return (
				<NameDialog
					title="Rename workspace"
					initial={ws.name}
					label="Name"
					submit="Rename"
					onSubmit={renameWorkspace}
				/>
			);
		case "newWorkspace":
			return (
				<NameDialog
					title="New workspace"
					initial=""
					label="Name"
					submit="Create"
					onSubmit={(name) => void newWorkspace(name)}
				/>
			);
		case "model":
			return (
				<ModelDialog
					tab={dialog.tab}
					id={dialog.id}
					upgraded={dialog.upgraded}
				/>
			);
		case "search":
			return <Palette key={dialog.seq} initial={dialog.query} />;
		case "importReport":
			return (
				<ImportReport fileName={dialog.fileName} check={dialog.check} />
			);
		case "openapi":
			return <OpenApiDialog targetId={dialog.targetId} />;
		case "endpoint":
			return <SpecDialog id={dialog.id} />;
		case "shortcuts":
			return (
				<Modal
					title="Keyboard shortcuts"
					actions={
						<button type="submit" class="btn p">
							Close
						</button>
					}
				>
					<dl class="keys-list">
						{SHORTCUTS.map(([keys, what]) => (
							<Fragment key={what}>
								<dt>
									{keys.map((k, i) => (
										<Fragment key={k}>
											{i > 0 && " "}
											<kbd>{k}</kbd>
										</Fragment>
									))}
								</dt>
								<dd>{what}</dd>
							</Fragment>
						))}
					</dl>
				</Modal>
			);
		case "message":
			return (
				<Modal
					title={dialog.title}
					actions={
						<button type="submit" class="btn p">
							OK
						</button>
					}
				>
					<p>{dialog.text}</p>
				</Modal>
			);
	}
}

/** The only control left when the toolbar is hidden. */
export function ShowChrome() {
	return (
		<button
			type="button"
			class="btn o show-chrome"
			title="Show toolbar and controls (F)"
			onClick={toggleChrome}
		>
			<Icon name="expand" />
			<span>Show toolbar</span>
		</button>
	);
}

export function ToastBar() {
	const toast = useStore((s) => s.toast);
	if (!toast) return null;
	return (
		<div class="toast" role="status">
			<span>{toast.message}</span>
			{toast.action && (
				<button
					type="button"
					class="btn o sm"
					onClick={toast.action.run}
				>
					{toast.action.label}
				</button>
			)}
			<button
				type="button"
				class="btn ic sm"
				aria-label="Dismiss"
				onClick={() => setState({ toast: null })}
			>
				<Icon name="x" />
			</button>
		</div>
	);
}

export function StorageBanner() {
	const ok = useStore((s) => s.storageOk);
	if (ok) return null;
	return (
		<div class="banner" role="alert">
			<Icon name="warn" />
			<span>
				<b>Changes aren’t being saved.</b> This browser blocked storage.
				Export the workspace to keep your work.
			</span>
			<button type="button" class="btn o sm" onClick={exportCurrent}>
				<Icon name="download" />
				Export JSON
			</button>
		</div>
	);
}

export function EmptyState() {
	const name = useStore((s) => s.ws.name);
	return (
		<div class="empty">
			<div class="empty-card">
				<div class="kicker">
					<Logo /> {name}
				</div>
				<h2>Start your graph</h2>
				<p class="muted">
					Add a node, then link it to others: one <b>contains</b>{" "}
					another, or <b>depends on</b> it, or whatever you call it.
				</p>
				<div class="acts">
					<button
						type="button"
						class="act pri"
						onClick={() => createNode()}
					>
						<b>
							<Icon name="plus" />
							Add a node
						</b>
						or press N
					</button>
					<button type="button" class="act" onClick={pickImportFile}>
						<b>
							<Icon name="upload" />
							Import JSON
						</b>
						a workspace export
					</button>
					<button
						type="button"
						class="act"
						onClick={() => void openSample()}
					>
						<b>
							<Icon name="ws" />
							Open sample
						</b>
						a small web shop
					</button>
				</div>
				<div class="keys">
					<span>
						<kbd>N</kbd> node
					</span>
					<span>
						<kbd>L</kbd> link
					</span>
					<span>
						<kbd>T</kbd> levels and types
					</span>
					<span>
						<kbd>\</kbd> panel
					</span>
					<span>
						<kbd>Ctrl</kbd>+<kbd>Z</kbd> undo
					</span>
				</div>
			</div>
		</div>
	);
}

export function LinkHint() {
	const linking = useStore((s) => s.linking);
	const ws = useStore((s) => s.ws);
	if (!linking) return null;
	const from = linking.from ? ws.nodes[linking.from] : undefined;
	const rels = relationshipList(ws);
	return (
		<div class="hint" role="group" aria-label="Link mode">
			<Icon name="link" />
			{from && <b class="hint-name">{from.name || "Untitled"}</b>}
			<select
				class="input sm"
				aria-label="Relationship of the new link"
				title={`Press 1–${Math.min(9, rels.length)} to choose`}
				value={linking.relationshipId ?? usualRelationship(ws)}
				onChange={(e) => {
					linkAs(e.currentTarget.value);
					// So that the next key is a shortcut again.
					e.currentTarget.blur();
				}}
			>
				{rels.map((r, i) => (
					<option key={r.id} value={r.id}>
						{i < 9 ? `${i + 1}  ` : ""}
						{wording(r)}
					</option>
				))}
			</select>
			<span role="status">
				{from ? "…click the second node" : "Click the first node"}
			</span>
			<button type="button" class="btn o sm" onClick={cancelLinking}>
				Cancel <kbd>Esc</kbd>
			</button>
		</div>
	);
}
