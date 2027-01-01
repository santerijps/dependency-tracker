import { Fragment } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { nodeIssues, nodeTypes, statusType } from "../model/schema";
import { derive, showPeek, useStore } from "../state/store";
import { formatValue } from "./format";
import { Icon } from "./icons";

const GAP = 10;
const MARGIN = 8;

/** The quick peek: every property of one node, next to its card. */
export function Peek() {
	const peek = useStore((s) => s.peek);
	const ws = useStore((s) => derive(s.ws).ev.seen);
	const ref = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number }>();
	useLayoutEffect(() => {
		const el = ref.current;
		if (!peek || !el) return setPos(undefined);
		const { rect } = peek;
		const w = el.offsetWidth;
		const h = el.offsetHeight;
		let left = rect.right + GAP;
		if (left + w > window.innerWidth - MARGIN) left = rect.left - GAP - w;
		left = Math.max(MARGIN, left);
		const top = Math.max(
			60,
			Math.min(rect.top, window.innerHeight - h - MARGIN),
		);
		setPos({ left, top });
	}, [peek]);
	if (!peek) return null;
	const node = ws.nodes[peek.id];
	if (!node) return null;
	const types = nodeTypes(ws, node);
	const status = statusType(ws, node);
	const issues = nodeIssues(ws, node);
	return (
		<div
			ref={ref}
			class={`peek${peek.pinned ? " pinned" : ""}`}
			role={peek.pinned ? "dialog" : "tooltip"}
			aria-label={`${node.name || "Untitled"}: all properties`}
			style={
				pos
					? { left: `${pos.left}px`, top: `${pos.top}px` }
					: { visibility: "hidden" }
			}
		>
			<div class="peek-h">
				<h3>
					{node.name || "Untitled"}
					<span>
						{" "}
						·{" "}
						{types
							.map((t) => t.name || "Untitled type")
							.join(", ") || "Base node"}
					</span>
				</h3>
				{peek.pinned && (
					<button
						type="button"
						class="btn ic sm"
						aria-label="Close"
						onClick={() => showPeek(null)}
					>
						<Icon name="x" />
					</button>
				)}
			</div>
			{node.description && <p class="peek-desc">{node.description}</p>}
			{types.some((t) => t.properties.length > 0) ? (
				types.map((type) => (
					<Fragment key={type.id}>
						{types.length > 1 && type.properties.length > 0 && (
							<h4>
								{type.name || "Untitled type"}
								{type === status && " · status"}
							</h4>
						)}
						<dl class="props wide">
							{type.properties.map((p) => (
								<Fragment key={p.id}>
									<dt>{p.name || "Unnamed"}</dt>
									<dd
										class={issues[p.id] ? "bad" : undefined}
									>
										{formatValue(p, node.values[p.id]) || (
											<span class="muted">—</span>
										)}
										{issues[p.id] && (
											<small>
												<Icon name="warn" />
												{issues[p.id]}
											</small>
										)}
									</dd>
								</Fragment>
							))}
						</dl>
					</Fragment>
				))
			) : (
				<p class="muted">
					{types.length
						? "Its types have no properties."
						: "No properties: base node."}
				</p>
			)}
		</div>
	);
}
