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

/** Workability, if the graph shows it: only for nodes that depend on one with a status. */
function shownWorkability(
	ev: ReturnType<typeof derive>["ev"],
	id: string,
): number | undefined {
	return ev.tracked.has(id) ? ev.workability.get(id) : undefined;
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
	const { idx, ev } = derive(ws);
	const meters =
		Number(ev.completion.has(id)) +
		Number(shownWorkability(ev, id) !== undefined || ev.blocked.has(id));
	// The expand button needs a row even when there is nothing to measure.
	const footRows = Math.max(meters, childrenOf(idx, id).length ? 1 : 0);
	return {
		width: CARD_WIDTH,
		height:
			96 +
			(footRows - 1) * 24 +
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

const SANS = '"Geist", system-ui, sans-serif';
/** Longest a parent's name gets in front of a child's, matching .bar-path's CSS. */
const PATH_MAX = 150;

/** Width a node's header bar needs, matching .bar-head's CSS. */
export function headerWidth(ws: Workspace, id: string): number {
	const node = ws.nodes[id];
	if (!node) return 0;
	const { idx, ev } = derive(ws);
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const option = statusOption(ws, node);
	const parent = node.parentId ? ws.nodes[node.parentId] : undefined;
	// Padding, the expand button and the info button.
	const parts = [
		28,
		34 + String(childrenOf(idx, id).length).length * 8,
		22,
		textWidth(node.name || "Untitled", `600 14.5px ${SANS}`),
	];
	if (parent)
		parts.push(
			Math.min(PATH_MAX, textWidth(parent.name, `500 14.5px ${SANS}`)) +
				10,
		);
	if (type)
		parts.push(
			textWidth(type.name, '500 12px "Geist Mono", monospace') + 14,
		);
	if (option)
		parts.push(
			textWidth(
				option.label + openSuffix(ev.unfinished.get(id)?.length),
				`500 12.5px ${SANS}`,
			) + 34,
		);
	if (Object.keys(nodeIssues(ws, node)).length) parts.push(36);
	if (ev.blocked.has(id)) parts.push(72);
	if (ev.completion.has(id)) parts.push(76);
	if (shownWorkability(ev, id) !== undefined) parts.push(104);
	return Math.ceil(parts.reduce((sum, w) => sum + w + 8, 4));
}

const CELL_MIN = 260;
const CELL_MAX = 380;
/** Left and right padding of a cell, with some slack for rounding. */
const CELL_PADDING = 40;

function cellNameWidth(node: GraphNode): number {
	return textWidth(node.name || "Untitled", `600 13.5px ${SANS}`);
}

/** Always-shown values, less those already in the name, as in "GET /path". */
function cellRowsOf(ws: Workspace, node: GraphNode): [string, string][] {
	return cardProps(ws, node).rows.filter(([, v]) => !node.name.includes(v));
}

/** Width a cell needs for its name to fit on one line, within reason. */
export function cellWidth(ws: Workspace, id: string): number {
	const node = ws.nodes[id];
	if (!node) return CELL_MIN;
	const width = Math.ceil(cellNameWidth(node)) + CELL_PADDING;
	return Math.min(CELL_MAX, Math.max(CELL_MIN, width));
}

/** Height of a cell at a width, matching .cell's CSS. */
export function cellHeight(ws: Workspace, id: string, width: number): number {
	const node = ws.nodes[id];
	if (!node) return 0;
	const { ev } = derive(ws);
	const lines = cellNameWidth(node) + CELL_PADDING > width ? 2 : 1;
	const rows = cellRowsOf(ws, node).length;
	const last =
		node.description || (statusOption(ws, node) && hasMeters(ev, id));
	return 45 + lines * 18 + (last ? 21 : 0) + (rows ? 4 + rows * 18 : 0);
}

function hasMeters(ev: ReturnType<typeof derive>["ev"], id: string): boolean {
	return (
		ev.blocked.has(id) ||
		ev.completion.has(id) ||
		shownWorkability(ev, id) !== undefined
	);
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
	const workable = shownWorkability(ev, id);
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

/** Where the layout put a node inside an open one. */
export type PlaceData = Pick<
	Box,
	"open" | "fit" | "right" | "depth" | "corner"
> &
	Record<string, unknown>;

/** Shades run out after this many levels; the parent's name still tells. */
const MAX_SHADE = 3;

function placeClass({ corner, depth = 0 }: PlaceData, up = 0): string {
	const shade = Math.min(MAX_SHADE, Math.max(0, depth - up));
	return `shade-${shade}${corner ? ` corner-${corner}` : ""}`;
}

function BlockedTag() {
	return (
		<span class="blk-tag">
			<Icon name="blocked" />
			Blocked
		</span>
	);
}

/** Lets a long path wrap after its slashes. */
function breakable(name: string) {
	return name.split(/(?<=\/)/).map((part, i) => (
		<Fragment key={i}>
			{i > 0 && <wbr />}
			{part}
		</Fragment>
	));
}

/** A child with no children of its own: a card that shares its borders. */
export function CellNode({ id, data }: NodeProps) {
	const { ws, ev } = useDerived();
	const node = ws.nodes[id];
	if (!node) return null;
	const place = data as PlaceData;
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const rows = cellRowsOf(ws, node);
	const blocked = ev.blocked.has(id);
	const workable = shownWorkability(ev, id);
	const done = ev.completion.get(id);
	const status = statusOption(ws, node);
	const bad = Object.keys(nodeIssues(ws, node)).length;
	return (
		<div
			class={`cell ${place.right ? "right" : "rail"} ${placeClass(place, 1)}${blocked ? " blk" : ""}`}
			{...peekHandlers(id)}
		>
			<Handles />
			<div class="card-head">
				{type && <span class="chip">{type.name}</span>}
				<PeekButton id={id} name={node.name} />
				<span class="grow" />
				<BadTag count={bad} />
				{status ? (
					<StatusPill
						ws={ws}
						node={node}
						open={ev.unfinished.get(id)}
					/>
				) : (
					<>
						{blocked && <BlockedTag />}
						{workable !== undefined && (
							<span class="cell-meter">
								{!blocked && "Workable"}
								<Bar value={workable} />
								<Pct value={workable} what="workable" />
							</span>
						)}
					</>
				)}
			</div>
			<b class="cell-name">{breakable(node.name || "Untitled")}</b>
			{(node.description || (status && hasMeters(ev, id))) && (
				<div class="cell-line">
					<span class="cell-desc">{node.description}</span>
					{status && (
						<>
							{blocked && <BlockedTag />}
							{done !== undefined && (
								<Pct value={done} what="done" word />
							)}
							{workable !== undefined && (
								<Pct value={workable} what="workable" word />
							)}
						</>
					)}
				</div>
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
		</div>
	);
}

/** An open node, or a closed one inside it that has children: its header bar. */
export function BarNode({ id, data, height }: NodeProps) {
	const { ws, idx, ev } = useDerived();
	const node = ws.nodes[id];
	if (!node) return null;
	const place = data as PlaceData;
	const open = !!place.open;
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const parent = node.parentId ? ws.nodes[node.parentId] : undefined;
	const kids = childrenOf(idx, id).length;
	const workable = shownWorkability(ev, id);
	const done = ev.completion.get(id);
	const blocked = ev.blocked.has(id);
	const bad = Object.keys(nodeIssues(ws, node)).length;
	return (
		<div
			class={`group ${place.fit ? "inside" : "alone"} ${placeClass(place)}${open ? " is-open" : ""}${blocked ? " blk" : ""}`}
			style={{ "--height": `${height ?? 0}px` }}
			{...(open ? {} : peekHandlers(id))}
		>
			<Handles />
			<div class="bar-head rail">
				<button
					type="button"
					class="exp nodrag"
					aria-label={
						open
							? `Collapse ${node.name}`
							: `Expand ${node.name}, ${children(kids)}`
					}
					aria-expanded={open}
					onClick={(e) => {
						e.stopPropagation();
						toggleExpand(id);
					}}
				>
					<Icon name={open ? "down" : "right"} />
					{!open && kids}
				</button>
				{type && <span class="chip">{type.name}</span>}
				{parent && (
					<span class="bar-path" title={`Part of ${parent.name}`}>
						<span>{parent.name || "Untitled"}</span>
						{" ›"}
					</span>
				)}
				<b>{node.name || "Untitled"}</b>
				<PeekButton id={id} name={node.name} />
				<span class="grow" />
				<StatusPill ws={ws} node={node} open={ev.unfinished.get(id)} />
				<BadTag count={bad} />
				{blocked && <BlockedTag />}
				{done !== undefined && <Pct value={done} what="done" word />}
				{workable !== undefined && (
					<Pct value={workable} what="workable" word />
				)}
			</div>
		</div>
	);
}
