import {
	BaseEdge,
	type Edge,
	EdgeLabelRenderer,
	type EdgeProps,
	Handle,
	type Node,
	type NodeProps,
	Position,
	ReactFlow,
	ReactFlowProvider,
	useReactFlow,
	useViewportStore,
} from "@xyflow/react";
import { type ComponentChildren, render } from "preact";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import { generate, LEVELS, RELATIONSHIPS } from "./data";
import {
	CARD,
	layout,
	type LayoutKind,
	type Placed,
	type Plan,
} from "./layout";
import { type Choice, type Line, Model, type Shown } from "./model";

const data = generate();
const model = new Model(data.nodes, data.links);
const TYPES = LEVELS.flatMap(([, , types]) => types);
const ASK_ABOVE = 300;
/** Above this many, Automatic draws dependency lines only for the selected node. */
const CROWDED = 30;

type LineMode = "auto" | "all" | "blocked" | "selected";
const LINE_MODES: [LineMode, string][] = [
	["auto", "Automatic"],
	["all", "All"],
	["blocked", "Blocked and contains"],
	["selected", "Of the selected node"],
];

const upTo = (level: number) =>
	new Set(Array.from({ length: level + 1 }, (_, i) => i));
const toggled = <T,>(set: ReadonlySet<T>, v: T): Set<T> => {
	const next = new Set(set);
	if (!next.delete(v)) next.add(v);
	return next;
};

/** The shape of the map's room, beside the level names. */
const aspectOf = (el: HTMLElement) =>
	Math.max(1, el.clientWidth - 148) / Math.max(1, el.clientHeight - 32);

/** The top level; when that is a single node, it is opened. */
const start = (): Choice => {
	const top = data.nodes.filter((n) => n.level === 0);
	return {
		levels: upTo(0),
		hiddenTypes: new Set(),
		hiddenRels: new Set(),
		opened: new Set(top.length === 1 ? [top[0]!.id] : []),
		closed: new Set(),
	};
};

// ---------- cards and lines ----------

interface CardData extends Record<string, unknown> {
	shown: Shown;
	toggle: (id: string) => void;
}

function Card({ id, data: d }: NodeProps) {
	const { shown, toggle } = d as CardData;
	const node = model.byId.get(id)!;
	const hidden = shown.hidden.get(id) ?? 0;
	const inside = shown.hiddenBlocked.get(id) ?? 0;
	const lost = shown.lost.get(id) ?? 0;
	const blocked = model.blocked.has(id);
	const homes = model.homes.get(id)?.length ?? 0;
	return (
		<div
			class={`card${blocked ? " blocked" : ""}${inside ? " inside" : ""}`}
		>
			<Handle type="target" position={Position.Top} />
			<span class={`type${model.kids.has(id) ? " short" : ""}`}>
				{node.type}
				{homes > 1 ? ` · ${homes} homes` : ""}
			</span>
			<b>{node.name}</b>
			<span
				class={`state ${blocked || inside ? "bad" : node.done ? "ok" : ""}`}
			>
				{blocked
					? "Blocked"
					: inside
						? `${inside} blocked inside`
						: lost
							? `${lost} links to hidden`
							: node.done
								? "Done"
								: "To do"}
			</span>
			{model.kids.has(id) &&
				(hidden > 0 || (shown.closable?.has(id) ?? true)) && (
					<button
						type="button"
						class="nodrag nopan"
						aria-label={
							hidden
								? `Open ${node.name}, ${hidden} hidden`
								: `Close ${node.name}`
						}
						onClick={(e) => {
							e.stopPropagation();
							toggle(id);
						}}
					>
						{hidden ? `+${hidden}` : "−"}
					</button>
				)}
			<Handle type="source" position={Position.Bottom} />
		</div>
	);
}

function BandView({ data: d }: NodeProps) {
	return <div class={`band${d.alt ? " alt" : ""}`} />;
}

const kindOf = (l: Line) =>
	l.contains
		? "con"
		: l.blocked
			? "blk"
			: l.links.some((x) => model.rels.get(x.rel)?.blocks)
				? "met"
				: "oth";

function LineView({ id, data: d }: EdgeProps) {
	const { line, path, hot, label } = d as {
		line: Line;
		path: string;
		hot: boolean;
		label?: Placed;
	};
	const kind = kindOf(line);
	const arrow = `url(#a-${kind})`;
	return (
		<>
			<BaseEdge
				id={id}
				path={path}
				className={`ln ${kind}${line.moved ? " moved" : ""}${hot ? " hot" : ""}`}
				markerEnd={line.there ? arrow : undefined}
				markerStart={line.back ? arrow : undefined}
				interactionWidth={0}
			/>
			{label && !line.contains && line.links.length > 1 && (
				<EdgeLabelRenderer>
					<span
						class={`count ${kind}${hot ? " hot" : ""}`}
						style={{
							transform: `translate(${label.x}px, ${label.y}px) translate(-50%, -50%)`,
						}}
					>
						×{line.links.length}
					</span>
				</EdgeLabelRenderer>
			)}
		</>
	);
}

const nodeTypes = { card: Card, band: BandView };
const edgeTypes = { line: LineView };

// ---------- menus ----------

function Menu(props: {
	id: string;
	label: string;
	value: string;
	open: string;
	setOpen: (id: string) => void;
	children: (hit: (...t: string[]) => boolean) => ComponentChildren;
	plain?: boolean;
	focus?: boolean;
}) {
	const [q, setQ] = useState("");
	const { setOpen } = props;
	const open = props.open === props.id;
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) {
			setQ("");
			return;
		}
		const close = (e: Event) => {
			if (!ref.current?.contains(e.target as HTMLElement)) setOpen("");
		};
		addEventListener("pointerdown", close, true);
		return () => removeEventListener("pointerdown", close, true);
	}, [open, setOpen]);
	const hit = (...t: string[]) =>
		t.join(" ").toLowerCase().includes(q.trim().toLowerCase());
	return (
		<div
			class="menu"
			ref={ref}
			onKeyDown={(e) => e.key === "Escape" && props.setOpen("")}
		>
			<button
				type="button"
				class={`btn${open ? " on" : ""}`}
				id={`menu-${props.id}`}
				aria-expanded={open}
				onClick={() => props.setOpen(open ? "" : props.id)}
			>
				{props.label && <span>{props.label}</span>}
				{props.value}
			</button>
			{open && (
				<div class="pop">
					{!props.plain && (
						<input
							ref={(el) => {
								if (props.focus && !q) el?.focus();
							}}
							id={`find-${props.id}`}
							placeholder="Find"
							aria-label={`Find in ${props.label}`}
							value={q}
							onInput={(e) => setQ(e.currentTarget.value)}
						/>
					)}
					<div class="list">{props.children(hit)}</div>
				</div>
			)}
		</div>
	);
}

function Row(props: {
	name: string;
	note?: string;
	on: boolean;
	radio?: boolean;
	toggle: () => void;
	action?: [string, () => void];
}) {
	return (
		<div class={`row${props.on && !props.action ? " in" : ""}`}>
			<label>
				<input
					type={props.radio ? "radio" : "checkbox"}
					checked={props.on}
					onChange={props.toggle}
				/>
				{props.name}
			</label>
			{props.note && <small>{props.note}</small>}
			{props.action && (
				<button
					type="button"
					class="link-btn"
					onClick={props.action[1]}
				>
					{props.action[0]}
				</button>
			)}
		</div>
	);
}

// ---------- side panel ----------

function Panel(props: {
	id: string;
	go: (id: string) => void;
	only?: ReadonlySet<string>;
	showOnly: (ids: string[]) => void;
}) {
	const { id, go, only, showOnly } = props;
	const node = model.byId.get(id)!;
	const inside = model.inside(id);
	const out = model.links.filter(
		(l) => l.rel !== "contains" && inside.has(l.from) && !inside.has(l.to),
	);
	const into = model.links.filter(
		(l) => l.rel !== "contains" && inside.has(l.to) && !inside.has(l.from),
	);
	const rel = (l: string) => RELATIONSHIPS.find((r) => r.id === l)!.name;
	const entry = (key: string, to: string, note: string, bad: boolean) => (
		<button type="button" class="entry" key={key} onClick={() => go(to)}>
			{model.byId.get(to)!.name}
			<br />
			<span class={`mut${bad ? " bad" : ""}`}>{note}</span>
		</button>
	);
	const group = (title: string, list: preact.JSX.Element[]) =>
		list.length > 0 && (
			<>
				<h3>
					{title} ({list.length})
				</h3>
				{list.slice(0, 40)}
				{list.length > 40 && (
					<p class="mut">And {list.length - 40} more</p>
				)}
			</>
		);
	const blockedFirst = (a: { id: string }, b: { id: string }) =>
		Number(model.blocks(b as never)) - Number(model.blocks(a as never));
	return (
		<aside>
			<span class="mut">
				{node.type}, level {LEVELS[node.level]![0]}
			</span>
			<h2>{node.name}</h2>
			<div class="acts">
				{!(only?.size === 1 && only.has(id)) && (
					<button
						type="button"
						class="btn"
						id="only"
						onClick={() => showOnly([id])}
					>
						Show only this
					</button>
				)}
				{only && !only.has(id) && (
					<button
						type="button"
						class="btn"
						id="also"
						onClick={() => showOnly([...only, id])}
					>
						Show this too
					</button>
				)}
			</div>
			{group(
				"Part of",
				(model.homes.get(id) ?? []).map((h) =>
					entry(h, h, model.byId.get(h)!.type, false),
				),
			)}
			{group(
				"Made of",
				(model.kids.get(id) ?? []).map((k) =>
					entry(
						k,
						k,
						model.blocked.has(k)
							? "Blocked"
							: model.byId.get(k)!.type,
						model.blocked.has(k),
					),
				),
			)}
			{group(
				"Relies on",
				out
					.sort(blockedFirst)
					.map((l) =>
						entry(
							l.id,
							l.to,
							`${model.byId.get(l.from)!.name} ${rel(l.rel)} it${model.blocks(l) ? ", blocked" : ""}`,
							model.blocks(l),
						),
					),
			)}
			{group(
				"Needed by",
				into
					.sort(blockedFirst)
					.map((l) =>
						entry(
							l.id,
							l.from,
							`${rel(l.rel)} ${model.byId.get(l.to)!.name}${model.blocks(l) ? ", blocked" : ""}`,
							model.blocks(l),
						),
					),
			)}
		</aside>
	);
}

// ---------- map ----------

interface Result {
	shown: Shown;
	plan: Plan;
	lines: Line[];
}

function BandNames({ plan }: { plan: Plan }) {
	const y = useViewportStore((s) => s.transform[1]);
	const zoom = useViewportStore((s) => s.transform[2]);
	const height = useViewportStore((s) => s.height);
	return (
		<>
			{plan.bands.map((b) => {
				const top = b.y * zoom + y;
				const bottom = top + b.height * zoom;
				if (bottom < 24 || top > height) return null;
				return (
					<div
						class="band-name"
						key={b.level}
						style={{ top: Math.min(Math.max(top, 2), bottom - 24) }}
					>
						<b>{LEVELS[b.level]![0]}</b> {b.count} of{" "}
						{LEVELS[b.level]![1]}
					</div>
				);
			})}
		</>
	);
}

function App() {
	const [choice, setChoice] = useState(start);
	/** What was shown before, for Back. */
	const [past, setPast] = useState<Choice[]>([]);
	const [kind, setKind] = useState<LayoutKind>("wrap");
	const [mode, setMode] = useState<LineMode>("auto");
	const [selected, setSelected] = useState<string>();
	const [menu, setMenu] = useState("");
	const [agreed, setAgreed] = useState(0);
	const [time, setTime] = useState({ total: 0, n: 0 });
	const canvas = useRef<HTMLDivElement>(null);
	const started = useRef(0);
	const flow = useReactFlow();
	const far = useViewportStore((s) => s.transform[2] < 0.5);

	const change = useCallback((fn: () => void) => {
		started.current = performance.now();
		fn();
	}, []);
	const patch = (p: Partial<Choice>) =>
		change(() => setChoice((c) => ({ ...c, ...p })));
	const setLevels = (levels: Set<number>) => {
		patch({
			levels,
			opened: new Set(),
			closed: new Set(),
			only: undefined,
		});
		setPast([]);
	};
	const showOnly = (ids: string[]) =>
		change(() => {
			setPast([...past, choice]);
			setChoice({
				...choice,
				opened: new Set(),
				closed: new Set(),
				only: new Set(ids),
			});
			setSelected(ids.at(-1));
		});
	/** One step back, or all the way to the map. */
	const back = (toMap = false) =>
		change(() => {
			const at = toMap
				? past.findLastIndex((c) => !c.only)
				: past.length - 1;
			const to = past[at] ?? start();
			setChoice(to);
			setPast(past.slice(0, Math.max(at, 0)));
			setSelected([...(to.only ?? [])].at(-1));
		});

	const result = useMemo((): Result => {
		const shown = model.show(choice);
		const others = shown.lines.filter((l) => !l.contains);
		const blocked = others.filter((l) => l.blocked);
		const lines = shown.lines.filter((l) => {
			if (mode === "all" || (choice.only && mode === "auto")) return true;
			if (mode === "selected") return false;
			if (mode === "auto" && others.length <= CROWDED) return true;
			if (mode === "auto" && blocked.length > CROWDED) return l.contains;
			return l.contains || l.blocked;
		});
		const box = canvas.current;
		const aspect = box ? aspectOf(box) : 1.3;
		const asking = shown.nodes.length > ASK_ABOVE;
		const plan = layout(
			asking && agreed !== shown.nodes.length
				? { ...shown, nodes: [] }
				: shown,
			kind,
			aspect,
			asking && agreed !== shown.nodes.length ? [] : lines,
		);
		return { shown, plan, lines };
	}, [choice, kind, mode, agreed]);
	const { shown, plan, lines } = result;
	const ask = shown.nodes.length > ASK_ABOVE && agreed !== shown.nodes.length;

	const toggle = useCallback(
		(id: string) =>
			change(() =>
				setChoice((c) => {
					const { hidden } = model.show(c);
					const opened = new Set(c.opened);
					const closed = new Set(c.closed);
					if (hidden.get(id)) {
						opened.add(id);
						closed.delete(id);
					} else {
						closed.add(id);
						opened.delete(id);
					}
					return { ...c, opened, closed };
				}),
			),
		[change],
	);

	/** Shows a node by opening one way down to it, and selects it. */
	const reveal = useCallback(
		(id: string) =>
			change(() => {
				setChoice((c) => {
					const seen = new Set(model.show(c).nodes.map((n) => n.id));
					if (seen.has(id)) return c;
					const opened = new Set(c.opened);
					const closed = new Set(c.closed);
					let at: string | undefined = id;
					while (at && !seen.has(at)) {
						const homes: string[] = model.homes.get(at) ?? [];
						at = homes.find((h) => seen.has(h)) ?? homes[0];
						if (at) {
							opened.add(at);
							closed.delete(at);
						}
					}
					const hiddenTypes = new Set(c.hiddenTypes);
					hiddenTypes.delete(model.byId.get(id)!.type);
					return { ...c, opened, closed, hiddenTypes };
				});
				setSelected(id);
			}),
		[change],
	);

	const go = (id: string) => {
		if (!choice.only) reveal(id);
		else if (plan.boxes.has(id)) setSelected(id);
		else showOnly([id]);
	};

	// Lines of the selected node, or of what is hidden inside it, drawn on top.
	const hot = useMemo(() => {
		if (!selected || !plan.boxes.has(selected)) return undefined;
		// Everything shown is about the only chosen node: nothing to fade.
		if (choice.only?.size === 1 && choice.only.has(selected))
			return undefined;
		const mine = shown.lines.filter(
			(l) => l.from === selected || l.to === selected,
		);
		const near = new Set([selected]);
		for (const l of mine) near.add(l.from).add(l.to);
		const all = new Set(mine.map((l) => l.id));
		const routed = layout(
			shown,
			kind,
			canvas.current ? aspectOf(canvas.current) : 1.3,
			[...lines.filter((l) => !all.has(l.id)), ...mine],
			plan.channels,
		);
		return { mine, near, routed };
	}, [selected, shown, plan, kind, lines, choice.only]);
	const drawn = hot?.routed ?? plan;

	const nodes = useMemo((): Node[] => {
		const out: Node[] = drawn.bands.map((b, i) => ({
			id: `band-${b.level}`,
			type: "band",
			position: { x: -4000, y: b.y },
			width: drawn.width + 8000,
			height: b.height,
			measured: { width: drawn.width + 8000, height: b.height },
			data: { alt: i % 2 === 1 },
			selectable: false,
			focusable: false,
			zIndex: -1,
		}));
		for (const [id, { x, y }] of drawn.boxes)
			out.push({
				id,
				type: "card",
				position: { x, y },
				...CARD,
				measured: CARD,
				data: { shown, toggle } satisfies CardData,
				ariaLabel: model.byId.get(id)!.name,
				className: `${hot?.near.has(id) ? "near" : ""}${id === selected ? " selected" : ""}`,
				zIndex: 2,
			});
		return out;
	}, [drawn, shown, hot, selected, toggle]);
	const edges = useMemo((): Edge[] => {
		const own = new Set(hot?.mine.map((l) => l.id));
		return [...lines.filter((l) => !own.has(l.id)), ...(hot?.mine ?? [])]
			.filter((l) => drawn.paths.has(l.id))
			.map((line) => ({
				id: line.id,
				source: line.from,
				target: line.to,
				type: "line",
				data: {
					line,
					path: drawn.paths.get(line.id)!,
					label: drawn.labels.get(line.id),
					hot: own.has(line.id),
				},
				selectable: false,
				focusable: false,
				zIndex: own.has(line.id) ? 1 : 0,
			}));
	}, [drawn, lines, hot]);

	const fit = useCallback(() => {
		if (!plan.boxes.size) return;
		// A small map isn't blown up beyond full size.
		const box = canvas.current;
		const width = Math.max(plan.width, (box?.clientWidth ?? 0) - 148);
		const height = Math.max(plan.height, (box?.clientHeight ?? 0) - 32);
		void flow.fitBounds(
			{
				x: (plan.width - width) / 2,
				y: (plan.height - height) / 2,
				width,
				height,
			},
			{
				// Room for the level names.
				padding: { x: "12px", y: "16px", left: "136px" },
			},
		);
	}, [plan, flow]);

	// The bar above the map takes some of its height, after the map is fitted.
	useEffect(() => {
		if (!canvas.current) return;
		const observer = new ResizeObserver(() => fit());
		observer.observe(canvas.current);
		return () => observer.disconnect();
	}, [fit]);

	// Fit after a change of what is shown, not after selecting.
	useLayoutEffect(() => {
		if (!plan.boxes.size) return;
		const t = started.current;
		fit();
		requestAnimationFrame(() =>
			setTimeout(() => {
				if (t)
					setTime(({ n }) => ({
						total: performance.now() - t,
						n: n + 1,
					}));
				started.current = 0;
			}),
		);
	}, [plan, fit]);

	const deep = Math.max(-1, ...choice.levels);
	const levelText =
		choice.levels.size === LEVELS.length
			? `All ${LEVELS.length}`
			: choice.levels.size === deep + 1 && deep >= 0
				? LEVELS[deep]![0] + (deep ? " and above" : "")
				: `${choice.levels.size} of ${LEVELS.length}`;
	const some = (hidden: number, all: number) =>
		hidden ? `${all - hidden} of ${all}` : `All ${all}`;
	const m = { open: menu, setOpen: setMenu };
	const drawnLines = edges.length;
	return (
		<>
			<div class="top">
				<Menu id="find" label="" value="Find a node" focus {...m}>
					{(hit) => {
						const found = model.nodes.filter((n) =>
							hit(n.name, n.type),
						);
						return (
							<>
								{found.slice(0, 30).map((n) => {
									const home = model.homes.get(n.id)?.[0];
									return (
										<button
											type="button"
											class="found"
											key={n.id}
											onClick={() => {
												setMenu("");
												showOnly([n.id]);
											}}
										>
											{n.name}
											<small>
												{n.type}
												{home &&
													`, in ${model.byId.get(home)!.name}`}
											</small>
										</button>
									);
								})}
								{found.length > 30 && (
									<h3>And {found.length - 30} more</h3>
								)}
								{!found.length && <h3>Nothing found</h3>}
							</>
						);
					}}
				</Menu>
				<Menu
					id="levels"
					label="Levels"
					value={choice.only ? "Not used" : levelText}
					{...m}
				>
					{(hit) =>
						LEVELS.map(
							([name, count], i) =>
								hit(name) && (
									<Row
										key={name}
										name={`${i + 1}  ${name}`}
										note={`${count}`}
										on={
											!choice.only && choice.levels.has(i)
										}
										toggle={() =>
											setLevels(toggled(choice.levels, i))
										}
										action={[
											"Down to here",
											() => setLevels(upTo(i)),
										]}
									/>
								),
						)
					}
				</Menu>
				<Menu
					id="types"
					label="Types"
					value={some(choice.hiddenTypes.size, TYPES.length)}
					{...m}
				>
					{(hit) =>
						LEVELS.map(([name, , types]) => {
							const list = types.filter((t) => hit(t, name));
							return (
								list.length > 0 && (
									<div key={name}>
										<h3>{name}</h3>
										{list.map((t) => (
											<Row
												key={t}
												name={t}
												on={!choice.hiddenTypes.has(t)}
												toggle={() =>
													patch({
														hiddenTypes: toggled(
															choice.hiddenTypes,
															t,
														),
													})
												}
												action={[
													"Only",
													() =>
														patch({
															hiddenTypes:
																new Set(
																	TYPES.filter(
																		(x) =>
																			x !==
																			t,
																	),
																),
														}),
												]}
											/>
										))}
									</div>
								)
							);
						})
					}
				</Menu>
				<Menu
					id="relationships"
					label="Relationships"
					value={some(choice.hiddenRels.size, RELATIONSHIPS.length)}
					{...m}
				>
					{(hit) =>
						RELATIONSHIPS.map(
							(r) =>
								hit(r.name) && (
									<Row
										key={r.id}
										name={r.name}
										on={!choice.hiddenRels.has(r.id)}
										toggle={() =>
											patch({
												hiddenRels: toggled(
													choice.hiddenRels,
													r.id,
												),
											})
										}
									/>
								),
						)
					}
				</Menu>
				{(choice.hiddenTypes.size > 0 ||
					choice.hiddenRels.size > 0) && (
					<button
						type="button"
						class="link-btn"
						onClick={() =>
							patch({
								hiddenTypes: new Set(),
								hiddenRels: new Set(),
							})
						}
					>
						Clear filters
					</button>
				)}
				<span style={{ flex: 1 }} />
				<Menu
					id="lines"
					label="Lines"
					value={LINE_MODES.find(([k]) => k === mode)![1]}
					plain
					{...m}
				>
					{() =>
						LINE_MODES.map(([k, name]) => (
							<Row
								key={k}
								name={name}
								radio
								on={mode === k}
								toggle={() => change(() => setMode(k))}
							/>
						))
					}
				</Menu>
				<button
					type="button"
					class="btn"
					id="layout"
					onClick={() =>
						change(() =>
							setKind(kind === "wrap" ? "mockup" : "wrap"),
						)
					}
				>
					<span>Layout</span>
					{kind === "wrap" ? "Wrapped rows" : "As in the mock-up"}
				</button>
			</div>
			{choice.only && (
				<div class="only">
					<span>Showing only</span>
					{[...choice.only].map((id) => (
						<span class="chip" key={id}>
							{model.byId.get(id)!.name}
							{choice.only!.size > 1 && (
								<button
									type="button"
									aria-label={`Remove ${model.byId.get(id)!.name}`}
									onClick={() =>
										showOnly(
											[...choice.only!].filter(
												(x) => x !== id,
											),
										)
									}
								>
									×
								</button>
							)}
						</span>
					))}
					<span>
						and what {choice.only.size > 1 ? "they are" : "it is"}{" "}
						linked to
					</span>
					{past.some((c) => c.only) && (
						<button
							type="button"
							class="btn"
							id="back"
							onClick={() => back()}
						>
							Previous
						</button>
					)}
					<button
						type="button"
						class="btn"
						id="map"
						onClick={() => back(true)}
					>
						Back to the map
					</button>
				</div>
			)}
			<div class="main">
				<div
					class={`canvas${far ? " far" : ""}${hot ? " picked" : ""}`}
					ref={canvas}
				>
					<svg
						width="0"
						height="0"
						aria-hidden="true"
						style={{ position: "absolute" }}
					>
						<defs>
							{["met", "blk", "oth"].map((k) => (
								<marker
									key={k}
									id={`a-${k}`}
									viewBox="0 0 10 10"
									refX="9"
									refY="5"
									markerWidth="9"
									markerHeight="9"
									markerUnits="userSpaceOnUse"
									orient="auto-start-reverse"
								>
									<path
										class={`arrow-${k}`}
										d="M0 0L10 5L0 10z"
									/>
								</marker>
							))}
						</defs>
					</svg>
					<ReactFlow
						nodes={nodes}
						edges={edges}
						nodeTypes={nodeTypes}
						edgeTypes={edgeTypes}
						nodesDraggable={false}
						nodesConnectable={false}
						zIndexMode="manual"
						onlyRenderVisibleElements
						minZoom={0.02}
						maxZoom={2}
						proOptions={{ hideAttribution: true }}
						onNodeClick={(_, n) =>
							setSelected(n.id === selected ? undefined : n.id)
						}
						onNodeDoubleClick={(_, n) => showOnly([n.id])}
						zoomOnDoubleClick={false}
						onPaneClick={() => setSelected(undefined)}
						deleteKeyCode={null}
						selectionKeyCode={null}
						multiSelectionKeyCode={null}
					/>
					<BandNames plan={drawn} />
					{ask && (
						<div class="ask">
							<div>
								<p>
									This shows {shown.nodes.length} nodes at
									once. That is hard to read.
								</p>
								<button
									type="button"
									class="btn"
									id="anyway"
									onClick={() =>
										change(() =>
											setAgreed(shown.nodes.length),
										)
									}
								>
									Show them anyway
								</button>
							</div>
						</div>
					)}
				</div>
				{selected ? (
					<Panel
						id={selected}
						go={go}
						only={choice.only}
						showOnly={showOnly}
					/>
				) : (
					<aside class="empty">
						<p class="mut">
							Select a node to see its links. Double-click it to
							show only that node and what it is linked to.
						</p>
					</aside>
				)}
			</div>
			<div class="foot">
				<span>
					<b>
						{shown.nodes.length} of {model.nodes.length}
					</b>{" "}
					nodes shown
				</span>
				<span class="bad">
					{model.blocked.size} blocked, {shown.blockedOutOfSight} out
					of sight
				</span>
				<span id="lines-drawn">
					{drawnLines} of {shown.lines.length} lines drawn
				</span>
				<span class="sp" />
				<span class="mut" id="time" data-n={time.n}>
					{time.total
						? `Last change took ${Math.round(time.total)} ms`
						: "Made-up data"}
				</span>
			</div>
		</>
	);
}

// For measuring, see measure.mjs.
Object.assign(globalThis, {
	protoModel: model,
	protoStats: (levels: number, kind: LayoutKind) => {
		const shown = model.show({
			levels: upTo(levels),
			hiddenTypes: new Set(),
			hiddenRels: new Set(),
			opened: new Set(),
			closed: new Set(),
		});
		const plan = layout(shown, kind, 1.7, shown.lines);
		const lengths = [...plan.lengths.values()].sort((a, b) => a - b);
		return {
			nodes: shown.nodes.length,
			lines: shown.lines.length,
			blocked: shown.lines.filter((l) => l.blocked).length,
			contains: shown.lines.filter((l) => l.contains).length,
			width: plan.width,
			height: plan.height,
			median: lengths[lengths.length >> 1] ?? 0,
		};
	},
});

const root = document.getElementById("app");
if (root)
	render(
		<ReactFlowProvider>
			<App />
		</ReactFlowProvider>,
		root,
	);
