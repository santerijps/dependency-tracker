import { useState } from "preact/hooks";
import { updateLink } from "../model/edit";
import {
	around,
	type GraphIndex,
	inside,
	isRough,
	kidsOf,
	wayTo,
} from "../model/graph";
import { circleText, effects, wording } from "../model/relationships";
import { matchingClauses, PROGRESS_LABEL } from "../model/rules";
import {
	type Evaluation,
	PROGRESS_OF,
	statusOption,
	worst,
} from "../model/status";
import type { Link, Workspace } from "../model/types";
import {
	commit,
	getState,
	rememberRelationship,
	removeLink,
	reveal,
	select,
	showOnly,
	useMap,
	whyNot,
	zoomTo,
} from "../state/store";
import { pct, plural, STATE_LABEL, stateClass } from "./format";
import { Icon, STATE_ICON } from "./icons";
import { Close, LongList, name, pathLabel, StatePill } from "./panelParts";
import { propsOfNode, RulesEditor } from "./RulesEditor";

/** Why a link that can block is in its state, in words. */
function reason(ws: Workspace, ev: Evaluation, link: Link): string {
	const rel = ws.relationships[link.relationshipId];
	const decided = ev.decided.get(link.id);
	const to = name(ws, link.to);
	if (decided?.by === "circle") {
		const circle = circleAround(ws, ev, link);
		return `It is part of a circle of links that wait for each other${circle ? `: ${circle}` : ""}.`;
	}
	const progress = ev.progress.get(link.to) ?? "unknown";
	if (decided && "hit" in decided) {
		const own = decided.by === "link";
		const of = own ? "" : ` of “${wording(rel)}”`;
		const rule = (own ? link : rel)?.rules?.[decided.hit];
		if (!rule)
			return `No rule${of} matched, so what is set for otherwise decides.`;
		const why = matchingClauses(
			ws,
			{
				link: { from: link.from, to: link.to, anyType: !own },
				progress: PROGRESS_OF[progress],
			},
			rule.when,
		);
		return `Rule ${decided.hit + 1}${of} matched${why.length ? `: ${why.join(", and ")}` : ""}.`;
	}
	const noMatch =
		link.rules?.length || rel?.rules?.length ? "No rule matched. " : "";
	const target = ws.nodes[link.to];
	const option = target && statusOption(ws, target);
	const open = ev.unfinished.get(link.to);
	if (option?.meaning && open?.length)
		return `${noMatch}${to} is marked ${option.label}, but ${open.length} of what counts towards it ${open.length === 1 ? "isn’t" : "aren’t"} done yet, so it counts as in progress.`;
	if (option?.meaning) {
		const counts = PROGRESS_LABEL[option.meaning];
		return option.label.trim().toLowerCase() === counts
			? `${noMatch}${to} is ${option.label}.`
			: `${noMatch}${to} is ${option.label}, which counts as ${counts}.`;
	}
	if (progress === "unknown")
		return `${noMatch}${to} has no status, so this can’t be checked.`;
	return `${noMatch}Based on what counts towards the progress of ${to}.`;
}

/** The circle that the link is in, through other links that are in one. */
function circleAround(
	ws: Workspace,
	ev: Evaluation,
	link: Link,
): string | undefined {
	const came = new Map<string, string | undefined>([[link.to, undefined]]);
	for (const at of came.keys())
		for (const id of ev.cyclic) {
			const l = ws.links[id];
			if (l?.from === at && !came.has(l.to)) came.set(l.to, at);
		}
	if (!came.has(link.from)) return undefined;
	const back: string[] = [];
	for (let id = came.get(link.from); id; id = came.get(id)) back.unshift(id);
	return circleText(ws, [link.from, ...back]);
}

function Crumbs({
	ws,
	idx,
	id,
}: {
	ws: Workspace;
	idx: GraphIndex;
	id: string;
}) {
	return (
		<span class="crumb">
			{wayTo(idx, id).map((a) => (
				<span key={a}>
					{name(ws, a)}
					<span class="sep" aria-hidden="true">
						{" › "}
					</span>
				</span>
			))}
			<button
				type="button"
				class="crumb-btn"
				onClick={() => select({ kind: "node", id })}
			>
				{name(ws, id)}
			</button>
		</span>
	);
}

/** Pick a node from `ids`, labelled by full path. */
function NodeSelect(props: {
	id: string;
	label: string;
	value: string;
	ids: Iterable<string>;
	onChange: (value: string) => void;
}) {
	const { ws, idx } = useMap();
	const options = [...props.ids]
		.map((i) => [i, pathLabel(ws, idx, i)] as const)
		.sort((a, b) => a[1].localeCompare(b[1]));
	return (
		<label class="field" for={props.id}>
			<span>{props.label}</span>
			<select
				id={props.id}
				class="input"
				value={props.value}
				onChange={(e) => props.onChange(e.currentTarget.value)}
			>
				{options.map(([i, text]) => (
					<option key={i} value={i}>
						{text}
					</option>
				))}
			</select>
		</label>
	);
}

function RelationshipField({ ws, link }: { ws: Workspace; link: Link }) {
	const [refused, setRefused] = useState<string>();
	const rel = ws.relationships[link.relationshipId];
	const change = (patch: Partial<Link>) => {
		const why = whyNot(ws, link, patch);
		setRefused(why);
		if (!why) commit(updateLink(ws, link.id, patch));
	};
	const options = Object.values(ws.relationships).map((r) => ({
		r,
		why:
			r.id === link.relationshipId
				? undefined
				: whyNot(ws, link, { relationshipId: r.id }),
	}));
	const reasons = options.filter((o) => o.why);
	return (
		<div class="field">
			<label class="field-label" for="link-rel">
				Relationship
			</label>
			<span class="input-row">
				<select
					id="link-rel"
					class="input"
					value={link.relationshipId}
					onChange={(e) => {
						const relationshipId = e.currentTarget.value;
						change({ relationshipId });
						rememberRelationship(relationshipId);
					}}
				>
					{options.map(({ r, why }) => (
						<option key={r.id} value={r.id} disabled={!!why}>
							{wording(r)}
						</option>
					))}
				</select>
				{!rel?.bothWays && (
					<button
						type="button"
						class="btn o"
						title={`Make it “${name(ws, link.to)} ${wording(rel)} ${name(ws, link.from)}”`}
						onClick={() => change({ from: link.to, to: link.from })}
					>
						<Icon name="swap" />
						Turn around
					</button>
				)}
			</span>
			{refused && (
				<span class="err-t" role="alert">
					<Icon name="warn" />
					{refused}
				</span>
			)}
			{reasons.length > 0 && (
				<details class="why-not">
					<summary>
						{plural(reasons.length, "relationship")} can’t be used
						here
					</summary>
					<ul>
						{reasons.map(({ r, why }) => (
							<li key={r.id}>
								<b>{wording(r)}</b>: {why}
							</li>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

function LinkEditor({ link }: { link: Link }) {
	const { ws, idx, ev } = useMap();
	const [refining, setRefining] = useState(false);
	const rel = ws.relationships[link.relationshipId];
	// What contains something is meant to be linked as a whole.
	const canRefine = !rel?.hides && isRough(idx, link);
	const rough = canRefine && !link.roughAccepted && rel?.blocks;
	const fromKids = kidsOf(idx, link.from).length;
	const toKids = kidsOf(idx, link.to).length;
	const [roughId, roughKids] =
		fromKids > 0 ? [link.from, fromKids] : [link.to, toKids];
	const change = (patch: Partial<Link>) =>
		commit(updateLink(getState().ws, link.id, patch));
	const decided = ev.decided.get(link.id);
	return (
		<>
			<RelationshipField ws={ws} link={link} />
			{rough && (
				<div class="state acc">
					<span class="rough-mark" aria-hidden="true">
						≈
					</span>
					<div>
						<b>Rough link.</b> {name(ws, roughId)} contains{" "}
						{plural(roughKids, "node")}. Point it at the one that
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
								onClick={() => change({ roughAccepted: true })}
							>
								Keep as is
							</button>
						</div>
					</div>
				</div>
			)}
			{canRefine && (refining || !rough) && (
				<div class="refine">
					{fromKids > 0 && (
						<NodeSelect
							id="refine-from"
							label="From, or something inside it"
							value={link.from}
							ids={inside(idx, link.from)}
							onChange={(from) => change({ from })}
						/>
					)}
					{toKids > 0 && (
						<NodeSelect
							id="refine-to"
							label="To, or something inside it"
							value={link.to}
							ids={inside(idx, link.to)}
							onChange={(to) => change({ to })}
						/>
					)}
				</div>
			)}
			<label class="field" for="link-note">
				<span>Note</span>
				<input
					id="link-note"
					class="input"
					value={link.note}
					placeholder={
						rel?.blocks
							? "What exactly is needed, e.g. the refunds endpoint"
							: "Anything worth knowing about it"
					}
					onInput={(e) =>
						commit(
							updateLink(getState().ws, link.id, {
								note: e.currentTarget.value,
							}),
							`note:${link.id}`,
						)
					}
				/>
			</label>
			{rel?.blocks && (
				<RulesEditor
					owner={{
						rules: link.rules,
						fallback: link.fallback,
						change: (fn, key) => {
							const now = getState().ws.links[link.id];
							if (now)
								commit(
									updateLink(getState().ws, link.id, fn(now)),
									key,
								);
						},
						to: propsOfNode(ws, link.to),
						from: propsOfNode(ws, link.from),
						on: {
							link,
							progress:
								PROGRESS_OF[
									ev.progress.get(link.to) ?? "unknown"
								],
						},
						hit: decided?.by === "link" ? decided.hit : undefined,
					}}
					empty={
						rel.rules?.length
							? `The rules of “${wording(rel)}” decide. Rules added here are used instead of those.`
							: `Without rules, the progress of ${name(ws, link.to)} decides. Add a rule to check its properties instead, such as “Prod equals Deployed”.`
					}
				/>
			)}
		</>
	);
}

/** One link and everything about it, or a list of them. */
export function LinkPanel({ linkIds }: { linkIds: string[] }) {
	const { ws, idx, ev, shown } = useMap();
	const links = linkIds
		.map((id) => ws.links[id])
		.filter((l) => l !== undefined);
	const first = links[0];
	if (!first) return null;
	const allVisible = links.every(
		(l) => shown.ids.has(l.from) && shown.ids.has(l.to),
	);
	const states = links.flatMap((l) => ev.links.get(l.id) ?? []);
	const overall = states.length ? worst(states) : undefined;
	const single = links.length === 1;
	const rel = ws.relationships[first.relationshipId];
	// Everything that waits for the links, from their first nodes up to the top.
	const effect = new Set<string>();
	for (const l of links)
		if (ev.links.has(l.id)) {
			effect.add(l.from);
			for (const id of around(idx, l.from)) effect.add(id);
		}
	const ends = [...new Set(links.flatMap((l) => [l.from, l.to]))];
	return (
		<>
			<div class="panel-head">
				<div>
					<div class="kicker">
						{single && rel ? `Link · ${effects(rel)}` : "Links"}
					</div>
					{single ? (
						<h2>
							{name(ws, first.from)}{" "}
							<span class="rel-word">{wording(rel)}</span>{" "}
							{name(ws, first.to)}
						</h2>
					) : (
						<h2>{links.length} links in this line</h2>
					)}
				</div>
				<Close />
			</div>
			<div class="panel-body">
				{overall && (
					<div class={`state ${stateClass(overall)}`}>
						<Icon name={STATE_ICON[overall]} />
						<div>
							<b>{STATE_LABEL[overall]}.</b>{" "}
							{single
								? reason(ws, ev, first)
								: `${states.filter((s) => s === "blocked").length} of ${links.length} links blocked.`}
						</div>
					</div>
				)}
				{single ? (
					<div class="path">
						<Crumbs ws={ws} idx={idx} id={first.from} />
						<span class="req">{wording(rel)}</span>
						<Crumbs ws={ws} idx={idx} id={first.to} />
					</div>
				) : (
					<LongList items={links}>
						{(l) => {
							const state = ev.links.get(l.id);
							return (
								<li key={l.id}>
									<button
										type="button"
										class="list-btn"
										onClick={() =>
											select({
												kind: "links",
												linkIds: [l.id],
											})
										}
									>
										{name(ws, l.from)}{" "}
										<span class="rel-word">
											{wording(
												ws.relationships[
													l.relationshipId
												],
											)}
										</span>{" "}
										{name(ws, l.to)}
										{l.note && <small>{l.note}</small>}
									</button>
									{state && <StatePill state={state} />}
								</li>
							);
						}}
					</LongList>
				)}
				<div class="row">
					{allVisible ? (
						<button
							type="button"
							class="btn o"
							onClick={() => zoomTo(ends)}
						>
							<Icon name="fit" />
							Zoom to {single ? "it" : "them"}
						</button>
					) : (
						<button
							type="button"
							class="btn a"
							onClick={() => reveal(linkIds)}
						>
							<Icon name="eye" />
							Show both ends
						</button>
					)}
					<button
						type="button"
						class="btn o"
						onClick={() => showOnly(ends)}
					>
						Show only {ends.length === 2 ? "these two" : "these"}
					</button>
				</div>
				{single && <LinkEditor link={first} />}
				{effect.size > 0 && (
					<>
						<h3>Waits for {single ? "this" : "these"}</h3>
						<LongList items={[...effect]}>
							{(id) => {
								const w = ev.workability.get(id);
								return (
									<li key={id}>
										<button
											type="button"
											class="list-btn"
											onClick={() =>
												select({ kind: "node", id })
											}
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
							}}
						</LongList>
					</>
				)}
				{single && (
					<div class="row danger-row">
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
