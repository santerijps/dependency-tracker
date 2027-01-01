import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import type { Placed } from "../map/layout";
import type { Line } from "../map/shown";
import { LINE_COLORS, wording } from "../model/relationships";
import type { Workspace } from "../model/types";
import { select } from "../state/store";
import { STATE_LABEL, stateClass } from "./format";

export interface LineData extends Record<string, unknown> {
	line: Line;
	path: string;
	/** Where the count goes, when there is room for it. */
	label?: Placed;
	/** Of the node or link in focus: drawn on top. */
	hot: boolean;
	dim: boolean;
	color: string;
	dotted: boolean;
	text: string;
}

const KINDS = ["met", "warn", "block", "unk", ...LINE_COLORS];

/** Arrowheads, one per colour, referenced by the lines as url(#arrow-…). */
export function EdgeMarkers() {
	return (
		<svg class="markers" aria-hidden="true" width="0" height="0">
			<defs>
				{KINDS.map((k) => (
					<marker
						key={k}
						id={`arrow-${k}`}
						viewBox="0 0 10 10"
						refX="9"
						refY="5"
						markerWidth="9"
						markerHeight="9"
						markerUnits="userSpaceOnUse"
						orient="auto-start-reverse"
					>
						<path class={`line-${k}`} d="M0 0L10 5L0 10z" />
					</marker>
				))}
			</defs>
		</svg>
	);
}

/** The state colours a line that can block; the relationship colours the others. */
export function lineLook(
	ws: Workspace,
	line: Line,
): Pick<LineData, "color" | "dotted"> {
	const looks = line.links.map(
		(l) => ws.relationships[l.relationshipId]!.line,
	);
	return {
		color: line.state ? stateClass(line.state) : looks[0]!.color,
		dotted: looks.every((l) => l.style === "dotted"),
	};
}

const MOST = 6;

/** What a line stands for, a link per row. */
export function lineText(ws: Workspace, line: Line): string {
	const rows = line.links.slice(0, MOST).map((l) => {
		const name = (id: string) => ws.nodes[id]?.name || "Untitled";
		return `${name(l.from)} ${wording(ws.relationships[l.relationshipId])} ${name(l.to)}${l.note ? ` (${l.note})` : ""}`;
	});
	if (line.links.length > MOST)
		rows.push(`and ${line.links.length - MOST} more`);
	if (line.state) rows.push(STATE_LABEL[line.state]);
	return rows.join("\n");
}

export function LineEdge({ id, data }: EdgeProps) {
	const { line, path, label, hot, dim, color, dotted, text } =
		data as LineData;
	const arrow = `url(#arrow-${color})`;
	const cls = `${hot ? " hot" : ""}${dim ? " dim" : ""}`;
	return (
		<>
			<title>{text}</title>
			<BaseEdge
				id={id}
				path={path}
				className={`link line-${color}${line.moved ? " moved" : dotted ? " dotted" : ""}${cls}`}
				markerEnd={line.there ? arrow : undefined}
				markerStart={line.back ? arrow : undefined}
				interactionWidth={14}
			/>
			{label && !line.home && line.links.length > 1 && (
				<EdgeLabelRenderer>
					<button
						type="button"
						// The line itself can be reached with the keyboard.
						tabIndex={-1}
						class={`count nodrag nopan line-${color}${cls}`}
						title={text}
						aria-label={`${line.links.length} links`}
						style={{
							transform: `translate(${label.x}px, ${label.y}px) translate(-50%, -50%)`,
						}}
						onClick={() =>
							select({
								kind: "links",
								linkIds: line.links.map((l) => l.id),
							})
						}
					>
						×{line.links.length}
					</button>
				</EdgeLabelRenderer>
			)}
		</>
	);
}
