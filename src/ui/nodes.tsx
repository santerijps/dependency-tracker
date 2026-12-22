import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Fragment } from "preact";
import type { Box } from "../layout/layout";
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

const ROW_MIN = 320;
const ROW_MAX = 640;
/** Indent per level inside an open node, matching --indent in the CSS. */
const ROW_INDENT = 16;

/** What a row's second line says: type, description and always-shown values. */
function rowDetail(ws: Workspace, node: GraphNode): string {
	const { type, rows } = cardProps(ws, node);
	return [
		type?.name,
		node.description,
		// An imported endpoint is named after its method and path: don't repeat them.
		...rows
			.filter(([, v]) => !node.name.includes(v))
			.map(([k, v]) => `${k}: ${v}`),
	]
		.filter(Boolean)
		.join(" · ");
}

/** Width a row (or an open node's header) needs, matching .node-row in the CSS. */
export function rowWidth(ws: Workspace, id: string, depth: number): number {
	const node = ws.nodes[id];
	if (!node) return ROW_MIN;
	const { idx, ev } = derive(ws);
	const sans = '"Geist", system-ui, sans-serif';
	const option = statusOption(ws, node);
	let top = textWidth(node.name || "Untitled", `600 14px ${sans}`) + 8 + 22;
	if (childrenOf(idx, id).length) top += 34;
	if (option)
		top +=
			textWidth(
				option.label + openSuffix(ev.unfinished.get(id)?.length),
				`500 12.5px ${sans}`,
			) + 42;
	if (Object.keys(nodeIssues(ws, node)).length) top += 44;
	let bottom = Math.min(
		280,
		textWidth(rowDetail(ws, node), `400 12.5px ${sans}`),
	);
	if (ev.blocked.has(id)) bottom += 84;
	if (ev.completion.has(id)) bottom += 84;
	if (ev.workability.has(id)) bottom += 112;
	// Padding, the expand button's column and the indent.
	const width = 24 + 28 + depth * ROW_INDENT + Math.max(top, bottom);
	// In steps, so that typing a name doesn't move the canvas at every letter.
	return Math.min(ROW_MAX, Math.max(ROW_MIN, Math.ceil(width / 20) * 20));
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

/** Where the layout put a row: how deep, and whether its children are shown. */
export interface RowData extends Record<string, unknown> {
	open: Box["open"];
	row: boolean;
	depth: number;
}

/**
 * A child listed inside an open node, or an open node itself with its header.
 * Both share one row, so a node stays put when it opens and closes.
 */
export function RowNode({ id, data, height }: NodeProps) {
	const { ws, idx, ev } = useDerived();
	const node = ws.nodes[id];
	if (!node) return null;
	const { open, row, depth } = data as RowData;
	const kids = childrenOf(idx, id).length;
	const workable = ev.workability.get(id);
	const done = ev.completion.get(id);
	const blocked = ev.blocked.has(id);
	const bad = Object.keys(nodeIssues(ws, node)).length;
	const detail = rowDetail(ws, node);
	const cls = [
		row ? "in-list" : "group",
		open && "is-open",
		open === "flow" && "flow",
		blocked && "blk",
	].filter(Boolean);
	return (
		<div
			class={cls.join(" ")}
			style={{ "--depth": depth, "--height": `${height ?? 0}px` }}
			{...(open ? {} : peekHandlers(id))}
		>
			<Handles />
			<div class="node-row">
				{kids > 0 && (
					<button
						type="button"
						class="exp nodrag"
						aria-label={
							open
								? `Collapse ${node.name}`
								: `Expand ${node.name}, ${children(kids)}`
						}
						aria-expanded={!!open}
						onClick={(e) => {
							e.stopPropagation();
							toggleExpand(id);
						}}
					>
						<Icon name={open ? "down" : "right"} />
					</button>
				)}
				<div class="row-line">
					<b title={node.name}>{node.name || "Untitled"}</b>
					{kids > 0 && (
						<span class="row-kids" title={children(kids)}>
							{kids}
						</span>
					)}
					<PeekButton id={id} name={node.name} />
					<span class="grow" />
					<StatusPill
						ws={ws}
						node={node}
						open={ev.unfinished.get(id)}
					/>
					<BadTag count={bad} />
				</div>
				<div class="row-line sub">
					<span class="row-detail">{detail}</span>
					{blocked && (
						<span class="blk-tag">
							<Icon name="blocked" />
							Blocked
						</span>
					)}
					{done !== undefined && (
						<Pct value={done} what="done" word />
					)}
					{workable !== undefined && (
						<Pct value={workable} what="workable" word />
					)}
				</div>
			</div>
		</div>
	);
}
