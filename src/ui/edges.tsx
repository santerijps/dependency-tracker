import {
	BaseEdge,
	EdgeLabelRenderer,
	getBezierPath,
	type EdgeProps,
} from "@xyflow/react";
import { isRough, type VisibleEdge } from "../model/graph";
import { worst } from "../model/status";
import type { LinkState, Workspace } from "../model/types";
import { select, useDerived } from "../state/store";
import { STATE_LABEL, stateClass } from "./format";
import { Icon, STATE_ICON } from "./icons";
import { pointAt } from "./labels";
import { SANS, textWidth } from "./nodes";

export interface LinkEdgeData extends Record<string, unknown> {
	edge: VisibleEdge;
	/** On the selected link path. */
	highlighted: boolean;
	/** Drawn on top: highlighted, or a link of the node in focus. */
	raised: boolean;
	dimmed: boolean;
	/** How far along the link its label sits, from 0 to 1. */
	labelAt: number;
}

/** About how wide a link's label is, matching .edge-label's CSS. */
export function labelWidth(ws: Workspace, edge: VisibleEdge): number {
	const [first] = edge.linkIds;
	const text =
		edge.linkIds.length === 1
			? ((first && ws.links[first]?.needs) ?? "")
			: `${edge.linkIds.length} links`;
	// Padding and icon, then the count or the "refine" mark.
	return Math.min(168, 34 + textWidth(text, `400 12px ${SANS}`) + 60);
}

/** Arrowheads, one per state, referenced by the edges as url(#arrow-…). */
export function EdgeMarkers() {
	return (
		<svg class="markers" aria-hidden="true" width="0" height="0">
			<defs>
				{["met", "warn", "block", "unk", "sel"].map((k) => (
					<marker
						key={k}
						id={`arrow-${k}`}
						viewBox="0 0 10 10"
						refX="9"
						refY="5"
						markerWidth="7"
						markerHeight="7"
						orient="auto-start-reverse"
					>
						<path class={`m-${k}`} d="M0 0L10 5L0 10z" />
					</marker>
				))}
			</defs>
		</svg>
	);
}

export function LinkEdge(props: EdgeProps) {
	const { ws, idx, ev } = useDerived();
	const data = props.data as LinkEdgeData | undefined;
	if (!data) return null;
	const { edge, highlighted, raised, dimmed, labelAt } = data;
	const [path] = getBezierPath(props);
	const { x: labelX, y: labelY } = pointAt(path, labelAt);
	const state: LinkState = worst(
		edge.linkIds.map((id) => ev.links.get(id) ?? "unknown"),
	);
	const cls = stateClass(state);
	const links = edge.linkIds
		.map((id) => ws.links[id])
		.filter((l) => l !== undefined);
	const first = links[0];
	const rough =
		!edge.rolledUp && first && !first.roughAccepted && isRough(idx, first);
	const label = links.length === 1 ? first?.needs : `${links.length} links`;
	const from = ws.nodes[edge.from]?.name ?? "";
	const to = ws.nodes[edge.to]?.name ?? "";
	const onClick = () => select({ kind: "links", linkIds: edge.linkIds });
	return (
		<>
			<BaseEdge
				id={props.id}
				path={path}
				className={`link ${cls}${edge.rolledUp ? " roll" : ""}${highlighted ? " sel" : ""}${dimmed ? " dim" : ""}`}
				markerEnd={`url(#arrow-${highlighted ? "sel" : cls})`}
				interactionWidth={16}
			/>
			<EdgeLabelRenderer>
				<button
					type="button"
					class={`edge-label nodrag nopan ${cls}${highlighted ? " sel" : ""}${raised ? " raised" : ""}${dimmed ? " dim" : ""}`}
					style={{
						transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
					}}
					aria-label={`${edge.rolledUp ? "Rolled-up link" : "Link"}: ${from} requires ${to}. ${STATE_LABEL[state]}.`}
					onClick={onClick}
				>
					{state !== "unknown" ? (
						<Icon name={STATE_ICON[state]} />
					) : (
						// Nothing to report; the icon only keeps the label from being empty.
						!label &&
						!edge.rolledUp &&
						!rough && <Icon name="link" />
					)}
					{label && <span class="edge-text">{label}</span>}
					{edge.rolledUp && <span class="cnt">×{links.length}</span>}
					{rough && <span class="rough">≈ refine</span>}
				</button>
			</EdgeLabelRenderer>
		</>
	);
}
