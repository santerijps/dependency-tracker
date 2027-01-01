import { useReactFlow, useViewportStore } from "@xyflow/react";
import {
	asksFirst,
	useStore,
	fitAll,
	toTopLevel,
	useMap,
} from "../state/store";
import { view } from "./Canvas";
import { plural } from "./format";
import { Icon } from "./icons";

/** Below the map: how much of it is shown, what is blocked, and zooming. */
export function Foot() {
	const { ws, ev, shown } = useMap();
	const { zoomIn, zoomOut } = useReactFlow();
	const zoom = useViewportStore((s) => s.transform[2]);
	const all = Object.keys(ws.nodes).length;
	const agreed = useStore((s) => s.agreed);
	const asking = asksFirst(shown.nodes.length, agreed);
	const unseen = asking ? ev.blocked.size : shown.blockedOutOfSight;
	let warnings = 0;
	for (const s of ev.links.values()) if (s === "warning") warnings++;
	const by = (step: typeof zoomIn) => () => {
		view.fitted = false;
		void step({ duration: 150 });
	};
	return (
		<footer class="foot">
			<div class="summary" role="status">
				<span>
					<b>
						{(asking ? 0 : shown.nodes.length).toLocaleString("en")}{" "}
						of {all.toLocaleString("en")}
					</b>{" "}
					{all === 1 ? "node" : "nodes"} shown
				</span>
				{ev.blocked.size > 0 && (
					<span class="blk-tag">
						<Icon name="blocked" />
						{ev.blocked.size.toLocaleString("en")} blocked
						{unseen > 0 &&
							`, ${unseen === ev.blocked.size ? (ev.blocked.size > 1 ? "all " : "") : `${unseen.toLocaleString("en")} `}out of sight`}
					</span>
				)}
				{warnings > 0 && (
					<span class="warn-tag">
						<Icon name="warn" />
						{plural(warnings, "warning")}
					</span>
				)}
			</div>
			<div class="zoom" role="group" aria-label="Zoom">
				<button
					type="button"
					class="btn ic"
					aria-label="Zoom out"
					title="Zoom out"
					onClick={by(zoomOut)}
				>
					<Icon name="minus" />
				</button>
				<small aria-live="polite">{Math.round(zoom * 100)}%</small>
				<button
					type="button"
					class="btn ic"
					aria-label="Zoom in"
					title="Zoom in"
					onClick={by(zoomIn)}
				>
					<Icon name="plus" />
				</button>
				<button
					type="button"
					class="btn ic"
					aria-label="Fit to screen"
					title="Fit to screen"
					onClick={fitAll}
				>
					<Icon name="fit" />
				</button>
				<button
					type="button"
					class="btn"
					title="Back to the top level (C)"
					onClick={toTopLevel}
				>
					<Icon name="collapse" />
					<span class="lbl">Top level</span>
				</button>
			</div>
		</footer>
	);
}
