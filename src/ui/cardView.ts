import { CARD_WIDTH } from "../map/layout";
import type { Shown } from "../map/shown";
import { homesOf } from "../model/graph";
import {
	nodeIssues,
	nodeProperties,
	nodeTypes,
	propertyLabels,
	statusType,
} from "../model/schema";
import type { GraphNode, Workspace } from "../model/types";
import { derive } from "../state/store";
import { donePct, formatValue, plural, startedText } from "./format";

/** What a card says, worked out before it is drawn so that the layout knows its height. */
export interface CardView {
	name: string;
	nameLines: 1 | 2;
	/** Nothing to say above the name, so the buttons sit beside it. */
	bare: boolean;
	/** Number of homes, when there are several. */
	homes: number;
	/** How many values don't fit the types. */
	bad: number;
	/** What the button shows: how many it opens, or that it closes. */
	button?: { text: string; label: string; open: boolean };
	hasStatus: boolean;
	done?: string;
	/** "2 started (40%)" */
	started?: string;
	blocked: boolean;
	/** "1 of 3 ready" */
	ready?: string;
	allReady: boolean;
	insideBlocked: number;
	notes: string[];
	rows: [string, string][];
	height: number;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Text width in px, measured with the font that the card uses. */
function textWidth(text: string, font: string): number {
	if (measureCtx === undefined)
		measureCtx =
			typeof document === "undefined"
				? null
				: document.createElement("canvas").getContext("2d");
	if (!measureCtx) return text.length * 8.5;
	measureCtx.font = font;
	return measureCtx.measureText(text).width;
}

/** Properties shown on a card; the others are in the peek and the side panel. */
const MAX_ROWS = 3;
/** The card less its padding and borders, with some slack for rounding. */
const TEXT = CARD_WIDTH - 28;

/** What the buttons take of it beside the name of a bare node. */
const BUTTONS = 66;
/** Zoomed out, the name alone has to fit in large type. */
const MIN_HEIGHT = 64;

/** The always-shown properties with a value, less the status, which has a pill. */
function cardRows(ws: Workspace, node: GraphNode): [string, string][] {
	const statusId = statusType(ws, node)?.statusPropertyId;
	const labels = propertyLabels(ws, node);
	const rows: [string, string][] = [];
	for (const prop of nodeProperties(ws, node)) {
		if (!prop.alwaysShow || prop.id === statusId) continue;
		const text = formatValue(prop, node.values[prop.id]);
		// Less those already in the name, as in "GET /path".
		if (text && !node.name.includes(text))
			rows.push([labels.get(prop.id) ?? prop.name, text]);
	}
	return rows.slice(0, MAX_ROWS);
}

/** Heights of a card's parts, matching .card's CSS. */
const HEIGHT = {
	frame: 18,
	head: 24,
	nameLine: 20,
	status: 28,
	line: 19,
	rowsGap: 3,
};

export function cardView(
	ws: Workspace,
	shown: Shown,
	node: GraphNode,
): CardView {
	const { id } = node;
	const { idx, ev } = derive(ws);
	const name = node.name || "Untitled";
	const homes = homesOf(idx, id).length;
	const bad = Object.keys(nodeIssues(ws, node)).length;
	const bare = !nodeTypes(ws, node).length && homes < 2 && !bad;
	const room = bare ? TEXT - BUTTONS : TEXT;
	const nameLines =
		textWidth(name, '600 15px "Geist", system-ui, sans-serif') > room
			? 2
			: 1;

	const hidden = shown.hidden.get(id) ?? 0;
	const opens = shown.openable.has(id) || !shown.closable.has(id);
	const hasButton =
		shown.openable.has(id) ||
		shown.closable.has(id) ||
		shown.filtered.has(id);
	const button = hasButton
		? {
				text: opens ? `+${hidden}` : "−",
				label: opens
					? `Open ${name}, ${hidden} hidden`
					: `Close ${name}`,
				open: !opens,
			}
		: undefined;

	const hasStatus = !!statusType(ws, node) && !!statusValue(ws, node);
	const completion = ev.completion.get(id);
	const started = startedText(completion);
	const done =
		completion !== undefined
			? // Beside "Done · 4 open" there is no room for the word.
				`${donePct(completion)}${ev.unfinished.has(id) ? "" : " done"}`
			: undefined;
	const blocked = ev.blocked.has(id);
	const count = ev.readiness.get(id);
	const ready = count && `${count.met} of ${count.total} ready`;
	const insideBlocked = shown.hiddenBlocked.get(id) ?? 0;

	const notes: string[] = [];
	const away = homesOf(idx, id).filter((h) => !shown.ids.has(h));
	if (away.length === 1)
		notes.push(`In ${ws.nodes[away[0]!]?.name || "Untitled"}`);
	else if (away.length) notes.push(`In ${away.length} hidden nodes`);
	const lost = shown.lost.get(id);
	if (lost) notes.push(`${plural(lost, "link")} to hidden`);

	const rows = cardRows(ws, node);
	const lines =
		Number(!!started) +
		Number(blocked || !!ready) +
		Number(insideBlocked > 0) +
		notes.length;
	return {
		name,
		nameLines,
		bare,
		homes,
		bad,
		button,
		hasStatus,
		done,
		started,
		blocked,
		ready,
		allReady: !!count && count.met === count.total,
		insideBlocked,
		notes,
		rows,
		height: Math.max(
			MIN_HEIGHT,
			HEIGHT.frame +
				(bare ? 0 : HEIGHT.head) +
				nameLines * HEIGHT.nameLine +
				(hasStatus || done ? HEIGHT.status : 0) +
				lines * HEIGHT.line +
				(rows.length ? HEIGHT.rowsGap + rows.length * HEIGHT.line : 0),
		),
	};
}

function statusValue(ws: Workspace, node: GraphNode) {
	const type = nodeTypes(ws, node).find((t) => t.statusPropertyId);
	return type?.statusPropertyId && node.values[type.statusPropertyId];
}
