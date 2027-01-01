import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { useDerived } from "../state/store";
import { wayTo } from "../model/graph";
import { Icon } from "./icons";
import { name } from "./panelParts";
import { searchNodes } from "./search";

const LIMIT = 20;

/** A button that turns into a search field for choosing a node. */
export function NodePicker({
	label,
	leaveOut,
	why,
	onPick,
}: {
	label: string;
	/** Nodes that are not offered. */
	leaveOut: Set<string>;
	/** Why a node can't be chosen; undefined when it can. */
	why: (id: string) => string | undefined;
	onPick: (id: string) => void;
}) {
	const { ws, idx, ev } = useDerived();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLUListElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (open) input.current?.focus();
	}, [open]);
	const hits = useMemo(() => {
		if (!open) return [];
		const ids = query.trim()
			? searchNodes(ev.seen, query).map((h) => h.id)
			: Object.values(ws.nodes)
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((n) => n.id);
		return ids
			.filter((id) => !leaveOut.has(id))
			.slice(0, LIMIT)
			.map((id) => ({ id, why: why(id) }));
		// The two below follow from the workspace.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ws, open, query]);
	useEffect(() => {
		list.current
			?.querySelector('[aria-selected="true"]')
			?.scrollIntoView({ block: "nearest" });
	}, [active, hits]);
	const close = () => {
		setOpen(false);
		setQuery("");
		setActive(0);
		requestAnimationFrame(() => button.current?.focus());
	};
	const pick = (at: number) => {
		const hit = hits[at];
		if (!hit || hit.why) return;
		close();
		onPick(hit.id);
	};
	if (!open)
		return (
			<button
				type="button"
				class="btn o sm"
				ref={button}
				onClick={() => setOpen(true)}
			>
				<Icon name="plus" />
				{label}
			</button>
		);
	return (
		<div class="picker">
			<div class="filter-find">
				<Icon name="search" />
				<input
					ref={input}
					role="combobox"
					aria-label={label}
					aria-expanded="true"
					aria-controls="picker-list"
					aria-activedescendant={
						hits.length ? `pick-${active}` : undefined
					}
					placeholder="Find a node"
					value={query}
					onInput={(e) => {
						setQuery(e.currentTarget.value);
						setActive(0);
					}}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown")
							setActive(Math.min(active + 1, hits.length - 1));
						else if (e.key === "ArrowUp")
							setActive(Math.max(active - 1, 0));
						else if (e.key === "Enter") pick(active);
						else if (e.key === "Escape") close();
						else return;
						e.preventDefault();
						e.stopPropagation();
					}}
				/>
				<button
					type="button"
					class="btn ic sm"
					aria-label="Cancel"
					onClick={close}
				>
					<Icon name="x" />
				</button>
			</div>
			<ul id="picker-list" role="listbox" aria-label={label} ref={list}>
				{hits.map((h, i) => (
					<li
						key={h.id}
						id={`pick-${i}`}
						role="option"
						aria-selected={i === active}
						aria-disabled={h.why ? true : undefined}
						onMouseMove={() => setActive(i)}
						onClick={() => pick(i)}
					>
						<span>{name(ws, h.id)}</span>
						<small>
							{h.why ??
								(wayTo(idx, h.id)
									.map((a) => name(ws, a))
									.join(" › ") ||
									"top level")}
						</small>
					</li>
				))}
			</ul>
			{!hits.length && <p class="filter-none">Nothing found.</p>}
		</div>
	);
}
