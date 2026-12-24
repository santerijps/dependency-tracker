import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { endpointView } from "../model/apiView";
import { moveNode, subtree, updateLink, updateNode } from "../model/edit";
import {
	addNodeType,
	nodeTypes,
	putNodeTypeFirst,
	removeNodeType,
	setValue,
	statusType,
} from "../model/schema";
import { ancestors, childrenOf, isRough } from "../model/graph";
import { matchingClauses } from "../model/rules";
import { statusOption, worst } from "../model/status";
import type {
	GraphNode,
	LinkState,
	NodeType,
	PropertyDef,
	PropertyValue,
	RequiresLink,
	Workspace,
} from "../model/types";
import {
	commit,
	createNode,
	getState,
	openTypes,
	removeLink,
	removeNode,
	reveal,
	select,
	setState,
	showToast,
	toggleExpand,
	useDerived,
	useStore,
	zoomTo,
} from "../state/store";
import { STATE_LABEL, children, pct, stateClass } from "./format";
import { StatusPill } from "./nodes";
import { TypeChip } from "./TypeChip";
import { PropertyField } from "./fields";
import { RulesEditor } from "./RulesEditor";
import { EndpointTitle, SpecSections } from "./SpecView";
import { Icon, STATE_ICON } from "./icons";

function name(ws: Workspace, id: string): string {
	return ws.nodes[id]?.name || "Untitled";
}

/** "Web shop › Checkout › Pay with card" */
function pathLabel(ws: Workspace, id: string): string {
	return [...ancestors(ws, id), id].map((a) => name(ws, a)).join(" › ");
}

function StatePill({ state, text }: { state: LinkState; text?: string }) {
	return (
		<span class={`pill ${stateClass(state)}`}>
			<Icon name={STATE_ICON[state]} />
			{text ?? STATE_LABEL[state]}
		</span>
	);
}

function Close() {
	return (
		<button
			type="button"
			class="btn ic close"
			aria-label="Close panel"
			onClick={() => setState({ panelOpen: false })}
		>
			<Icon name="x" />
		</button>
	);
}

/** A list of names: "A", "A and B", "A, B and 2 more". */
function names(list: string[]): string {
	if (list.length <= 1) return list[0] ?? "";
	if (list.length === 2) return `${list[0]} and ${list[1]}`;
	if (list.length === 3) return `${list[0]}, ${list[1]} and ${list[2]}`;
	return `${list[0]}, ${list[1]} and ${list.length - 2} more`;
}

/** Done options can't be chosen while children are unfinished; says why. */
function statusLimits(
	prop: PropertyDef,
	value: PropertyValue | undefined,
	openKids: string[],
): { disabled: string[]; note?: string } | undefined {
	if (!openKids.length) return undefined;
	const done = (prop.options ?? []).filter((o) => o.meaning === "done");
	if (!done.length) return undefined;
	const isDone = done.some((o) => o.id === value);
	const n = children(openKids.length);
	const verb = openKids.length === 1 ? "isn’t" : "aren’t";
	return {
		disabled: done.map((o) => o.id),
		note: isDone
			? `Counts as partly done: ${n} ${verb} done yet (${names(openKids)}).`
			: `Can’t be ${done[0]!.label} while ${n} ${verb} done: ${names(openKids)}.`,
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
				true,
			);
		else if (message) showToast(message, true);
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
					onClick={() => openTypes(types[0]?.id)}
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

/** Why a link is in its state, in words. */
function reason(
	ws: Workspace,
	link: RequiresLink,
	state: LinkState,
	cyclic: boolean,
	hit: number | undefined,
	/** The target's unfinished children, when it is marked done. */
	open: string[] | undefined,
): string {
	if (cyclic) return "These links form a cycle.";
	const target = ws.nodes[link.to];
	if (!target) return "The required node no longer exists.";
	const rule = hit === undefined ? undefined : link.rules?.[hit];
	if (rule) {
		const why = matchingClauses(ws, link, rule.when);
		return `Rule ${hit! + 1} matched${why.length ? `: ${why.join(", and ")}` : ""}.`;
	}
	if (hit === -1) return "No rule matched, so the fallback decides.";
	const noMatch = link.rules?.length ? "No rule matched. " : "";
	const option = statusOption(ws, target);
	const meaning = {
		done: "done",
		partial: "partly done",
		notDone: "not done",
	} as const;
	if (option?.meaning && open?.length)
		return `${noMatch}${name(ws, link.to)} is marked ${option.label}, but ${children(open.length)} of it ${open.length === 1 ? "isn’t" : "aren’t"} done yet, so it counts as partly done.`;
	if (option?.meaning)
		return `${noMatch}${name(ws, link.to)} is ${option.label} (${meaning[option.meaning]}).`;
	if (state === "unknown")
		return `${noMatch}${name(ws, link.to)} has no status, so this can’t be checked.`;
	return `${noMatch}Based on the children of ${name(ws, link.to)}.`;
}

function Crumbs({ ws, id }: { ws: Workspace; id: string }) {
	return (
		<span class="crumb">
			{ancestors(ws, id).map((a) => (
				<span key={a}>
					{name(ws, a)}
					<span class="sep" aria-hidden="true">
						{" › "}
					</span>
				</span>
			))}
			<b>{name(ws, id)}</b>
		</span>
	);
}

/** Pick a node from `ids`, labelled by full path. */
function NodeSelect({
	id,
	label,
	value,
	ids,
	none,
	onChange,
}: {
	id: string;
	label: string;
	value: string | undefined;
	ids: string[];
	none?: string;
	onChange: (value: string | undefined) => void;
}) {
	const { ws } = useDerived();
	const options = ids
		.map((i) => [i, pathLabel(ws, i)] as const)
		.sort((a, b) => a[1].localeCompare(b[1]));
	return (
		<label class="field" for={id}>
			<span>{label}</span>
			<select
				id={id}
				class="input"
				value={value ?? ""}
				onChange={(e) => onChange(e.currentTarget.value || undefined)}
			>
				{none !== undefined && <option value="">{none}</option>}
				{options.map(([i, text]) => (
					<option key={i} value={i}>
						{text}
					</option>
				))}
			</select>
		</label>
	);
}

function LinkEditor({ link }: { link: RequiresLink }) {
	const { ws, idx } = useDerived();
	const [refining, setRefining] = useState(false);
	const rough = isRough(idx, link) && !link.roughAccepted;
	const fromKids = childrenOf(idx, link.from).length;
	const toKids = childrenOf(idx, link.to).length;
	const roughEnd =
		fromKids > 0
			? `${name(ws, link.from)} has ${fromKids} ${fromKids === 1 ? "child" : "children"}`
			: `${name(ws, link.to)} has ${toKids} ${toKids === 1 ? "child" : "children"}`;
	return (
		<>
			{rough && (
				<div class="state acc">
					<span class="rough-mark" aria-hidden="true">
						≈
					</span>
					<div>
						<b>Rough link.</b> {roughEnd}. Point it at the one that
						needs this, or keep it as is.
						<div class="row">
							<button
								type="button"
								class="btn o sm"
								aria-expanded={refining}
								onClick={() => setRefining(!refining)}
							>
								Refine…
							</button>
							<button
								type="button"
								class="btn sm"
								onClick={() =>
									commit(
										updateLink(ws, link.id, {
											roughAccepted: true,
										}),
									)
								}
							>
								Keep as is
							</button>
						</div>
					</div>
				</div>
			)}
			{(refining || !rough) && (fromKids > 0 || toKids > 0) && (
				<div class="refine">
					{fromKids > 0 && (
						<NodeSelect
							id="refine-from"
							label="Dependent (what needs it)"
							value={link.from}
							ids={[...subtree(ws, link.from)]}
							onChange={(v) =>
								v &&
								commit(updateLink(ws, link.id, { from: v }))
							}
						/>
					)}
					{toKids > 0 && (
						<NodeSelect
							id="refine-to"
							label="Dependency (what is needed)"
							value={link.to}
							ids={[...subtree(ws, link.to)]}
							onChange={(v) =>
								v && commit(updateLink(ws, link.id, { to: v }))
							}
						/>
					)}
				</div>
			)}
			<label class="field" for="link-needs">
				<span>Needs</span>
				<input
					id="link-needs"
					class="input"
					value={link.needs}
					placeholder="What exactly is needed, e.g. the refunds endpoint"
					onInput={(e) =>
						commit(
							updateLink(getState().ws, link.id, {
								needs: e.currentTarget.value,
							}),
							`needs:${link.id}`,
						)
					}
				/>
			</label>
			<RulesEditor link={link} />
		</>
	);
}

function LinkPaths({ linkIds }: { linkIds: string[] }) {
	const { ws, ev } = useDerived();
	const expanded = useStore((s) => s.expanded);
	const links = linkIds
		.map((id) => ws.links[id])
		.filter((l) => l !== undefined);
	const first = links[0];
	if (!first) return null;
	const isVisible = (id: string) =>
		ancestors(ws, id).every((a) => expanded.has(a));
	const allVisible = links.every((l) => isVisible(l.from) && isVisible(l.to));
	const states = links.map((l) => ev.links.get(l.id) ?? "unknown");
	const overall = worst(states);
	const froms = new Set(links.map((l) => l.from));
	const tos = new Set(links.map((l) => l.to));
	const single = links.length === 1;
	const title = single
		? `${name(ws, first.from)} → ${name(ws, first.to)}`
		: `${froms.size === 1 ? name(ws, first.from) : `${froms.size} nodes`} → ${tos.size === 1 ? name(ws, first.to) : `${tos.size} nodes`}`;
	// Everything the links hold up, from the dependent up to the top.
	const effect: string[] = [];
	for (const l of links)
		for (const id of [l.from, ...ancestors(ws, l.from).reverse()])
			if (!effect.includes(id)) effect.push(id);
	return (
		<>
			<div class="panel-head">
				<div>
					<div class="kicker">
						{single
							? "requires link"
							: `${links.length} underlying links`}
					</div>
					<h2>{title}</h2>
				</div>
				<Close />
			</div>
			<div class="panel-body">
				<div class={`state ${stateClass(overall)}`}>
					<Icon name={STATE_ICON[overall]} />
					<div>
						<b>{STATE_LABEL[overall]}.</b>{" "}
						{single
							? reason(
									ws,
									first,
									overall,
									ev.cyclic.has(first.id),
									ev.ruleHit.get(first.id),
									ev.unfinished.get(first.to),
								)
							: `${states.filter((s) => s === "blocked").length} of ${links.length} links blocked.`}
					</div>
				</div>
				<h3>{single ? "Dependency path" : "Dependency paths"}</h3>
				<ol class="paths">
					{links.map((l) => {
						const state = ev.links.get(l.id) ?? "unknown";
						return (
							<li key={l.id} class="path">
								<Crumbs ws={ws} id={l.from} />
								<span class="req">
									<span
										class={`state-ic ${stateClass(state)}`}
										title={STATE_LABEL[state]}
									>
										<Icon name={STATE_ICON[state]} />
									</span>
									requires <Crumbs ws={ws} id={l.to} />
								</span>
								{l.needs && (
									<span class="needs">
										Needs: <q>{l.needs}</q>
									</span>
								)}
								{!single && (
									<div class="row">
										<button
											type="button"
											class="btn o sm"
											onClick={() =>
												select({
													kind: "links",
													linkIds: [l.id],
												})
											}
										>
											<Icon name="pen" />
											Edit this link
										</button>
									</div>
								)}
							</li>
						);
					})}
				</ol>
				<div class="row">
					{allVisible ? (
						<button
							type="button"
							class="btn o"
							onClick={() =>
								zoomTo(links.flatMap((l) => [l.from, l.to]))
							}
						>
							<Icon name="fit" />
							Zoom to {single ? "path" : "paths"}
						</button>
					) : (
						<button
							type="button"
							class="btn a"
							onClick={() => reveal(linkIds)}
						>
							<Icon name="right" />
							Reveal {single ? "path" : "paths"}
						</button>
					)}
				</div>
				{single && <LinkEditor link={first} />}
				<h3>Effect</h3>
				<ul class="list">
					{effect.map((id) => {
						const w = ev.workability.get(id);
						return (
							<li key={id}>
								<button
									type="button"
									class="list-btn"
									onClick={() => select({ kind: "node", id })}
								>
									{name(ws, id)}
								</button>
								<span
									class={`pill ${w === undefined || w === 100 ? "met" : w < 34 ? "block" : "warn"}`}
								>
									{w === undefined
										? "Done"
										: `${pct(w)} workable`}
								</span>
							</li>
						);
					})}
				</ul>
				{single && (
					<div class="row">
						<button
							type="button"
							class="btn o dng"
							onClick={() => removeLink(first.id)}
						>
							<Icon name="trash" />
							Delete link
						</button>
					</div>
				)}
			</div>
		</>
	);
}

function NodeEditor({ id }: { id: string }) {
	const { ws, idx, ev } = useDerived();
	const expanded = useStore((s) => s.expanded);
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
	const kids = childrenOf(idx, id);
	// Children that aren't done keep this node from being done.
	const openKids = kids
		.filter((k) => {
			const p = ev.progress.get(k);
			return p === "warning" || p === "blocked";
		})
		.map((k) => name(ws, k));
	const out = Object.values(ws.links).filter((l) => l.from === id);
	const into = Object.values(ws.links).filter((l) => l.to === id);
	const inside = subtree(ws, id);
	const parents = Object.keys(ws.nodes).filter((n) => !inside.has(n));
	const edit = (
		patch: { name?: string; description?: string },
		key: string,
	) => commit(updateNode(getState().ws, id, patch), `${key}:${id}`);
	const showSpec = spec !== undefined && !editing;
	const linkRow = (link: RequiresLink, other: string) => (
		<li key={link.id}>
			<button
				type="button"
				class="list-btn"
				onClick={() => select({ kind: "links", linkIds: [link.id] })}
			>
				{name(ws, other)}
				{link.needs && <small>{link.needs}</small>}
			</button>
			<StatePill state={ev.links.get(link.id) ?? "unknown"} />
		</li>
	);
	return (
		<>
			<div class="panel-head">
				<div>
					<div class="kicker">
						{types.length ? (
							<TypeChip ws={ws} node={node} />
						) : (
							"Base node"
						)}
						{!showSpec && <span>· changes save as you type</span>}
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
					<NodeSelect
						id="node-parent"
						label="Part of"
						value={node.parentId}
						ids={parents}
						none="Nothing (top level)"
						onChange={(v) => commit(moveNode(getState().ws, id, v))}
					/>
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
					<h3>Requires ({out.length})</h3>
					{out.length > 0 && (
						<ul class="list">{out.map((l) => linkRow(l, l.to))}</ul>
					)}
					<h3>Required by ({into.length})</h3>
					{into.length > 0 && (
						<ul class="list">
							{into.map((l) => linkRow(l, l.from))}
						</ul>
					)}
					<h3>Children ({kids.length})</h3>
					<div class="row">
						{kids.length > 0 && (
							<button
								type="button"
								class="btn o"
								onClick={() => toggleExpand(id)}
							>
								<Icon
									name={expanded.has(id) ? "down" : "right"}
								/>
								{expanded.has(id) ? "Collapse" : "Expand"}
							</button>
						)}
						<button
							type="button"
							class="btn o"
							onClick={() => createNode(id)}
						>
							<Icon name="child" />
							Add child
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
	return (
		<aside class="panel" aria-label="Details">
			{selection?.kind === "node" && (
				<NodeEditor key={selection.id} id={selection.id} />
			)}
			{selection?.kind === "links" && (
				<LinkPaths
					key={selection.linkIds.join()}
					linkIds={selection.linkIds}
				/>
			)}
		</aside>
	);
}
