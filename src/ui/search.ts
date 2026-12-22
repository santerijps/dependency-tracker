import { nodeProperties, nodeTypes } from "../model/schema";
import type { Workspace } from "../model/types";
import { formatValue } from "./format";

export interface SearchHit {
	id: string;
	/** "name" for name matches; otherwise the field that matched. */
	field: "name" | "description" | "type" | { property: string };
	/** The text that matched, and where. */
	text: string;
	start: number;
	score: number;
}

const LIMIT = 60;

function rank(
	text: string,
	q: string,
): { start: number; score: number } | undefined {
	const lower = text.toLowerCase();
	const start = lower.indexOf(q);
	if (start < 0) return undefined;
	if (start === 0) return { start, score: lower.length === q.length ? 4 : 3 };
	// The start of a word ranks above the middle of one.
	const before = lower[start - 1] ?? "";
	return { start, score: /[\s\-_/.(]/.test(before) ? 2 : 1 };
}

/** At most 80 characters of `text` around the match, so long text stays readable. */
function excerpt(text: string, start: number): [string, number] {
	if (text.length <= 80) return [text, start];
	const from = Math.max(0, start - 30);
	const lead = from > 0 ? "…" : "";
	const tail = from + 80 < text.length ? "…" : "";
	return [
		`${lead}${text.slice(from, from + 80)}${tail}`,
		start - from + lead.length,
	];
}

/**
 * Nodes whose name, description, type or property values contain the query,
 * best first: name matches, then the rest.
 */
export function searchNodes(ws: Workspace, query: string): SearchHit[] {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	const hits: SearchHit[] = [];
	for (const node of Object.values(ws.nodes)) {
		const name = node.name || "Untitled";
		const byName = rank(name, q);
		if (byName) {
			hits.push({
				id: node.id,
				field: "name",
				text: name,
				...byName,
				score: 10 + byName.score,
			});
			continue;
		}
		let best: SearchHit | undefined;
		const consider = (field: SearchHit["field"], raw: string) => {
			const text = raw.replace(/\s+/g, " ");
			const r = rank(text, q);
			if (!r || (best && best.score >= r.score)) return;
			const [shown, at] = excerpt(text, r.start);
			best = {
				id: node.id,
				field,
				text: shown,
				start: at,
				score: r.score,
			};
		};
		if (node.description) consider("description", node.description);
		for (const prop of nodeProperties(ws, node)) {
			const text = formatValue(prop, node.values[prop.id]);
			if (text) consider({ property: prop.name }, text);
		}
		for (const type of nodeTypes(ws, node)) consider("type", type.name);
		if (best) hits.push(best);
	}
	hits.sort(
		(a, b) =>
			b.score - a.score ||
			(ws.nodes[a.id]?.name ?? "").localeCompare(
				ws.nodes[b.id]?.name ?? "",
			),
	);
	return hits.slice(0, LIMIT);
}
