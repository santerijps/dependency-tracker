import { nodeTypes } from "../model/schema";
import type { GraphNode, Workspace } from "../model/types";

/** The first type names the node; the others are only counted. */
function parts(ws: Workspace, node: GraphNode): { name: string; more: string } {
	const types = nodeTypes(ws, node);
	return {
		name: types[0] ? types[0].name || "Untitled type" : "",
		more: types.length > 1 ? `+${types.length - 1}` : "",
	};
}

/** What the chip says, for measuring; empty for a base node. */
export function typeText(ws: Workspace, node: GraphNode): string {
	const { name, more } = parts(ws, node);
	return more ? `${name} ${more}` : name;
}

/** "Service +1", with all the types on hover. */
export function TypeChip({ ws, node }: { ws: Workspace; node: GraphNode }) {
	const types = nodeTypes(ws, node);
	if (!types.length) return null;
	const { name, more } = parts(ws, node);
	if (!more) return <span class="chip">{name}</span>;
	return (
		<span class="chip multi" title={types.map((t) => t.name).join(", ")}>
			<span>{name}</span>
			<span aria-hidden="true">{more}</span>
			<span class="sr">and {types.length - 1} more</span>
		</span>
	);
}
