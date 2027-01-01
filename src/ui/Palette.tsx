import {
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import { wayTo } from "../model/graph";
import { goTo, setState, showOnly, useMap } from "../state/store";
import { Icon } from "./icons";
import { searchNodes, type SearchHit } from "./search";
import { TypeChip } from "./TypeChip";

/** Moves keyboard focus to a node's card once the canvas has drawn it. */
export function focusNode(id: string): void {
	let tries = 0;
	const attempt = () => {
		const el = document.querySelector<HTMLElement>(
			`.react-flow__node[data-id="${CSS.escape(id)}"]`,
		);
		if (el) el.focus({ preventScroll: true });
		else if (tries++ < 40) setTimeout(attempt, 50);
	};
	attempt();
}

function Marked({
	text,
	start,
	length,
}: {
	text: string;
	start: number;
	length: number;
}) {
	if (start < 0 || length === 0) return <>{text}</>;
	return (
		<>
			{text.slice(0, start)}
			<mark>{text.slice(start, start + length)}</mark>
			{text.slice(start + length)}
		</>
	);
}

/** Search every node by name, description, type and property values. */
export function Palette() {
	const { ws, idx, shown } = useMap();
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const ref = useRef<HTMLDialogElement>(null);
	const listRef = useRef<HTMLUListElement>(null);
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const hits = useMemo(() => searchNodes(ws, query), [ws, query]);
	const q = query.trim();
	useEffect(() => setActive(0), [query]);
	useEffect(() => {
		listRef.current
			?.querySelector(`[data-i="${active}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [active]);
	const close = () => setState({ dialog: null });
	const choose = (id: string, only = false) => {
		if (only) {
			showOnly([id]);
			setState({ panelOpen: true });
		} else goTo(id);
		focusNode(id);
	};
	const nameHits = hits.filter((h) => h.field === "name");
	const otherHits = hits.filter((h) => h.field !== "name");
	const ordered = [...nameHits, ...otherHits];
	const row = (hit: SearchHit, i: number) => {
		const node = ws.nodes[hit.id];
		if (!node) return null;
		const path = wayTo(idx, hit.id);
		const hidden = !shown.ids.has(hit.id);
		const where = path.length
			? path.map((a) => ws.nodes[a]?.name || "Untitled").join(" › ")
			: "top level";
		const fieldLabel =
			hit.field === "name"
				? undefined
				: hit.field === "description"
					? "Description"
					: hit.field === "type"
						? "Type"
						: hit.field.property;
		return (
			<li
				key={hit.id}
				id={`hit-${i}`}
				data-i={i}
				role="option"
				aria-selected={i === active}
				class={`res${i === active ? " on" : ""}`}
				onMouseMove={() => setActive(i)}
				onClick={(e) => choose(hit.id, e.shiftKey)}
			>
				<TypeChip ws={ws} node={node} />
				<span class="res-main">
					<span class="res-name">
						{hit.field === "name" ? (
							<Marked
								text={hit.text}
								start={hit.start}
								length={q.length}
							/>
						) : (
							node.name || "Untitled"
						)}
					</span>
					{fieldLabel && (
						<span class="res-field">
							{fieldLabel}:{" "}
							<Marked
								text={hit.text}
								start={hit.start}
								length={q.length}
							/>
						</span>
					)}
				</span>
				<span class="meta">
					{where}
					{hidden ? " · hidden" : ""}
				</span>
				<button
					type="button"
					class="btn o sm res-only"
					tabIndex={-1}
					onClick={(e) => {
						e.stopPropagation();
						choose(hit.id, true);
					}}
				>
					Show only
				</button>
			</li>
		);
	};
	return (
		<dialog
			ref={ref}
			class="modal pal"
			aria-label="Search nodes"
			onClose={close}
		>
			<div class="q">
				<Icon name="search" />
				<input
					autoFocus
					role="combobox"
					aria-expanded={hits.length > 0}
					aria-controls="search-results"
					aria-autocomplete="list"
					aria-activedescendant={
						hits.length ? `hit-${active}` : undefined
					}
					aria-label="Search nodes"
					placeholder="Search names, descriptions and properties"
					value={query}
					onInput={(e) => setQuery(e.currentTarget.value)}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown") {
							e.preventDefault();
							setActive((a) =>
								Math.min(a + 1, ordered.length - 1),
							);
						} else if (e.key === "ArrowUp") {
							e.preventDefault();
							setActive((a) => Math.max(a - 1, 0));
						} else if (e.key === "Enter") {
							e.preventDefault();
							const hit = ordered[active];
							if (hit) choose(hit.id, e.shiftKey);
						}
					}}
				/>
				<kbd>Esc</kbd>
			</div>
			<ul
				id="search-results"
				ref={listRef}
				role="listbox"
				aria-label="Results"
				class="res-list"
			>
				{nameHits.length > 0 && (
					<li role="presentation" class="grpT">
						Nodes
					</li>
				)}
				{nameHits.map((h, i) => row(h, i))}
				{otherHits.length > 0 && (
					<li role="presentation" class="grpT">
						Other matches
					</li>
				)}
				{otherHits.map((h, i) => row(h, nameHits.length + i))}
			</ul>
			{q && hits.length === 0 && (
				<p class="pal-empty">No node matches “{q}”.</p>
			)}
			{!q && (
				<p class="pal-empty">
					Type to search all {Object.keys(ws.nodes).length} nodes,
					including hidden ones.
				</p>
			)}
			<div class="ft" aria-hidden="true">
				<span>
					<kbd>↑</kbd> <kbd>↓</kbd> move
				</span>
				<span>
					<kbd>Enter</kbd> go to it
				</span>
				<span>
					<kbd>Shift</kbd> <kbd>Enter</kbd> show only it
				</span>
				<span>
					<kbd>Esc</kbd> close
				</span>
			</div>
			<span class="sr" aria-live="polite">
				{q
					? `${hits.length} ${hits.length === 1 ? "result" : "results"}`
					: ""}
			</span>
		</dialog>
	);
}
