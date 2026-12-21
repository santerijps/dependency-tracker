import { Fragment } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { nodeIssues } from "../model/schema";
import { showPeek, useStore } from "../state/store";
import { formatValue } from "./format";
import { Icon } from "./icons";

const GAP = 10;
const MARGIN = 8;

/** The quick peek: every property of one node, next to its card. */
export function Peek() {
	const peek = useStore((s) => s.peek);
	const ws = useStore((s) => s.ws);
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
	const type = node.typeId ? ws.types[node.typeId] : undefined;
	const issues = nodeIssues(ws, node);
	const props = type?.properties ?? [];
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
						· {type ? type.name || "Untitled type" : "Base node"}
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
			{props.length > 0 ? (
				<dl class="props wide">
					{props.map((p) => (
						<Fragment key={p.id}>
							<dt>{p.name || "Unnamed"}</dt>
							<dd class={issues[p.id] ? "bad" : undefined}>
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
			) : (
				<p class="muted">
					{type
						? "This type has no properties."
						: "No properties: base node."}
				</p>
			)}
		</div>
	);
}
