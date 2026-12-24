import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Fragment } from "preact";
import type { Box } from "../layout/layout";
import { childrenOf } from "../model/graph";
import { statusOption } from "../model/status";
import type { GraphNode, Workspace } from "../model/types";
import {
	nodeIssues,
	nodeProperties,
	nodeTypes,
	propertyLabels,
	statusType,
} from "../model/schema";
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
import { TypeChip, typeText } from "./TypeChip";

export const CARD_WIDTH = 248;

/** The always-shown properties with a value, less the status, which has a pill. */
function cardRows(ws: Workspace, node: GraphNode): [string, string][] {
	const statusId = statusType(ws, node)?.statusPropertyId;
	const labels = propertyLabels(ws, node);
	const rows: [string, string][] = [];
	for (const prop of nodeProperties(ws, node)) {
		if (!prop.alwaysShow || prop.id === statusId) continue;
		const text = formatValue(prop, node.values[prop.id]);
		if (text) rows.push([labels.get(prop.id) ?? prop.name, text]);
	}
	return rows;
}

/** Text width inside a card, with some slack for rounding. */
const CARD_TEXT = CARD_WIDTH - 30;

/** Without a type there is nothing to show above the name, so that row is left out. */
function isBare(ws: Workspace, node: GraphNode): boolean {
	return nodeTypes(ws, node).length === 0;
}

/** Room the info button takes beside the name when there is no row above it. */
const INFO_WIDTH = 28;

/** Lines a card gives its name: a long one wraps once, then gets cut off. */
function nameLines(ws: Workspace, node: GraphNode): number {
	const room = CARD_TEXT - (isBare(ws, node) ? INFO_WIDTH : 0);
	return textWidth(node.name || "Untitled", `600 15px ${SANS}`) > room
		? 2
		: 1;
}

function descLines({ description }: GraphNode): number {
	if (!description) return 0;
	return textWidth(description, `400 13px ${SANS}`) > CARD_TEXT ? 2 : 1;
}

type Ev = ReturnType<typeof derive>["ev"];

/** What the graph says about a node's requirements, in words. */
function readyText(ev: Ev, id: string): string | undefined {
	const count = ev.readiness.get(id);
	return count && `${count.met} of ${count.total} ready`;
}

function insideText(ev: Ev, id: string): string | undefined {
	const count = ev.blockedInside.get(id);
	return count ? `${count} blocked inside` : undefined;
}

/** Width that shows the type, status and flags above a name in full. */
function headWidth(ws: Workspace, node: GraphNode): number {
	const { ev } = derive(ws);
	const type = typeText(ws, node);
	const option = statusOption(ws, node);
	const parts = [22]; // the info button
	if (type)
		parts.push(textWidth(type, '500 11.5px "Geist Mono", monospace') + 14);
	if (option)
		parts.push(
			textWidth(
				option.label + openSuffix(ev.unfinished.get(node.id)?.length),
				`500 12.5px ${SANS}`,
			) + (option.meaning === "notDone" ? 18 : 36),
		);
	if (Object.keys(nodeIssues(ws, node)).length) parts.push(30);
	return parts.reduce((sum, w) => sum + w + 6, 0);
}

/** A card's status gets a row of its own when it doesn't fit beside the type. */
function statusBelow(ws: Workspace, node: GraphNode): boolean {
	return !!statusOption(ws, node) && headWidth(ws, node) > CARD_TEXT;
}

/** Card size, matching the card's CSS so layout can run before anything is drawn. */
export function cardSize(
	ws: Workspace,
	id: string,
): { width: number; height: number } {
	const node = ws.nodes[id];
	if (!node) return { width: CARD_WIDTH, height: 96 };
	const lines = descLines(node);
	const rows = cardRows(ws, node);
	const { idx, ev } = derive(ws);
	const facts =
		Number(ev.completion.has(id)) +
		Number(ev.readiness.has(id) || ev.blocked.has(id)) +
		Number(ev.blockedInside.has(id));
	// The expand button needs a row even when there is nothing to measure.
	const footRows = Math.max(facts, childrenOf(idx, id).length ? 1 : 0);
	return {
		width: CARD_WIDTH,
		height:
			(isBare(ws, node) ? 70 : 96) +
			(statusBelow(ws, node) ? 28 : 0) +
			(nameLines(ws, node) - 1) * 20 +
			// An empty foot is hidden, and the gap above it with it.
			(footRows ? (footRows - 1) * 24 : -28) +
			(lines ? 4 + lines * 17 : 0) +
			(rows.length ? 4 + rows.length * 18 : 0),
	};
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Text width in px, measured with the font the header uses. */
export function textWidth(text: string, font: string): number {
	if (measureCtx === undefined)
		measureCtx = document.createElement("canvas").getContext("2d");
	if (!measureCtx) return text.length * 8.5;
	measureCtx.font = font;
	return measureCtx.measureText(text).width;
}

export const SANS = '"Geist", system-ui, sans-serif';
/** Longest a parent's name gets in front of a child's, matching .bar-path's CSS. */
const PATH_MAX = 150;
/** What a long name asks for; it is cut off only when the header is narrower. */
const NAME_MAX = 280;
/** Longest a header's type and status get, matching .bar-head's CSS. */
const CHIP_MAX = 140;
const PILL_MAX = 220;

/** Width a node's header bar needs, matching .bar-head's CSS. */
export function headerWidth(ws: Workspace, id: string): number {
	const node = ws.nodes[id];
	if (!node) return 0;
	const { idx, ev } = derive(ws);
	const type = typeText(ws, node);
	const option = statusOption(ws, node);
	const parent = node.parentId ? ws.nodes[node.parentId] : undefined;
	// Padding, the expand button and the info button.
	const parts = [
		28,
		34 + String(childrenOf(idx, id).length).length * 8,
		22,
		Math.min(
			NAME_MAX,
			textWidth(node.name || "Untitled", `600 14.5px ${SANS}`),
		),
	];
	if (parent)
		parts.push(
			Math.min(PATH_MAX, textWidth(parent.name, `500 14.5px ${SANS}`)) +
				10,
		);
	if (type)
		parts.push(
			Math.min(
				CHIP_MAX,
				textWidth(type, '500 12px "Geist Mono", monospace') + 14,
			),
		);
	if (option)
		parts.push(
			Math.min(
				PILL_MAX,
				textWidth(
					option.label + openSuffix(ev.unfinished.get(id)?.length),
					`500 12.5px ${SANS}`,
				) + 38,
			),
		);
	if (Object.keys(nodeIssues(ws, node)).length) parts.push(36);
	if (ev.blocked.has(id)) parts.push(72);
	if (ev.completion.has(id)) parts.push(76);
	const ready = readyText(ev, id);
	if (ready) parts.push(textWidth(ready, `600 12.5px ${SANS}`));
	const inside = insideText(ev, id);
	if (inside) parts.push(textWidth(inside, `600 12.5px ${SANS}`) + 17);
	return Math.ceil(parts.reduce((sum, w) => sum + w + 8, 4));
}

const CELL_MIN = 260;
const CELL_MAX = 380;
/** Left and right padding of a cell, with some slack for rounding. */
const CELL_PADDING = 40;

function cellNameWidth(ws: Workspace, node: GraphNode): number {
	return (
		textWidth(node.name || "Untitled", `600 13.5px ${SANS}`) +
		(isBare(ws, node) ? INFO_WIDTH : 0)
	);
}

/** Always-shown values, less those already in the name, as in "GET /path". */
function cellRowsOf(ws: Workspace, node: GraphNode): [string, string][] {
	return cardRows(ws, node).filter(([, v]) => !node.name.includes(v));
}

/** Width a cell needs for its name to fit on one line, within reason. */
export function cellWidth(ws: Workspace, id: string): number {
	const node = ws.nodes[id];
	if (!node) return CELL_MIN;
	const { ev } = derive(ws);
	const ready = readyText(ev, id);
	// These stay on one line, so they always get the room they need.
	const facts =
		(ev.blocked.has(id) ? 82 : 0) +
		(ev.completion.has(id) ? 86 : 0) +
		(ready ? textWidth(ready, `600 12.5px ${SANS}`) : 0);
	const width =
		Math.max(cellNameWidth(ws, node), headWidth(ws, node), facts) +
		CELL_PADDING;
	return Math.min(CELL_MAX, Math.max(CELL_MIN, Math.ceil(width)));
}

/** Height of a cell at a width, matching .cell's CSS. */
export function cellHeight(ws: Workspace, id: string, width: number): number {
	const node = ws.nodes[id];
	if (!node) return 0;
	const { ev } = derive(ws);
	const lines = cellNameWidth(ws, node) + CELL_PADDING > width ? 2 : 1;
	const rows = cellRowsOf(ws, node).length;
	const own = hasOwnLine(ev, id);
	const under =
		Number(!!node.description || (!own && ev.completion.has(id))) +
		Number(own);
	const base = isBare(ws, node) ? 20 : 45;
	return base + lines * 18 + under * 21 + (rows ? 4 + rows * 18 : 0);
}

/** Facts about requirements get a line of their own in a cell, under its description. */
function hasOwnLine(ev: Ev, id: string): boolean {
	return ev.blocked.has(id) || ev.readiness.has(id);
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
			<span class="pill-text">{option.label}</span>
			{open?.length ? (
				<span class="pill-open">{openSuffix(open.length)}</span>
			) : null}
		</span>
	);
}

function Bar({ value }: { value: number }) {
	return (
		<span class="bar" aria-hidden="true">
			<i style={{ width: `${value}%` }} />
		</span>
	);
}

/** How complete a node is, with the word "done" where there is no row label. */
function Done({ value, word }: { value: number; word?: boolean }) {
	return (
		<span
			class="pct"
			title={`${pct(value)} done: how complete this is, from its status or its children’s.`}
		>
			{pct(value)}
			{word && <small> done</small>}
		</span>
	);
}

/** "1 of 3 ready": how many of the nodes this one requires are. */
function Ready({ ev, id }: { ev: Ev; id: string }) {
	const count = ev.readiness.get(id);
	if (!count) return null;
	return (
		<span
			class={`ready${count.met === count.total ? " all" : ""}`}
			title={`${count.met} of ${count.total} requirements met. Those with nothing to check don’t count.`}
		>
			{readyText(ev, id)}
		</span>
	);
}

/** "2 blocked inside": blocked nodes at any depth in this one. */
function BlockedInside({ ev, id }: { ev: Ev; id: string }) {
	const text = insideText(ev, id);
	if (!text) return null;
	return (
		<span class="blk-tag in">
			<Icon name="blocked" />
			{text}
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
	const type = typeText(ws, node);
	const rows = cardRows(ws, node);
	const kids = childrenOf(idx, id).length;
	const blocked = ev.blocked.has(id);
	const done = ev.completion.get(id);
	const bad = Object.keys(nodeIssues(ws, node)).length;
	const below = statusBelow(ws, node);
	const status = (
		<StatusPill ws={ws} node={node} open={ev.unfinished.get(id)} />
	);
	return (
		<div class={`card${blocked ? " blk" : ""}`} {...peekHandlers(id)}>
			<Handles />
			{type && (
				<div class="card-head">
					<TypeChip ws={ws} node={node} />
					<PeekButton id={id} name={node.name} />
					<span class="grow" />
					<BadTag count={bad} />
					{!below && status}
				</div>
			)}
			{below && <div class="card-status">{status}</div>}
			<div class="name-row">
				<b
					class="card-name"
					style={{ WebkitLineClamp: nameLines(ws, node) }}
				>
					{node.name || "Untitled"}
				</b>
				{!type && <PeekButton id={id} name={node.name} />}
			</div>
			{node.description && (
				<p
					class="card-desc"
					style={{ WebkitLineClamp: descLines(node) }}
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
						<Bar value={done} />
						<Done value={done} />
					</>
				)}
				{(blocked || ev.readiness.has(id)) && (
					<span class="foot-line">
						{blocked && <BlockedTag />}
						<Ready ev={ev} id={id} />
					</span>
				)}
				{ev.blockedInside.has(id) && (
					<span class="foot-line">
						<BlockedInside ev={ev} id={id} />
					</span>
				)}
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
	const type = typeText(ws, node);
	const rows = cellRowsOf(ws, node);
	const blocked = ev.blocked.has(id);
	const done = ev.completion.get(id);
	const own = hasOwnLine(ev, id);
	const bad = Object.keys(nodeIssues(ws, node)).length;
	return (
		<div
			class={`cell ${place.right ? "right" : "rail"} ${placeClass(place, 1)}${blocked ? " blk" : ""}`}
			{...peekHandlers(id)}
		>
			<Handles />
			{type && (
				<div class="card-head">
					<TypeChip ws={ws} node={node} />
					<PeekButton id={id} name={node.name} />
					<span class="grow" />
					<BadTag count={bad} />
					<StatusPill
						ws={ws}
						node={node}
						open={ev.unfinished.get(id)}
					/>
				</div>
			)}
			<div class="name-row">
				<b class="cell-name">{breakable(node.name || "Untitled")}</b>
				{!type && <PeekButton id={id} name={node.name} />}
			</div>
			{(node.description || (!own && done !== undefined)) && (
				<div class="cell-line">
					<span class="cell-desc">{node.description}</span>
					{!own && done !== undefined && <Done value={done} word />}
				</div>
			)}
			{own && (
				<div class="cell-line">
					{blocked && <BlockedTag />}
					<Ready ev={ev} id={id} />
					<span class="grow" />
					{done !== undefined && <Done value={done} word />}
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
	const parent = node.parentId ? ws.nodes[node.parentId] : undefined;
	const kids = childrenOf(idx, id).length;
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
				<TypeChip ws={ws} node={node} />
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
				{done !== undefined && <Done value={done} word />}
				<Ready ev={ev} id={id} />
				<BlockedInside ev={ev} id={id} />
			</div>
		</div>
	);
}
