import { useReactFlow } from "@xyflow/react";
import { Fragment } from "preact";
import {
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import { wayTo } from "../model/graph";
import {
	derive,
	getState,
	goTo,
	setState,
	showOnly,
	useMap,
} from "../state/store";
import { commands, type Item, LIMIT, match, type Step } from "./commands";
import { plural } from "./format";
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

/** Finds nodes, and runs everything else that the app can do. */
export function Palette({ initial = "" }: { initial?: string }) {
	const { ws, idx, shown } = useMap();
	const flow = useReactFlow();
	const [query, setQuery] = useState(initial);
	const [active, setActive] = useState(0);
	/** The questions of a command so far, each with what was typed before it. */
	const [steps, setSteps] = useState<{ step: Step; before: string }[]>([]);
	const ref = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const mine = useRef(getState().dialog);
	const listRef = useRef<HTMLUListElement>(null);
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const step = steps.at(-1)?.step;
	const only = !step && query.startsWith(">");
	const q = (only ? query.slice(1) : query).trim();
	const hits = useMemo(
		() => (step || only ? [] : searchNodes(derive(ws).ev.seen, q)),
		[ws, q, step, only],
	);
	useLayoutEffect(() => {
		input.current?.focus();
		if (step?.kind === "text") input.current?.select();
	}, [step]);

	const nameHits = hits.filter((h) => h.field === "name");
	const otherHits = hits.filter((h) => h.field !== "name");
	const sections: { title?: string; rows: (SearchHit | Item)[] }[] = [];
	let more = false;
	if (!step) {
		const groups = commands({
			zoomIn: () => void flow.zoomIn(),
			zoomOut: () => void flow.zoomOut(),
		});
		sections.push({ title: "Nodes", rows: nameHits });
		if (q)
			sections.push({
				title: "Commands",
				rows: match(
					groups.flatMap((g) => g.items),
					q,
				),
			});
		else for (const g of groups) sections.push({ ...g, rows: g.items });
		sections.push({ title: "Other matches", rows: otherHits });
	} else if (step.kind === "list") {
		const found = step.items(query);
		more = found.length > LIMIT;
		sections.push({ rows: found.slice(0, LIMIT) });
	} else {
		const why = step.problem?.(query);
		sections.push({
			rows: [
				{
					id: "ok",
					title: why ?? step.says(query.trim()),
					icon: why ? "warn" : "ok",
					why: why && "Can’t be used",
					...step.act(query),
				},
			],
		});
	}
	const rows = sections.flatMap((s) => s.rows);
	const at = Math.min(active, rows.length - 1);
	useEffect(() => {
		listRef.current
			?.querySelector(`[data-i="${at}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [at, step]);

	const type = (text: string) => {
		setQuery(text);
		setActive(0);
	};
	const back = () => {
		const last = steps.at(-1);
		if (!last) return;
		setSteps(steps.slice(0, -1));
		type(last.before);
	};
	/** Closes first: what runs next may open a dialog or move the focus. */
	const leave = (run: () => void) => {
		setState({ dialog: null });
		ref.current?.close();
		run();
	};
	const goToNode = (id: string, onlyIt = false) =>
		leave(() => {
			if (onlyIt) {
				showOnly([id]);
				setState({ panelOpen: true });
			} else goTo(id);
			focusNode(id);
		});
	const choose = (row: SearchHit | Item | undefined, shift = false) => {
		if (!row) return;
		if ("field" in row) goToNode(row.id, shift);
		else if (row.why) return;
		else if (row.step) {
			const next = row.step();
			setSteps([...steps, { step: next, before: query }]);
			type(next.kind === "text" ? next.value : "");
		} else if (row.stay) row.run();
		else leave(row.run);
	};

	const option = (i: number, disabled = false) => ({
		id: `hit-${i}`,
		"data-i": i,
		role: "option" as const,
		"aria-selected": i === at,
		"aria-disabled": disabled || undefined,
		class: `res${i === at ? " on" : ""}`,
		onMouseMove: () => setActive(i),
		onClick: (e: MouseEvent) => {
			choose(rows[i], e.shiftKey);
			// Typing goes on after a click.
			input.current?.focus();
		},
	});
	const nodeRow = (hit: SearchHit, i: number) => {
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
		const marked = (
			<Marked text={hit.text} start={hit.start} length={q.length} />
		);
		return (
			<li key={hit.id} {...option(i)}>
				<TypeChip ws={ws} node={node} />
				<span class="res-main">
					<span class="res-name">
						{fieldLabel ? node.name || "Untitled" : marked}
					</span>
					{fieldLabel && (
						<span class="res-field">
							{fieldLabel}: {marked}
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
						goToNode(hit.id, true);
					}}
				>
					Show only
				</button>
			</li>
		);
	};
	const itemRow = (item: Item, i: number) => {
		const icon = item.icon ?? (item.on ? "ok" : undefined);
		const shownQuery = step?.kind === "text" ? "" : q;
		return (
			<li key={`c-${item.id}`} {...option(i, !!item.why)}>
				<span class="res-icon">{icon && <Icon name={icon} />}</span>
				<span class="res-main">
					<span class="res-name" title={item.title}>
						<Marked
							text={item.title}
							start={item.title
								.toLowerCase()
								.indexOf(shownQuery.toLowerCase())}
							length={shownQuery.length}
						/>
						{item.on && (
							<em class="tag">{item.stay ? "on" : "now"}</em>
						)}
					</span>
					{item.why && step?.kind !== "text" && (
						<span class="res-field res-why">{item.why}</span>
					)}
				</span>
				{item.detail && !item.why && (
					<span class="meta">{item.detail}</span>
				)}
				{item.keys && (
					<span class="res-keys" aria-hidden="true">
						{item.keys.map((k) => (
							<kbd key={k}>{k}</kbd>
						))}
					</span>
				)}
			</li>
		);
	};
	const row = rows[at];
	const enter =
		!row || ("why" in row && row.why)
			? undefined
			: "field" in row
				? "go to it"
				: row.stay
					? "switch it on or off"
					: row.step
						? "go on"
						: "do it";
	const nodeCount = Object.keys(ws.nodes).length;
	let i = 0;
	return (
		<dialog
			ref={ref}
			class="modal pal"
			aria-label="Search nodes and commands"
			onClose={() => {
				// By now, another dialog may be open.
				if (getState().dialog === mine.current)
					setState({ dialog: null });
			}}
		>
			<div class="q">
				{step ? (
					<button
						type="button"
						class="btn ic sm"
						aria-label="Back"
						title="Back (Backspace)"
						onClick={back}
					>
						<Icon name="left" />
					</button>
				) : (
					<Icon name="search" />
				)}
				<input
					ref={input}
					autoFocus
					role="combobox"
					aria-expanded={rows.length > 0}
					aria-controls="search-results"
					aria-autocomplete="list"
					aria-activedescendant={
						rows.length ? `hit-${at}` : undefined
					}
					aria-label={step?.title ?? "Search nodes and commands"}
					placeholder={
						step
							? step.kind === "list"
								? step.find
								: step.hint
							: nodeCount
								? `Search ${plural(nodeCount, "node")}, or run a command`
								: "Run a command"
					}
					value={query}
					onInput={(e) => type(e.currentTarget.value)}
					onKeyDown={(e) => {
						if (e.key === "ArrowDown")
							setActive(Math.min(at + 1, rows.length - 1));
						else if (e.key === "ArrowUp")
							setActive(Math.max(at - 1, 0));
						else if (e.key === "Enter" && !e.isComposing)
							choose(row, e.shiftKey);
						else if (e.key === "Backspace" && !query && step)
							back();
						else if (
							(e.ctrlKey || e.metaKey) &&
							e.shiftKey &&
							e.key.toLowerCase() === "p"
						) {
							setSteps([]);
							type(">");
						} else return;
						e.preventDefault();
					}}
				/>
				<kbd>Esc</kbd>
			</div>
			{step && <h2 class="pal-step">{step.title}</h2>}
			<ul
				id="search-results"
				ref={listRef}
				role="listbox"
				aria-label="Results"
				class="res-list"
			>
				{sections.map(
					(s) =>
						s.rows.length > 0 && (
							<Fragment key={s.title}>
								{s.title && (
									<li role="presentation" class="grpT">
										{s.title}
									</li>
								)}
								{s.rows.map((r) =>
									"field" in r
										? nodeRow(r, i++)
										: itemRow(r, i++),
								)}
							</Fragment>
						),
				)}
				{more && (
					<li role="presentation" class="grpT">
						There are more. Type to narrow them down.
					</li>
				)}
			</ul>
			{!rows.length && (
				<p class="pal-empty">
					{q
						? `No ${step ? "match for" : only ? "command matches" : "node or command matches"} “${q}”.`
						: "Nothing to choose from."}
				</p>
			)}
			<div class="ft" aria-hidden="true">
				<span>
					<kbd>↑</kbd> <kbd>↓</kbd> move
				</span>
				{enter && (
					<span>
						<kbd>Enter</kbd> {enter}
					</span>
				)}
				{row && "field" in row && (
					<span>
						<kbd>Shift</kbd> <kbd>Enter</kbd> show only it
					</span>
				)}
				{step ? (
					<span>
						<kbd>Backspace</kbd> back
					</span>
				) : (
					!only && (
						<span>
							<kbd>&gt;</kbd> only commands
						</span>
					)
				)}
				<span>
					<kbd>Esc</kbd> close
				</span>
			</div>
			<span class="sr" aria-live="polite">
				{q && step?.kind !== "text"
					? plural(rows.length, "result")
					: ""}
			</span>
		</dialog>
	);
}
