import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { endpointView } from "../model/apiView";
import { addLink, deleteLink, linkProblem, updateNode } from "../model/edit";
import { type GraphIndex, homesOf, kidsOf } from "../model/graph";
import { CONTAINS, wording } from "../model/relationships";
import {
	addNodeType,
	nodeTypes,
	putNodeTypeFirst,
	removeNodeType,
	setValue,
	statusType,
} from "../model/schema";
import { type Evaluation, statusOption } from "../model/status";
import type {
	GraphNode,
	Link,
	NodeType,
	PropertyDef,
	PropertyValue,
	Workspace,
} from "../model/types";
import {
	commit,
	createNode,
	getState,
	openModel,
	problemText,
	removeNode,
	select,
	setState,
	showOnly,
	showToast,
	toggleContents,
	UNDO,
	useMap,
	useStore,
} from "../state/store";
import { pct } from "./format";
import { PropertyField } from "./fields";
import { Icon } from "./icons";
import { LinkPanel } from "./LinkPanel";
import { NodePicker } from "./NodePicker";
import { StatusPill } from "./nodes";
import {
	Close,
	LongList,
	name,
	names,
	pathLabel,
	StatePill,
} from "./panelParts";
import { EndpointTitle, SpecSections } from "./SpecView";
import { TypeChip } from "./TypeChip";

/** Done options can't be chosen while something that counts towards it is unfinished; says why. */
function statusLimits(
	prop: PropertyDef,
	value: PropertyValue | undefined,
	openKids: string[],
): { disabled: string[]; note?: string } | undefined {
	if (!openKids.length) return undefined;
	const done = (prop.options ?? []).filter((o) => o.meaning === "done");
	if (!done.length) return undefined;
	const isDone = done.some((o) => o.id === value);
	return {
		disabled: done.map((o) => o.id),
		note: isDone
			? `Counts as partly done until these are done: ${names(openKids)}.`
			: `Can’t be ${done[0]!.label} until these are: ${names(openKids)}.`,
	};
}

/** The node's types, in order, with what is needed to change them. */
function TypesField({ ws, node }: { ws: Workspace; node: GraphNode }) {
	const types = nodeTypes(ws, node);
	const status = statusType(ws, node);
	const others = Object.values(ws.types)
		.filter((t) => !node.typeIds.includes(t.id))
		.sort((a, b) => a.name.localeCompare(b.name));
	/** Commits, and says so when the change makes another status count. */
	const change = (next: Workspace, message?: string) => {
		const after = next.nodes[node.id];
		const from = statusType(next, after);
		commit(next);
		if (statusOption(ws, node) && from && from.id !== status?.id)
			showToast(
				`${message ? `${message} ` : ""}Its status now comes from ${from.name || "Untitled type"}.`,
				UNDO,
			);
		else if (message) showToast(message, UNDO);
	};
	const remove = (type: NodeType) => {
		const next = removeNodeType(getState().ws, node.id, type.id);
		const had =
			Object.keys(next.nodes[node.id]?.values ?? {}).length <
			Object.keys(node.values).length;
		change(
			next,
			had
				? `Removed ${type.name || "Untitled type"} and its values.`
				: undefined,
		);
	};
	return (
		<div class="field">
			<label class="field-label" for="node-type">
				{types.length > 1 ? "Types" : "Type"}
			</label>
			{types.length > 0 && (
				<ul class="node-types">
					{types.map((t, i) => {
						const label = t.name || "Untitled type";
						return (
							<li key={t.id}>
								<span class="nt-name">{label}</span>
								{types.length > 1 && t === status && (
									<em class="tag">gives the status</em>
								)}
								{i > 0 && (
									<button
										type="button"
										class="btn ic sm"
										aria-label={`Put ${label} first`}
										title="Put first: it names the node, and its status counts"
										onClick={() =>
											change(
												putNodeTypeFirst(
													getState().ws,
													node.id,
													t.id,
												),
											)
										}
									>
										<Icon name="up" />
									</button>
								)}
								<button
									type="button"
									class="btn ic sm"
									aria-label={`Remove type ${label}`}
									title="Remove from this node"
									onClick={() => remove(t)}
								>
									<Icon name="x" />
								</button>
							</li>
						);
					})}
				</ul>
			)}
			<span class="input-row">
				<select
					id="node-type"
					class="input"
					value=""
					disabled={others.length === 0}
					onChange={(e) => {
						const typeId = e.currentTarget.value;
						e.currentTarget.value = "";
						if (typeId)
							change(addNodeType(getState().ws, node.id, typeId));
					}}
				>
					<option value="">
						{others.length
							? types.length
								? "Add another type…"
								: "Base node. Add a type…"
							: types.length
								? "Has every type"
								: "No types yet"}
					</option>
					{others.map((t) => (
						<option key={t.id} value={t.id}>
							{t.name || "Untitled type"}
						</option>
					))}
				</select>
				<button
					type="button"
					class="btn o"
					onClick={() => openModel("types", types[0]?.id)}
				>
					<Icon name="types" />
					<span>Edit types</span>
				</button>
			</span>
		</div>
	);
}

/** The form for the properties that one of the node's types gives it. */
function TypeFields({
	node,
	type,
	status,
	heading,
	openKids,
}: {
	node: GraphNode;
	type: NodeType;
	/** The type whose status counts. */
	status: NodeType | undefined;
	heading: boolean;
	openKids: string[];
}) {
	const label = type.name || "Untitled type";
	return (
		<>
			{heading && <h3>{label}</h3>}
			{type.properties.length === 0 && (
				<p class="muted">
					{type.name || "This type"} has no properties yet.
				</p>
			)}
			{type.properties.map((p) => {
				const isOwnStatus = p.id === type.statusPropertyId;
				const isStatus = isOwnStatus && type === status;
				return (
					<PropertyField
						key={p.id}
						uid={`v-${node.id}-${p.id}`}
						prop={p}
						value={node.values[p.id]}
						isStatus={isStatus}
						statusLimits={
							isStatus
								? statusLimits(p, node.values[p.id], openKids)
								: undefined
						}
						hint={
							isOwnStatus && !isStatus
								? `Not the node’s status: ${status?.name || "Untitled type"} comes first.`
								: undefined
						}
						onCommit={(v) =>
							commit(
								setValue(getState().ws, node.id, p.id, v),
								`val:${node.id}:${p.id}`,
							)
						}
					/>
				);
			})}
		</>
	);
}

/** The nodes this one is part of: several, one or none. */
function Homes({
	ws,
	idx,
	id,
}: {
	ws: Workspace;
	idx: GraphIndex;
	id: string;
}) {
	const links = (idx.into.get(id) ?? []).filter(
		(l) => ws.relationships[l.relationshipId]?.hides,
	);
	const homes = new Set(homesOf(idx, id));
	return (
		<div class="field" role="group" aria-labelledby="homes-label">
			<span class="field-label" id="homes-label">
				Part of
			</span>
			{links.length > 0 ? (
				<ul class="node-types">
					{links.map((l) => (
						<li key={l.id}>
							<button
								type="button"
								class="nt-name home-btn"
								title={pathLabel(ws, idx, l.from)}
								onClick={() =>
									select({ kind: "node", id: l.from })
								}
							>
								{pathLabel(ws, idx, l.from)}
							</button>
							{l.relationshipId !== CONTAINS && (
								<em class="tag">
									{wording(
										ws.relationships[l.relationshipId],
										true,
									)}
								</em>
							)}
							<button
								type="button"
								class="btn ic sm"
								aria-label={`Take out of ${name(ws, l.from)}`}
								title={`Take out of ${name(ws, l.from)}`}
								onClick={() => {
									commit(deleteLink(getState().ws, l.id));
									showToast(
										`Took it out of “${name(ws, l.from)}”`,
										UNDO,
									);
								}}
							>
								<Icon name="x" />
							</button>
						</li>
					))}
				</ul>
			) : (
				<span class="muted">Nothing: it is at the top.</span>
			)}
			<div>
				<NodePicker
					label={
						links.length ? "Put in another too" : "Put in a node"
					}
					leaveOut={new Set([id, ...homes])}
					why={(home) => {
						const problem = linkProblem(ws, {
							id: "",
							relationshipId: CONTAINS,
							from: home,
							to: id,
							note: "",
						});
						return problem && problemText(ws, problem);
					}}
					onPick={(home) => {
						const made = addLink(getState().ws, CONTAINS, home, id);
						if (Array.isArray(made)) commit(made[0]);
						else showToast(problemText(ws, made));
					}}
				/>
			</div>
		</div>
	);
}

/** The node's other links, by what they mean for it. */
function Links({
	ws,
	idx,
	ev,
	id,
}: {
	ws: Workspace;
	idx: GraphIndex;
	ev: Evaluation;
	id: string;
}) {
	const out = idx.out.get(id) ?? [];
	const into = idx.into.get(id) ?? [];
	const is = (l: Link, what: "hides" | "blocks") =>
		ws.relationships[l.relationshipId]?.[what] === true;
	const other = (l: Link) => !is(l, "hides") && !is(l, "blocks");
	const groups: [string, Link[]][] = [
		["Made of", out.filter((l) => is(l, "hides"))],
		["Relies on", out.filter((l) => is(l, "blocks") && !is(l, "hides"))],
		["Needed by", into.filter((l) => is(l, "blocks") && !is(l, "hides"))],
		["Other links", [...out, ...into].filter(other)],
	];
	return (
		<>
			{groups.map(
				([title, links]) =>
					links.length > 0 && (
						<section key={title}>
							<h3>
								{title} ({links.length})
							</h3>
							<LongList items={links}>
								{(l) => {
									const back = l.to === id;
									const at = back ? l.from : l.to;
									const rel =
										ws.relationships[l.relationshipId];
									const also =
										title === "Made of"
											? homesOf(idx, at)
													.filter((h) => h !== id)
													.map((h) => name(ws, h))
											: [];
									const state = ev.links.get(l.id);
									const about = [
										title === "Other links" ||
										!["contains", "depends-on"].includes(
											l.relationshipId,
										)
											? wording(rel, back)
											: "",
										also.length
											? `also in ${names(also)}`
											: "",
										l.note,
									].filter(Boolean);
									return (
										<li key={l.id}>
											<button
												type="button"
												class="list-btn"
												onClick={() =>
													select(
														title === "Made of"
															? {
																	kind: "node",
																	id: at,
																}
															: {
																	kind: "links",
																	linkIds: [
																		l.id,
																	],
																},
													)
												}
											>
												{name(ws, at)}
												{about.length > 0 && (
													<small>
														{about.join(" · ")}
													</small>
												)}
											</button>
											{state ? (
												<StatePill state={state} />
											) : (
												title === "Made of" &&
												ev.blocked.has(at) && (
													<StatePill state="blocked" />
												)
											)}
										</li>
									);
								}}
							</LongList>
						</section>
					),
			)}
		</>
	);
}

function NodeEditor({ id }: { id: string }) {
	const { ws, idx, ev, choice, shown } = useMap();
	const editFocus = useStore((s) => s.editFocus);
	const editing = useStore((s) => s.editingSpec === id);
	const nameRef = useRef<HTMLInputElement>(null);
	const spec = useMemo(() => {
		const n = ws.nodes[id];
		return n && endpointView(ws, n);
	}, [ws, id]);
	// Before the next key press: until the name has focus, typing runs shortcuts.
	useLayoutEffect(() => {
		if (editFocus === id) {
			nameRef.current?.focus();
			setState({ editFocus: null });
		}
	}, [editFocus, id]);
	const node = ws.nodes[id];
	if (!node) return null;
	const types = nodeTypes(ws, node);
	const status = statusType(ws, node);
	// What counts towards this node and isn't done keeps it from being done.
	const openKids = (idx.counted.get(id) ?? [])
		.filter((k) => {
			const p = ev.progress.get(k);
			return p === "warning" || p === "blocked";
		})
		.map((k) => name(ws, k));
	const kids = kidsOf(idx, id);
	const edit = (
		patch: { name?: string; description?: string },
		key: string,
	) => commit(updateNode(getState().ws, id, patch), `${key}:${id}`);
	const showSpec = spec !== undefined && !editing;
	return (
		<>
			<div class="panel-head">
				<div>
					<div class="kicker">
						{types.length ? (
							<TypeChip ws={ws} node={node} />
						) : (
							<span>Base node ·</span>
						)}
						{!showSpec && <span>changes save as you type</span>}
					</div>
					{spec ? (
						<EndpointTitle spec={spec} name={node.name} />
					) : (
						<h2>{node.name || "Untitled"}</h2>
					)}
				</div>
				{spec && (
					<button
						type="button"
						class="btn ic close"
						aria-label="Open full view"
						title="Open full view"
						onClick={() =>
							setState({ dialog: { kind: "endpoint", id } })
						}
					>
						<Icon name="expand" />
					</button>
				)}
				<Close />
			</div>
			{spec && (
				<div class="tabs" role="tablist" aria-label="Endpoint">
					{([false, true] as const).map((edit) => (
						<button
							key={String(edit)}
							type="button"
							role="tab"
							id={`node-tab-${edit ? "edit" : "spec"}`}
							aria-selected={editing === edit}
							aria-controls="node-tabpanel"
							class={editing === edit ? "on" : ""}
							onClick={() =>
								setState({ editingSpec: edit ? id : null })
							}
						>
							{edit ? "Edit" : "Spec"}
						</button>
					))}
				</div>
			)}
			{showSpec && (
				<div
					class="panel-body"
					id="node-tabpanel"
					role="tabpanel"
					aria-labelledby="node-tab-spec"
				>
					{node.description && <p class="desc">{node.description}</p>}
					<SpecSections spec={spec} />
				</div>
			)}
			{!showSpec && (
				<div
					class="panel-body"
					{...(spec && {
						id: "node-tabpanel",
						role: "tabpanel",
						"aria-labelledby": "node-tab-edit",
					})}
				>
					<label class="field" for="node-name">
						<span>Name</span>
						<input
							id="node-name"
							ref={nameRef}
							class="input"
							value={node.name}
							placeholder="Untitled"
							onInput={(e) =>
								edit({ name: e.currentTarget.value }, "name")
							}
						/>
					</label>
					<label class="field" for="node-desc">
						<span>Description</span>
						<textarea
							id="node-desc"
							class="input"
							rows={2}
							value={node.description}
							onInput={(e) =>
								edit(
									{ description: e.currentTarget.value },
									"desc",
								)
							}
						/>
					</label>
					<TypesField ws={ws} node={node} />
					<Homes ws={ws} idx={idx} id={id} />
					<div class="facts">
						<StatusPill
							ws={ws}
							node={node}
							open={ev.unfinished.get(id)}
						/>
						{ev.blocked.has(id) && <StatePill state="blocked" />}
						{ev.completion.has(id) && (
							<span class="pill">
								{pct(ev.completion.get(id)!)} done
							</span>
						)}
						{ev.workability.has(id) && (
							<span class="pill">
								{pct(ev.workability.get(id)!)} workable
							</span>
						)}
					</div>
					{types.map((type) => (
						<TypeFields
							key={type.id}
							node={node}
							type={type}
							status={status}
							heading={types.length > 1}
							openKids={openKids}
						/>
					))}
					<Links ws={ws} idx={idx} ev={ev} id={id} />
					<div class="row">
						<button
							type="button"
							class="btn o"
							onClick={() => showOnly([id])}
						>
							<Icon name="eye" />
							Show only this
						</button>
						{choice.only && !choice.only.includes(id) && (
							<button
								type="button"
								class="btn o"
								onClick={() => showOnly([...choice.only!, id])}
							>
								Show this too
							</button>
						)}
						{kids.length > 0 &&
							shown.ids.has(id) &&
							!choice.only && (
								<button
									type="button"
									class="btn o"
									onClick={() => toggleContents(id)}
								>
									<Icon
										name={
											shown.openable.has(id)
												? "down"
												: "collapse"
										}
									/>
									{shown.openable.has(id) ? "Open" : "Close"}
								</button>
							)}
						<button
							type="button"
							class="btn o"
							onClick={() => createNode(id)}
						>
							<Icon name="child" />
							Add inside
						</button>
						<button
							type="button"
							class="btn o"
							onClick={() =>
								setState({
									dialog: { kind: "openapi", targetId: id },
								})
							}
						>
							<Icon name="api" />
							Import OpenAPI here
						</button>
					</div>
					<div class="row danger-row">
						<button
							type="button"
							class="btn o dng"
							onClick={() => removeNode(id)}
						>
							<Icon name="trash" />
							Delete node
						</button>
					</div>
				</div>
			)}
		</>
	);
}

export function Inspector() {
	const selection = useStore((s) => s.selection);
	const about =
		selection?.kind === "node" ? selection.id : selection?.linkIds.join();
	return (
		// A new panel for each, so that it starts at the top.
		<aside key={about} class="panel" aria-label="Details">
			{selection?.kind === "node" && (
				<NodeEditor key={selection.id} id={selection.id} />
			)}
			{selection?.kind === "links" && (
				<LinkPanel
					key={selection.linkIds.join()}
					linkIds={selection.linkIds}
				/>
			)}
		</aside>
	);
}
