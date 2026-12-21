import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Fragment } from "preact";
import { childrenOf } from "../model/graph";
import { statusOption } from "../model/status";
import type { GraphNode, NodeType, Workspace } from "../model/types";
import { toggleExpand, useDerived } from "../state/store";
import { formatValue, meaningClass, pct } from "./format";
import { Icon } from "./icons";

export const CARD_WIDTH = 248;
const DESC_CHARS_PER_LINE = 34;

function cardProps(
	ws: Workspace,
	node: GraphNode,
): { type?: NodeType; rows: [string, string][] } {
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const rows: [string, string][] = [];
	for (const prop of type?.properties ?? []) {
		if (!prop.alwaysShow || prop.id === type?.statusPropertyId) continue;
		const text = formatValue(prop, node.values[prop.id]);
		if (text) rows.push([prop.name, text]);
	}
	return { type, rows };
}

function descLines(description: string): number {
	return description
		? Math.min(2, Math.ceil(description.length / DESC_CHARS_PER_LINE))
		: 0;
}

/** Card size, matching the card's CSS so layout can run before anything is drawn. */
export function cardSize(
	ws: Workspace,
	id: string,
): { width: number; height: number } {
	const node = ws.nodes[id];
	if (!node) return { width: CARD_WIDTH, height: 96 };
	const lines = descLines(node.description);
	const { rows } = cardProps(ws, node);
	return {
		width: CARD_WIDTH,
		height:
			96 +
			(lines ? 4 + lines * 17 : 0) +
			(rows.length ? 4 + rows.length * 18 : 0),
	};
}

function StatusPill({ ws, node }: { ws: Workspace; node: GraphNode }) {
	const option = statusOption(ws, node);
	if (!option) return null;
	const cls = meaningClass(option.meaning);
	return (
		<span class={`pill ${cls}`}>
			{cls === "met" && <Icon name="ok" />}
			{cls === "warn" && <Icon name="warn" />}
			{option.label}
		</span>
	);
}

function Bar({ value }: { value: number }) {
	return (
		<span
			class={`bar ${value < 34 ? "lo" : value < 67 ? "mid" : ""}`}
			aria-hidden="true"
		>
			<i style={{ width: `${value}%` }} />
		</span>
	);
}

function Handles() {
	return (
		<>
			<Handle
				type="target"
				position={Position.Left}
				isConnectable={false}
			/>
			<Handle
				type="source"
				position={Position.Right}
				isConnectable={false}
			/>
		</>
	);
}

export function CardNode({ id }: NodeProps) {
	const { ws, idx, ev } = useDerived();
	const node = ws.nodes[id];
	if (!node) return null;
	const { type, rows } = cardProps(ws, node);
	const kids = childrenOf(idx, id).length;
	const blocked = ev.blocked.has(id);
	const doable = ev.doability.get(id) ?? 100;
	return (
		<div class={`card${blocked ? " blk" : ""}`}>
			<Handles />
			<div class="card-head">
				{type && <span class="chip">{type.name}</span>}
				<StatusPill ws={ws} node={node} />
			</div>
			<b class="card-name">{node.name || "Untitled"}</b>
			{node.description && (
				<p
					class="card-desc"
					style={{ WebkitLineClamp: descLines(node.description) }}
				>
					{node.description}
				</p>
			)}
			{rows.length > 0 && (
				<dl class="props">
					{rows.map(([k, v]) => (
						<Fragment key={k}>
							<dt>{k}</dt>
							<dd>{v}</dd>
						</Fragment>
					))}
				</dl>
			)}
			<div class="card-foot">
				{blocked && (
					<span class="blk-tag">
						<Icon name="blocked" />
						Blocked
					</span>
				)}
				<Bar value={doable} />
				<span class="pct" aria-label={`${pct(doable)} doable`}>
					{pct(doable)}
				</span>
				{kids > 0 && (
					<button
						type="button"
						class="exp nodrag"
						aria-label={`Expand ${node.name}, ${kids} children`}
						aria-expanded="false"
						onClick={(e) => {
							e.stopPropagation();
							toggleExpand(id);
						}}
					>
						<Icon name="right" />
						{kids}
					</button>
				)}
			</div>
		</div>
	);
}

export function GroupNode({ id }: NodeProps) {
	const { ws, ev } = useDerived();
	const node = ws.nodes[id];
	if (!node) return null;
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const doable = ev.doability.get(id) ?? 100;
	const blocked = ev.blocked.has(id);
	return (
		<div class={`group${blocked ? " blk" : ""}`}>
			<Handles />
			<div class="group-head">
				<button
					type="button"
					class="exp nodrag"
					aria-label={`Collapse ${node.name}`}
					aria-expanded="true"
					onClick={(e) => {
						e.stopPropagation();
						toggleExpand(id);
					}}
				>
					<Icon name="down" />
				</button>
				{type && <span class="chip">{type.name}</span>}
				<b>{node.name || "Untitled"}</b>
				<StatusPill ws={ws} node={node} />
				{blocked && (
					<span class="blk-tag">
						<Icon name="blocked" />
						Blocked
					</span>
				)}
				<span class="pct">{pct(doable)}</span>
			</div>
		</div>
	);
}
