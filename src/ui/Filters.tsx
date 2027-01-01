import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type LineMode, mainTypeId, setLevels } from "../map/shown";
import { chosenLevels, levelId, levelName, levelsText } from "../model/levels";
import { effects, wording } from "../model/relationships";
import { NO_LEVEL } from "../model/types";
import { deleteView, setViewChoice, viewOf } from "../model/views";
import {
	clearFilters,
	commit,
	getState,
	leaveOnly,
	openModel,
	setChoice,
	setState,
	showOnly,
	showToast,
	UNDO,
	useMap,
} from "../state/store";
import { Icon } from "./icons";

const LINE_MODES: [LineMode, string, string][] = [
	["auto", "Automatic", "All, or only those to homes when there are many"],
	["all", "All", "Can be a lot at once"],
	["blocked", "Blocked", "And the lines to homes"],
	["selected", "Of the selected node", "Nothing until one is selected"],
];

/** A button that opens a list; the list stays the same size however long it is. */
function Menu(props: {
	id: string;
	label: string;
	value: string;
	/** What the search field finds; left out for short lists. */
	find?: string;
	children: (
		hit: (...texts: string[]) => boolean,
		close: () => void,
	) => ComponentChildren;
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const root = useRef<HTMLDivElement>(null);
	const pop = useRef<HTMLDivElement>(null);
	/** How far the list moves to the left to stay on the screen. */
	const [shift, setShift] = useState(0);
	const close = () => {
		setOpen(false);
		setQuery("");
	};
	useLayoutEffect(() => {
		const button = root.current?.getBoundingClientRect();
		if (!open || !button || !pop.current) return;
		const right = button.left + pop.current.offsetWidth;
		setShift(
			Math.max(0, right - document.documentElement.clientWidth + 10),
		);
	}, [open]);
	useEffect(() => {
		if (!open) return;
		root.current
			?.querySelector<HTMLElement>(
				".filter-pop input, .filter-pop button",
			)
			?.focus({ preventScroll: true });
		const onDown = (e: PointerEvent) => {
			if (!root.current?.contains(e.target as Node)) close();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || getState().dialog) return;
			// Only this menu closes; the map keeps its selection.
			e.stopPropagation();
			close();
			root.current?.querySelector<HTMLElement>(".filter-btn")?.focus();
		};
		addEventListener("pointerdown", onDown, true);
		addEventListener("keydown", onKey, true);
		return () => {
			removeEventListener("pointerdown", onDown, true);
			removeEventListener("keydown", onKey, true);
		};
	}, [open]);
	const q = query.trim().toLowerCase();
	const hit = (...texts: string[]) =>
		texts.some((t) => t.toLowerCase().includes(q));
	const body = open && props.children(hit, close);
	return (
		<div class="filter" ref={root}>
			<button
				type="button"
				class={`btn o filter-btn${open ? " on" : ""}`}
				aria-expanded={open}
				aria-haspopup="true"
				onClick={() => (open ? close() : setOpen(true))}
			>
				<span class="filter-label">{props.label}</span>
				<span class="filter-value">{props.value}</span>
				<Icon name="down" />
			</button>
			{open && (
				<div
					ref={pop}
					style={{ left: -shift }}
					class={`filter-pop pop-${props.id}`}
					role="group"
					aria-label={props.label}
				>
					{props.find && (
						<label class="filter-find">
							<Icon name="search" />
							<input
								aria-label={props.find}
								placeholder={props.find}
								value={query}
								onInput={(e) => setQuery(e.currentTarget.value)}
							/>
						</label>
					)}
					<div class="filter-list">{body}</div>
				</div>
			)}
		</div>
	);
}

/** One entry: a box to tick, what it is, and a button that leaves only it. */
function Row(props: {
	name: string;
	note?: string;
	title?: string;
	on: boolean;
	radio?: string;
	toggle: () => void;
	action?: { label: string; of: string; run: () => void };
}) {
	return (
		<div class="filter-row">
			<label title={props.title}>
				<input
					type={props.radio ? "radio" : "checkbox"}
					name={props.radio}
					checked={props.on}
					onChange={props.toggle}
				/>
				<span class="filter-name">{props.name}</span>
				{props.note && <small>{props.note}</small>}
			</label>
			{props.action && (
				<button
					type="button"
					class="link-btn"
					aria-label={`${props.action.label}: ${props.action.of}`}
					onClick={props.action.run}
				>
					{props.action.label}
				</button>
			)}
		</div>
	);
}

const NOTHING = <p class="filter-none">Nothing found.</p>;
/** Keeps "Nothing found" in step with a list of rows, some of them left out. */
const orNothing = (rows: (ComponentChildren | false)[]) =>
	rows.some((r) => r !== false) ? rows : NOTHING;

function ViewMenu() {
	const { ws, choice } = useMap();
	const current = viewOf(ws, choice);
	return (
		<Menu
			id="views"
			label="View"
			value={
				choice.only
					? "Not used"
					: current
						? current.name || "Unnamed"
						: "Not saved"
			}
			find={ws.views.length > 6 ? "Find a view" : undefined}
		>
			{(hit, close) => (
				<>
					{!ws.views.length && (
						<p class="filter-none">
							A view remembers the levels, types and relationships
							that are shown now.
						</p>
					)}
					{ws.views
						.filter((v) => hit(v.name))
						.map((v) => (
							<div class="filter-row view" key={v.id}>
								<button
									type="button"
									class={`view-name${v === current && !choice.only ? " on" : ""}`}
									aria-current={v === current}
									onClick={() => {
										setChoice((c) => ({
											...setLevels(c, v.levels),
											hiddenTypeIds: v.hiddenTypeIds,
											hiddenRelationshipIds:
												v.hiddenRelationshipIds,
										}));
										setState({ trail: [] });
										close();
									}}
								>
									<span class="filter-name">
										{v.name || "Unnamed"}
									</span>
								</button>
								{v !== current && !choice.only && (
									<button
										type="button"
										class="link-btn"
										title="Make it show what is shown now"
										aria-label={`Update ${v.name}`}
										onClick={() => {
											commit(
												setViewChoice(ws, v.id, choice),
											);
											showToast(
												`Updated the view “${v.name}”`,
												UNDO,
											);
										}}
									>
										Update
									</button>
								)}
								<button
									type="button"
									class="btn ic sm"
									aria-label={`Rename ${v.name}`}
									title="Rename"
									onClick={() => {
										close();
										setState({
											dialog: { kind: "view", id: v.id },
										});
									}}
								>
									<Icon name="pen" />
								</button>
								<button
									type="button"
									class="btn ic sm"
									aria-label={`Delete ${v.name}`}
									title="Delete"
									onClick={() => {
										commit(deleteView(ws, v.id));
										showToast(
											`Deleted the view “${v.name}”`,
											UNDO,
										);
									}}
								>
									<Icon name="trash" />
								</button>
							</div>
						))}
					{!current && !choice.only && (
						<button
							type="button"
							class="mi filter-add"
							onClick={() => {
								close();
								setState({ dialog: { kind: "view" } });
							}}
						>
							<Icon name="plus" />
							Save this view…
						</button>
					)}
				</>
			)}
		</Menu>
	);
}

function LevelMenu() {
	const { ws, idx, choice } = useMap();
	const chosen = chosenLevels(ws, choice.levels);
	const none = ws.levels.length;
	const counts = new Map<number, number>();
	for (const at of idx.level.values())
		counts.set(at, (counts.get(at) ?? 0) + 1);
	const change = (next: Parameters<typeof setLevels>[1]) => {
		setChoice((c) => setLevels(c, next));
		setState({ trail: [] });
	};
	const toggle = (at: number) => {
		const next = new Set(chosen);
		if (!next.delete(at)) next.add(at);
		change({
			only: [...next].sort((a, b) => a - b).map((i) => levelId(ws, i)),
		});
	};
	const all = none ? { downTo: ws.levels.at(-1)!.id } : { downTo: NO_LEVEL };
	const shown = [...Array(none).keys()];
	// Nodes without a level can only be hidden when there are any.
	if (counts.get(none) || !none) shown.push(none);
	return (
		<Menu
			id="levels"
			label="Levels"
			value={choice.only ? "Not used" : levelsText(ws, choice.levels)}
			find="Find a level"
		>
			{(hit) => (
				<>
					{none > 0 && hit("") && (
						<div class="filter-all">
							<button
								type="button"
								class="link-btn"
								onClick={() => change(all)}
							>
								Show all levels
							</button>
							<button
								type="button"
								class="link-btn"
								onClick={() => openModel("levels")}
							>
								Edit levels
							</button>
						</div>
					)}
					{orNothing(
						shown.map((at) => {
							const name = levelName(ws, at);
							return (
								hit(name) && (
									<Row
										key={at}
										name={
											at < none
												? `${at + 1}. ${name}`
												: name
										}
										note={`${counts.get(at) ?? 0}`}
										on={!choice.only && chosen.has(at)}
										toggle={() => toggle(at)}
										action={
											at < none
												? {
														label: "Down to here",
														of: name,
														run: () =>
															change({
																downTo: levelId(
																	ws,
																	at,
																),
															}),
													}
												: undefined
										}
									/>
								)
							);
						}),
					)}
					{!none && (
						<div class="filter-empty">
							<p>
								Levels put the nodes in rows, such as products
								above features.
							</p>
							<button
								type="button"
								class="btn o"
								onClick={() => openModel("levels")}
							>
								Make levels
							</button>
						</div>
					)}
				</>
			)}
		</Menu>
	);
}

const some = (hidden: number, all: number) =>
	hidden ? `${all - hidden} of ${all}` : all ? `All ${all}` : "None";

const toggled = (ids: string[], id: string) =>
	ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];

function TypeMenu() {
	const { ws, choice } = useMap();
	const counts = new Map<string, number>();
	for (const n of Object.values(ws.nodes)) {
		const main = mainTypeId(ws, n);
		if (main) counts.set(main, (counts.get(main) ?? 0) + 1);
	}
	const types = Object.values(ws.types);
	const groups = [...ws.levels.map((l) => l.id), undefined].map(
		(id, at): [string, typeof types] => [
			levelName(ws, at),
			types
				.filter((t) =>
					id
						? t.levelId === id
						: !ws.levels.some((l) => l.id === t.levelId),
				)
				.sort((a, b) => a.name.localeCompare(b.name)),
		],
	);
	return (
		<Menu
			id="types"
			label="Types"
			value={some(choice.hiddenTypeIds.length, types.length)}
			find="Find a type"
		>
			{(hit) => {
				const rows = groups.map(([level, list]) => {
					const found = list.filter((t) => hit(t.name, level));
					return (
						found.length > 0 && (
							<div key={level} role="group" aria-label={level}>
								<h3>{level}</h3>
								{found.map((t) => (
									<Row
										key={t.id}
										name={t.name || "Untitled type"}
										note={`${counts.get(t.id) ?? 0}`}
										on={
											!choice.hiddenTypeIds.includes(t.id)
										}
										toggle={() =>
											setChoice((c) => ({
												...c,
												hiddenTypeIds: toggled(
													c.hiddenTypeIds,
													t.id,
												),
											}))
										}
										action={{
											label: "Only",
											of: t.name,
											run: () =>
												setChoice((c) => ({
													...c,
													hiddenTypeIds: types
														.map((x) => x.id)
														.filter(
															(x) => x !== t.id,
														),
												})),
										}}
									/>
								))}
							</div>
						)
					);
				});
				return (
					<>
						<div class="filter-all">
							<button
								type="button"
								class="link-btn"
								disabled={!choice.hiddenTypeIds.length}
								onClick={() =>
									setChoice((c) => ({
										...c,
										hiddenTypeIds: [],
									}))
								}
							>
								Show all types
							</button>
							<button
								type="button"
								class="link-btn"
								onClick={() => openModel("types")}
							>
								Edit types
							</button>
						</div>
						{types.length ? (
							orNothing(rows)
						) : (
							<p class="filter-none">No types yet.</p>
						)}
					</>
				);
			}}
		</Menu>
	);
}

function RelationshipMenu() {
	const { ws, choice } = useMap();
	const rels = Object.values(ws.relationships);
	const counts = new Map<string, number>();
	for (const l of Object.values(ws.links))
		counts.set(l.relationshipId, (counts.get(l.relationshipId) ?? 0) + 1);
	return (
		<Menu
			id="relationships"
			label="Relationships"
			value={some(choice.hiddenRelationshipIds.length, rels.length)}
			find="Find a relationship"
		>
			{(hit) => (
				<>
					<div class="filter-all">
						<button
							type="button"
							class="link-btn"
							disabled={!choice.hiddenRelationshipIds.length}
							onClick={() =>
								setChoice((c) => ({
									...c,
									hiddenRelationshipIds: [],
								}))
							}
						>
							Show all
						</button>
						<button
							type="button"
							class="link-btn"
							onClick={() => openModel("relationships")}
						>
							Edit relationships
						</button>
					</div>
					{orNothing(
						rels.map(
							(r) =>
								hit(r.name, r.backwards) && (
									<Row
										key={r.id}
										name={wording(r)}
										title={effects(r)}
										note={`${counts.get(r.id) ?? 0}`}
										on={
											!choice.hiddenRelationshipIds.includes(
												r.id,
											)
										}
										toggle={() =>
											setChoice((c) => ({
												...c,
												hiddenRelationshipIds: toggled(
													c.hiddenRelationshipIds,
													r.id,
												),
											}))
										}
										action={{
											label: "Only",
											of: r.name,
											run: () =>
												setChoice((c) => ({
													...c,
													hiddenRelationshipIds: rels
														.map((x) => x.id)
														.filter(
															(x) => x !== r.id,
														),
												})),
										}}
									/>
								),
						),
					)}
				</>
			)}
		</Menu>
	);
}

function LineMenu() {
	const { choice } = useMap();
	return (
		<Menu
			id="lines"
			label="Lines"
			value={LINE_MODES.find(([k]) => k === choice.lines)![1]}
		>
			{() =>
				LINE_MODES.map(([mode, name, what]) => (
					<Row
						key={mode}
						name={name}
						note={what}
						radio="line-mode"
						on={choice.lines === mode}
						// Cards stay on the screen: only the lines change.
						toggle={() =>
							setState({ choice: { ...choice, lines: mode } })
						}
					/>
				))
			}
		</Menu>
	);
}

/** The second row of the toolbar: what the map shows. */
export function FilterBar() {
	const { choice } = useMap();
	return (
		<div class="filters" role="toolbar" aria-label="What the map shows">
			<ViewMenu />
			<LevelMenu />
			<TypeMenu />
			<RelationshipMenu />
			<LineMenu />
			{(choice.hiddenTypeIds.length > 0 ||
				choice.hiddenRelationshipIds.length > 0) && (
				<button
					type="button"
					class="btn clear-filters"
					onClick={clearFilters}
				>
					<Icon name="x" />
					Clear filters
				</button>
			)}
		</div>
	);
}

/** Names of the chosen nodes that fit; the others are counted. */
const MAX_CHIPS = 4;

/** Above the map while it shows only some nodes. */
export function OnlyBar() {
	const { ws, choice } = useMap();
	const { only } = choice;
	if (!only) return null;
	const name = (id: string) => ws.nodes[id]?.name || "Untitled";
	return (
		<div class="only" role="region" aria-label="Show only">
			<span>Showing only</span>
			{only.slice(0, MAX_CHIPS).map((id) => (
				<span class="only-chip" key={id}>
					<span>{name(id)}</span>
					{only.length > 1 && (
						<button
							type="button"
							class="btn ic sm"
							aria-label={`Remove ${name(id)}`}
							onClick={() =>
								showOnly(only.filter((x) => x !== id))
							}
						>
							<Icon name="x" />
						</button>
					)}
				</span>
			))}
			{only.length > MAX_CHIPS && (
				<span>and {only.length - MAX_CHIPS} more,</span>
			)}
			<span>
				with what {only.length > 1 ? "they are" : "it is"} linked to
			</span>
			<span class="sp" />
			{getState().trail.some((c) => c.only) && (
				<button
					type="button"
					class="btn o sm"
					onClick={() => leaveOnly()}
				>
					Previous
				</button>
			)}
			<button
				type="button"
				class="btn o sm"
				onClick={() => leaveOnly(true)}
			>
				Back to the map
			</button>
		</div>
	);
}
