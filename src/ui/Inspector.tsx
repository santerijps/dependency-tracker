import { Fragment } from "preact";
import { ancestors, childrenOf } from "../model/graph";
import { statusOption, worst } from "../model/status";
import type { LinkState, RequiresLink, Workspace } from "../model/types";
import {
	reveal,
	select,
	setState,
	toggleExpand,
	useDerived,
	useStore,
	zoomTo,
} from "../state/store";
import {
	STATE_LABEL,
	formatValue,
	meaningClass,
	pct,
	stateClass,
} from "./format";
import { Icon, STATE_ICON } from "./icons";

function name(ws: Workspace, id: string): string {
	return ws.nodes[id]?.name || "Untitled";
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

/** Why a link is in its state, in words. */
function reason(
	ws: Workspace,
	link: RequiresLink,
	state: LinkState,
	cyclic: boolean,
): string {
	if (cyclic) return "These links form a cycle.";
	const target = ws.nodes[link.to];
	if (!target) return "The required node no longer exists.";
	const option = statusOption(ws, target);
	const meaning = {
		done: "done",
		partial: "partly done",
		notDone: "not done",
	} as const;
	if (option?.meaning)
		return `${target.name} is ${option.label} (${meaning[option.meaning]}).`;
	if (state === "unknown")
		return `${target.name} has no status, so this can’t be checked.`;
	return `Based on the children of ${target.name}.`;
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
	const fromNames = new Set(links.map((l) => l.from));
	const toNames = new Set(links.map((l) => l.to));
	const title =
		links.length === 1
			? `${name(ws, first.from)} → ${name(ws, first.to)}`
			: `${fromNames.size === 1 ? name(ws, first.from) : `${fromNames.size} nodes`} → ${toNames.size === 1 ? name(ws, first.to) : `${toNames.size} nodes`}`;
	// Everything the blocked links hold up, from the dependent up to the top.
	const effect: string[] = [];
	for (const l of links)
		for (const id of [l.from, ...ancestors(ws, l.from).reverse()])
			if (!effect.includes(id)) effect.push(id);
	const showReveal = !allVisible;
	return (
		<>
			<div class="panel-head">
				<div>
					<div class="kicker">
						{links.length === 1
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
						{links.length === 1
							? reason(
									ws,
									first,
									overall,
									ev.cyclic.has(first.id),
								)
							: `${states.filter((s) => s === "blocked").length} of ${links.length} links blocked.`}
					</div>
				</div>
				<h3>
					{links.length === 1
						? "Dependency path"
						: "Dependency paths"}
				</h3>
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
							</li>
						);
					})}
				</ol>
				<div class="row">
					{showReveal ? (
						<button
							type="button"
							class="btn a"
							onClick={() => reveal(linkIds)}
						>
							<Icon name="right" />
							Reveal {links.length === 1 ? "path" : "paths"}
						</button>
					) : (
						<button
							type="button"
							class="btn o"
							onClick={() =>
								zoomTo(links.flatMap((l) => [l.from, l.to]))
							}
						>
							<Icon name="fit" />
							Zoom to {links.length === 1 ? "path" : "paths"}
						</button>
					)}
				</div>
				<h3>Effect</h3>
				<ul class="list">
					{effect.map((id) => {
						const d = ev.doability.get(id) ?? 100;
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
									class={`pill ${d < 34 ? "block" : d < 100 ? "warn" : "met"}`}
								>
									{pct(d)}
								</span>
							</li>
						);
					})}
				</ul>
				<p class="muted">
					{showReveal
						? "Dashed links summarise links between hidden children. Reveal expands only the nodes on the path."
						: "Doability is the share of work not blocked, averaged over children."}
				</p>
			</div>
		</>
	);
}

function NodeDetails({ id }: { id: string }) {
	const { ws, idx, ev } = useDerived();
	const expanded = useStore((s) => s.expanded);
	const node = ws.nodes[id];
	if (!node) return null;
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const option = statusOption(ws, node);
	const kids = childrenOf(idx, id);
	const out = Object.values(ws.links).filter((l) => l.from === id);
	const into = Object.values(ws.links).filter((l) => l.to === id);
	const LinkRow = ({
		link,
		other,
	}: {
		link: RequiresLink;
		other: string;
	}) => {
		const state = ev.links.get(link.id) ?? "unknown";
		return (
			<li>
				<button
					type="button"
					class="list-btn"
					onClick={() =>
						select({ kind: "links", linkIds: [link.id] })
					}
				>
					{name(ws, other)}
					{link.needs && <small>{link.needs}</small>}
				</button>
				<StatePill state={state} />
			</li>
		);
	};
	return (
		<>
			<div class="panel-head">
				<div>
					<div class="kicker">
						{type ? (
							<span class="chip">{type.name}</span>
						) : (
							"Base node"
						)}
						{ancestors(ws, id).length > 0 && (
							<span>
								{" "}
								in{" "}
								{ancestors(ws, id)
									.map((a) => name(ws, a))
									.join(" › ")}
							</span>
						)}
					</div>
					<h2>{node.name || "Untitled"}</h2>
				</div>
				<Close />
			</div>
			<div class="panel-body">
				{node.description && <p class="desc">{node.description}</p>}
				<div class="facts">
					{option && (
						<span class={`pill ${meaningClass(option.meaning)}`}>
							{option.label}
						</span>
					)}
					{ev.blocked.has(id) && <StatePill state="blocked" />}
					<span class="pill">
						{pct(ev.doability.get(id) ?? 100)} doable
					</span>
				</div>
				{type && type.properties.length > 0 && (
					<dl class="props wide">
						{type.properties.map((p) => (
							<Fragment key={p.id}>
								<dt>{p.name}</dt>
								<dd>
									{formatValue(p, node.values[p.id]) || (
										<span class="muted">—</span>
									)}
								</dd>
							</Fragment>
						))}
					</dl>
				)}
				<h3>Requires ({out.length})</h3>
				{out.length ? (
					<ul class="list">
						{out.map((l) => (
							<LinkRow key={l.id} link={l} other={l.to} />
						))}
					</ul>
				) : (
					<p class="muted">Nothing.</p>
				)}
				<h3>Required by ({into.length})</h3>
				{into.length ? (
					<ul class="list">
						{into.map((l) => (
							<LinkRow key={l.id} link={l} other={l.from} />
						))}
					</ul>
				) : (
					<p class="muted">Nothing.</p>
				)}
				{kids.length > 0 && (
					<>
						<h3>Children ({kids.length})</h3>
						<div class="row">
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
						</div>
					</>
				)}
			</div>
		</>
	);
}

export function Inspector() {
	const selection = useStore((s) => s.selection);
	return (
		<aside class="panel" aria-label="Details">
			{selection?.kind === "node" && <NodeDetails id={selection.id} />}
			{selection?.kind === "links" && (
				<LinkPaths linkIds={selection.linkIds} />
			)}
			{!selection && (
				<>
					<div class="panel-head">
						<div>
							<h2>Details</h2>
						</div>
						<Close />
					</div>
					<div class="panel-body">
						<p class="muted">
							Select a node or a link to see its details. Select a
							dashed link to see the exact dependency path behind
							it.
						</p>
					</div>
				</>
			)}
		</aside>
	);
}
