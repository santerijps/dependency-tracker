import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Fragment } from "preact";
import { childrenOf } from "../model/graph";
import { statusOption } from "../model/status";
import type { GraphNode, NodeType, Workspace } from "../model/types";
import { nodeIssues } from "../model/schema";
import {
	derive,
	getState,
	showPeek,
	toggleExpand,
	useDerived,
	useStore,
} from "../state/store";
import { children, formatValue, meaningClass, pct } from "./format";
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
	const { ev } = derive(ws);
	const meters =
		Number(ev.completion.has(id)) +
		Number(ev.workability.has(id) || ev.blocked.has(id));
	return {
		width: CARD_WIDTH,
		height:
			96 +
			(meters - 1) * 24 +
			(lines ? 4 + lines * 17 : 0) +
			(rows.length ? 4 + rows.length * 18 : 0),
	};
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Text width in px, measured with the font the header uses. */
function textWidth(text: string, font: string): number {
	if (measureCtx === undefined)
		measureCtx = document.createElement("canvas").getContext("2d");
	if (!measureCtx) return text.length * 8.5;
	measureCtx.font = font;
	return measureCtx.measureText(text).width;
}

/** Width an expanded node's header needs, matching .group-head's CSS. */
export function groupHeaderWidth(
	ws: Workspace,
	id: string,
	open?: number,
): number {
	const node = ws.nodes[id];
	if (!node) return 0;
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const option = statusOption(ws, node);
	const sans = '"Geist", system-ui, sans-serif';
	const { ev } = derive(ws);
	let w = 20 + 28 + 24; // padding, collapse button, info
	let items = 3;
	if (ev.workability.has(id)) {
		w += 104; // "75% workable"
		items++;
	}
	if (ev.completion.has(id)) {
		w += 76; // "40% done"
		items++;
	}
	w += textWidth(node.name || "Untitled", `600 14.5px ${sans}`);
	if (type) {
		w += textWidth(type.name, '500 12px "Geist Mono", monospace') + 14;
		items++;
	}
	if (option) {
		w +=
			textWidth(option.label + openSuffix(open), `500 12.5px ${sans}`) +
			34;
		items++;
	}
	if (Object.keys(nodeIssues(ws, node)).length) {
		w += 36;
		items++;
	}
	return w + items * 8 + 4;
}

/** Shown after the status when a node marked done still has unfinished children. */
export function openSuffix(open: number | undefined): string {
	return open ? ` · ${open} open` : "";
}

export function StatusPill({
	ws,
	node,
	open,
}: {
	ws: Workspace;
	node: GraphNode;
	/** Unfinished children of a node marked done: it counts as partly done. */
	open?: string[];
}) {
	const option = statusOption(ws, node);
	if (!option) return null;
	const cls = open?.length ? "warn" : meaningClass(option.meaning);
	return (
		<span
			class={`pill ${cls}`}
			title={
				open?.length
					? `Marked ${option.label}, but ${children(open.length)} ${open.length === 1 ? "isn’t" : "aren’t"} done yet, so it counts as partly done`
					: undefined
			}
		>
			{cls === "met" && <Icon name="ok" />}
			{cls === "warn" && <Icon name="warn" />}
			{option.label}
			{openSuffix(open?.length)}
		</span>
	);
}

function Bar({ value, done }: { value: number; done?: boolean }) {
	return (
		<span
			class={`bar ${done ? "done" : value < 34 ? "lo" : value < 67 ? "mid" : ""}`}
			aria-hidden="true"
		>
			<i style={{ width: `${value}%` }} />
		</span>
	);
}

const PCT_TITLE = {
	done: (v: number) =>
		`${pct(v)} done: how complete this is, from its status or its children’s.`,
	workable: (v: number) =>
		`${pct(v)} workable: the share of the remaining work that nothing blocks right now. Work that’s already done doesn’t count.`,
};

/** A percentage, optionally followed by what it measures ("40% done"). */
function Pct({
	value,
	what,
	word,
}: {
	value: number;
	what: "done" | "workable";
	/** Write the measure after the number, where there is no row label. */
	word?: boolean;
}) {
	return (
		<span class="pct" title={PCT_TITLE[what](value)}>
			{pct(value)}
			{word && <small> {what}</small>}
		</span>
	);
}

let peekTimer: ReturnType<typeof setTimeout> | undefined;

/** Hover (mouse only) opens the quick peek after a short pause. */
function peekHandlers(id: string) {
	return {
		onPointerEnter: (e: PointerEvent) => {
			if (e.pointerType !== "mouse" || e.buttons) return;
			const el = e.currentTarget as HTMLElement;
			clearTimeout(peekTimer);
			peekTimer = setTimeout(() => {
				if (getState().peek?.pinned) return;
				showPeek({
					id,
					rect: el.getBoundingClientRect(),
					pinned: false,
				});
			}, 450);
		},
		onPointerLeave: () => {
			clearTimeout(peekTimer);
			const peek = getState().peek;
			if (peek && !peek.pinned && peek.id === id) showPeek(null);
		},
		onPointerDown: () => {
			clearTimeout(peekTimer);
			const peek = getState().peek;
			if (peek && !peek.pinned) showPeek(null);
		},
	};
}

/** Tap or click target for the quick peek; always visible on touch screens. */
function PeekButton({ id, name }: { id: string; name: string }) {
	const open = useStore((s) => s.peek?.id === id && s.peek.pinned);
	return (
		<button
			type="button"
			class={`info nodrag${open ? " on" : ""}`}
			aria-label={`All properties of ${name || "Untitled"}`}
			aria-expanded={open}
			title="All properties"
			onClick={(e) => {
				e.stopPropagation();
				clearTimeout(peekTimer);
				const card = (e.currentTarget as HTMLElement).closest(
					".react-flow__node",
				);
				showPeek(
					open || !card
						? null
						: {
								id,
								rect: card.getBoundingClientRect(),
								pinned: true,
							},
				);
			}}
		>
			<Icon name="info" />
		</button>
	);
}

function BadTag({ count }: { count: number }) {
	if (!count) return null;
	return (
		<span
			class="bad-tag"
			title={`${count} ${count === 1 ? "value doesn’t" : "values don’t"} fit the type`}
		>
			<Icon name="warn" />
			{count}
			<span class="sr">
				{count === 1 ? " invalid value" : " invalid values"}
			</span>
		</span>
	);
}

function Handles() {
	return (
		<>
			<Handle type="target" position={Position.Left} />
			<Handle
				type="source"
				position={Position.Right}
				title="Drag to a node this one requires"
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
	const workable = ev.workability.get(id);
	const done = ev.completion.get(id);
	const twoRows = done !== undefined && (blocked || workable !== undefined);
	const bad = Object.keys(nodeIssues(ws, node)).length;
	return (
		<div class={`card${blocked ? " blk" : ""}`} {...peekHandlers(id)}>
			<Handles />
			<div class="card-head">
				{type && <span class="chip">{type.name}</span>}
				<span class="grow" />
				<StatusPill ws={ws} node={node} open={ev.unfinished.get(id)} />
				<BadTag count={bad} />
				<PeekButton id={id} name={node.name} />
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
				{done !== undefined && (
					<>
						<span class="meter-l">Done</span>
						<Bar value={done} done />
						<Pct value={done} what="done" />
					</>
				)}
				{blocked ? (
					<span class="blk-tag meter-l">
						<Icon name="blocked" />
						Blocked
					</span>
				) : (
					workable !== undefined && (
						<span class="meter-l">Workable</span>
					)
				)}
				{workable !== undefined && (
					<>
						<Bar value={workable} />
						<Pct value={workable} what="workable" />
					</>
				)}
				{kids > 0 && (
					<button
						type="button"
						class={`exp nodrag${twoRows ? " two" : ""}`}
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
	const workable = ev.workability.get(id);
	const done = ev.completion.get(id);
	const blocked = ev.blocked.has(id);
	const bad = Object.keys(nodeIssues(ws, node)).length;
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
				<StatusPill ws={ws} node={node} open={ev.unfinished.get(id)} />
				<BadTag count={bad} />
				{blocked && (
					<span class="blk-tag">
						<Icon name="blocked" />
						Blocked
					</span>
				)}
				{done !== undefined && <Pct value={done} what="done" word />}
				{workable !== undefined && (
					<Pct value={workable} what="workable" word />
				)}
				<PeekButton id={id} name={node.name} />
			</div>
		</div>
	);
}
