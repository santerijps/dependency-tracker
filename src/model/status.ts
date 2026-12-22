import { ancestors, childrenOf, type GraphIndex } from "./graph";
import { applyRules } from "./rules";
import { statusType } from "./schema";
import type {
	EnumOption,
	GraphNode,
	LinkState,
	StatusMeaning,
	Workspace,
} from "./types";

export interface Evaluation {
	/** State of every `requires` link. */
	links: Map<string, LinkState>;
	/** Nodes with at least one blocked `requires` link of their own. */
	blocked: Set<string>;
	/**
	 * 0 to 100: the share of a node's remaining work that nothing blocks right
	 * now. Done nodes have no work left, so they are left out, both here and
	 * from their parent's mean.
	 */
	workability: Map<string, number>;
	/**
	 * How many of a node's own requirements are met, for unfinished nodes that
	 * require at least one node with a status. Unknown links don't count.
	 */
	readiness: Map<string, { met: number; total: number }>;
	/** How many nodes at any depth inside a node are blocked; left out when none are. */
	blockedInside: Map<string, number>;
	/** Links that are part of a `requires` cycle. */
	cyclic: Set<string>;
	/** Links decided by their rules: index of the matching rule, -1 for the fallback. */
	ruleHit: Map<string, number>;
	/**
	 * Nodes whose status says done but which have children that are not done,
	 * with those children. Such a node counts as partly done.
	 */
	unfinished: Map<string, string[]>;
	/** How finished each node is: met (done), warning (partly), blocked (not done), unknown (no status). */
	progress: Map<string, LinkState>;
	/**
	 * 0 to 100: how complete a node is. A node with a status and no measured
	 * children: done 100, partly done 50, not done 0. A parent: the mean of its
	 * measured children. Nodes with nothing to measure are left out.
	 */
	completion: Map<string, number>;
}

const MEANING_COMPLETE: Record<StatusMeaning, number> = {
	done: 100,
	partial: 50,
	notDone: 0,
};

const SEVERITY: Record<LinkState, number> = {
	met: 0,
	unknown: 1,
	warning: 2,
	blocked: 3,
};

export function worst(states: Iterable<LinkState>): LinkState {
	let out: LinkState = "met";
	for (const s of states) if (SEVERITY[s] > SEVERITY[out]) out = s;
	return out;
}

/** The selected option of the node's status property, if one of its types has one. */
export function statusOption(
	ws: Workspace,
	node: GraphNode,
): EnumOption | undefined {
	const type = statusType(ws, node);
	if (!type?.statusPropertyId) return undefined;
	const prop = type.properties.find((p) => p.id === type.statusPropertyId);
	const value = node.values[type.statusPropertyId];
	return prop?.options?.find((o) => o.id === value);
}

export function statusMeaning(
	ws: Workspace,
	node: GraphNode,
): StatusMeaning | undefined {
	return statusOption(ws, node)?.meaning;
}

const MEANING_STATE: Record<StatusMeaning, LinkState> = {
	done: "met",
	partial: "warning",
	notDone: "blocked",
};

/**
 * What a target's progress means for a link to it. Partly done is not enough:
 * the dependent waits until the target is done. Only a rule can give a warning.
 */
function linkState(progress: LinkState): LinkState {
	return progress === "warning" ? "blocked" : progress;
}

/** Link ids whose two ends sit in the same strongly connected component of the `requires` graph. */
export function cyclicLinks(ws: Workspace): Set<string> {
	const out = new Map<string, string[]>();
	for (const link of Object.values(ws.links)) {
		const list = out.get(link.from);
		if (list) list.push(link.to);
		else out.set(link.from, [link.to]);
	}
	// Tarjan's algorithm, iterative so deep graphs cannot overflow the stack.
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const component = new Map<string, number>();
	const stack: string[] = [];
	const onStack = new Set<string>();
	let counter = 0;
	let componentCount = 0;
	for (const start of Object.keys(ws.nodes)) {
		if (index.has(start)) continue;
		const work: { id: string; next: number }[] = [{ id: start, next: 0 }];
		index.set(start, counter);
		low.set(start, counter++);
		stack.push(start);
		onStack.add(start);
		while (work.length) {
			const frame = work[work.length - 1]!;
			const targets = out.get(frame.id) ?? [];
			if (frame.next < targets.length) {
				const to = targets[frame.next++]!;
				if (!ws.nodes[to]) continue;
				if (!index.has(to)) {
					index.set(to, counter);
					low.set(to, counter++);
					stack.push(to);
					onStack.add(to);
					work.push({ id: to, next: 0 });
				} else if (onStack.has(to)) {
					low.set(
						frame.id,
						Math.min(low.get(frame.id)!, index.get(to)!),
					);
				}
				continue;
			}
			work.pop();
			const parent = work[work.length - 1];
			if (parent)
				low.set(
					parent.id,
					Math.min(low.get(parent.id)!, low.get(frame.id)!),
				);
			if (low.get(frame.id) === index.get(frame.id)) {
				let id: string | undefined;
				do {
					id = stack.pop()!;
					onStack.delete(id);
					component.set(id, componentCount);
				} while (id !== frame.id);
				componentCount++;
			}
		}
	}
	const cyclic = new Set<string>();
	for (const link of Object.values(ws.links)) {
		if (
			link.from === link.to ||
			component.get(link.from) === component.get(link.to)
		)
			cyclic.add(link.id);
	}
	return cyclic;
}

export function evaluate(ws: Workspace, idx: GraphIndex): Evaluation {
	const cyclic = cyclicLinks(ws);

	// How finished each node is. A node can only be done
	// when its children are: one marked done with unfinished children counts as
	// partly done. Children with no status at all don't hold it back.
	const satisfaction = new Map<string, LinkState>();
	const unfinished = new Map<string, string[]>();
	const satisfies = (id: string): LinkState => {
		const cached = satisfaction.get(id);
		if (cached) return cached;
		satisfaction.set(id, "unknown"); // guards against malformed parent loops
		const node = ws.nodes[id];
		const kids = childrenOf(idx, id);
		const kidStates = kids.map(satisfies);
		let state: LinkState = "unknown";
		const meaning = node && statusMeaning(ws, node);
		if (meaning) {
			state = MEANING_STATE[meaning];
			if (meaning === "done") {
				const open = kids.filter(
					(_, i) =>
						kidStates[i] === "warning" ||
						kidStates[i] === "blocked",
				);
				if (open.length) {
					unfinished.set(id, open);
					state = "warning";
				}
			}
		} else if (kids.length) state = worst(kidStates);
		satisfaction.set(id, state);
		return state;
	};
	for (const id of Object.keys(ws.nodes)) satisfies(id);

	const links = new Map<string, LinkState>();
	const blocked = new Set<string>();
	const tracked = new Set<string>();
	const counts = new Map<string, { met: number; total: number }>();
	const ruleHit = new Map<string, number>();
	for (const link of Object.values(ws.links)) {
		let state: LinkState;
		if (cyclic.has(link.id) || !ws.nodes[link.to]) state = "blocked";
		else {
			const verdict = applyRules(ws, link);
			if (verdict.hit !== undefined) ruleHit.set(link.id, verdict.hit);
			state = verdict.outcome ?? linkState(satisfies(link.to));
		}
		links.set(link.id, state);
		if (state === "blocked") blocked.add(link.from);
		const target = ws.nodes[link.to];
		if (target && statusMeaning(ws, target)) tracked.add(link.from);
		if (state !== "unknown") {
			const count = counts.get(link.from) ?? { met: 0, total: 0 };
			count.total++;
			if (state === "met") count.met++;
			counts.set(link.from, count);
		}
	}

	const readiness = new Map(
		[...counts].filter(
			([id]) => tracked.has(id) && satisfies(id) !== "met",
		),
	);

	const blockedInside = new Map<string, number>();
	for (const id of blocked)
		for (const a of ancestors(ws, id))
			blockedInside.set(a, (blockedInside.get(a) ?? 0) + 1);

	const workability = new Map<string, number>();
	const visited = new Set<string>(); // also guards against malformed parent loops
	const workable = (id: string): number | undefined => {
		if (visited.has(id)) return workability.get(id);
		visited.add(id);
		// Finished work is no longer there to be worked on, blocked or not.
		if (satisfies(id) === "met") return undefined;
		const values = childrenOf(idx, id)
			.map(workable)
			.filter((v) => v !== undefined);
		const value = blocked.has(id)
			? 0
			: values.length
				? values.reduce((a, b) => a + b, 0) / values.length
				: 100;
		workability.set(id, value);
		return value;
	};
	for (const id of Object.keys(ws.nodes)) workable(id);

	const completion = new Map<string, number>();
	const measured = new Set<string>(); // also guards against malformed parent loops
	const complete = (id: string): number | undefined => {
		if (measured.has(id)) return completion.get(id);
		measured.add(id);
		const values = childrenOf(idx, id)
			.map(complete)
			.filter((v) => v !== undefined);
		const node = ws.nodes[id];
		const meaning = node && statusMeaning(ws, node);
		const value = values.length
			? values.reduce((a, b) => a + b, 0) / values.length
			: meaning && MEANING_COMPLETE[meaning];
		if (value !== undefined) completion.set(id, value);
		return value;
	};
	for (const id of Object.keys(ws.nodes)) complete(id);

	return {
		completion,
		links,
		blocked,
		workability,
		readiness,
		blockedInside,
		cyclic,
		ruleHit,
		unfinished,
		progress: satisfaction,
	};
}
