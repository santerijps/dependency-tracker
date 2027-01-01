import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { type GraphIndex, wayTo } from "../model/graph";
import type { LinkState, Workspace } from "../model/types";
import { setState } from "../state/store";
import { STATE_LABEL, stateClass } from "./format";
import { Icon, STATE_ICON } from "./icons";

export function name(ws: Workspace, id: string): string {
	return ws.nodes[id]?.name || "Untitled";
}

/** "Web shop › Checkout › Pay with card" */
export function pathLabel(ws: Workspace, idx: GraphIndex, id: string): string {
	return [...wayTo(idx, id), id].map((a) => name(ws, a)).join(" › ");
}

export function StatePill({
	state,
	text,
}: {
	state: LinkState;
	text?: string;
}) {
	return (
		<span class={`pill ${stateClass(state)}`}>
			<Icon name={STATE_ICON[state]} />
			{text ?? STATE_LABEL[state]}
		</span>
	);
}

export function Close() {
	return (
		<button
			type="button"
			class="btn ic close"
			aria-label="Close panel"
			onClick={() => setState({ panelOpen: false })}
		>
			<Icon name="x" />
		</button>
	);
}

/** A list of names: "A", "A and B", "A, B and 2 more". */
export function names(list: string[]): string {
	if (list.length <= 1) return list[0] ?? "";
	if (list.length === 2) return `${list[0]} and ${list[1]}`;
	if (list.length === 3) return `${list[0]}, ${list[1]} and ${list[2]}`;
	return `${list[0]}, ${list[1]} and ${list.length - 2} more`;
}

const FEW = 12;

/** A list that shows its first entries, and the others when asked. */
export function LongList<T>({
	items,
	few = FEW,
	children,
}: {
	items: T[];
	few?: number;
	children: (item: T) => ComponentChildren;
}) {
	const [all, setAll] = useState(false);
	// One more is not worth a button.
	const cut = !all && items.length > few + 1;
	return (
		<>
			<ul class="list">
				{(cut ? items.slice(0, few) : items).map(children)}
			</ul>
			{cut && (
				<button
					type="button"
					class="btn sm more"
					onClick={() => setAll(true)}
				>
					<Icon name="down" />
					Show all {items.length}
				</button>
			)}
		</>
	);
}
