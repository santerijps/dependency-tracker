import { around, type GraphIndex } from "./graph";
import { does } from "./relationships";
import { applyRules } from "./rules";
import { statusType } from "./schema";
import type {
	EnumOption,
	GraphNode,
	LinkState,
	Progress,
	StatusMeaning,
	Workspace,
} from "./types";

/** What decided a link's state. `hit` is the matching rule's index, -1 for the fallback. */
export type Decision =
	| { by: "circle" | "progress" }
	| { by: "link" | "relationship"; hit: number };

export interface Evaluation {
	/**
	 * The workspace as it is shown and as rules see it: nodes whose status
	 * follows their children have that status among their values. Never save it.
	 */
	seen: Workspace;
	/** Nodes whose status follows their children. */
	follows: Set<string>;
	/** State of every link that can block. */
	links: Map<string, LinkState>;
	decided: Map<string, Decision>;
	/** Nodes with at least one blocked link of their own. */
	blocked: Set<string>;
	/**
	 * 0 to 100: the share of the distinct unfinished bottom nodes that can be
	 * worked on now. Done nodes have no work left, so they have none.
	 */
	workability: Map<string, number>;
	/**
	 * How many of a node's own requirements are met, for unfinished nodes that
	 * require at least one node with a status. Unknown links don't count.
	 */
	readiness: Map<string, { met: number; total: number }>;
	/** How many nodes at any depth inside a node are blocked; left out when none are. */
	blockedInside: Map<string, number>;
	/** Links that are part of a circle of links that can block. */
	cyclic: Set<string>;
	/** How finished each node is: met (done), warning (in progress), blocked (not started), unknown (no status). */
	progress: Map<string, LinkState>;
	/**
	 * How many of the distinct bottom nodes below a node, those with a status and
	 * nothing measured below them, are done and how many are in progress. Nodes
	 * without any are left out.
	 */
	completion: Map<string, Completion>;
	/** Those bottom nodes, for every node that has any. */
	parts: Map<string, ReadonlySet<string>>;
}

export interface Completion {
	done: number;
	/** In progress, so not counting those that are done. */
	started: number;
	total: number;
}

/** Progress as the rules name it. */
export const PROGRESS_OF: Record<LinkState, Progress> = {
	met: "done",
	warning: "partial",
	blocked: "notDone",
	unknown: "unknown",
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
 * What a target's progress means for a link to it. In progress is not enough:
 * the dependent waits until the target is done. Only a rule can give a warning.
 */
function linkState(progress: LinkState): LinkState {
	return progress === "warning" ? "blocked" : progress;
}

/** Links that can block whose two ends are in the same circle of such links. */
export function cyclicLinks(ws: Workspace): Set<string> {
	const out = new Map<string, string[]>();
	const blocking = Object.values(ws.links).filter((l) =>
		does(ws, l, "blocks"),
	);
	for (const link of blocking) {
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
	for (const link of blocking) {
		if (
			link.from === link.to ||
			component.get(link.from) === component.get(link.to)
		)
			cyclic.add(link.id);
	}
	return cyclic;
}

/** What counts towards a node and can be reached without passing a blocked node. */
function reachable(
	idx: GraphIndex,
	blocked: ReadonlySet<string>,
	id: string,
): Set<string> {
	const free = new Set([id]);
	for (const at of free)
		for (const kid of idx.counted.get(at) ?? [])
			if (!blocked.has(kid)) free.add(kid);
	return free;
}

export interface Part {
	id: string;
	meaning: StatusMeaning;
	/** Not done, and blocked itself or only reached through blocked nodes. */
	blocked: boolean;
}

/** What a node's completion is counted over. Whether the node itself is blocked makes no difference here. */
export function partsOf(
	ws: Workspace,
	idx: GraphIndex,
	ev: Evaluation,
	id: string,
): Part[] {
	const free = reachable(idx, ev.blocked, id);
	return [...(ev.parts.get(id) ?? [])].map((part) => {
		const meaning = statusMeaning(ws, ws.nodes[part]!)!;
		return {
			id: part,
			meaning,
			blocked: meaning !== "done" && !free.has(part),
		};
	});
}

/**
 * Why a part of `root` is blocked: what it waits for itself, or else the
 * nearest blocked nodes that it is in.
 */
export function blockers(
	ws: Workspace,
	idx: GraphIndex,
	ev: Evaluation,
	root: string,
	id: string,
): { waitsFor: string[]; within: string[] } {
	if (ev.blocked.has(id)) {
		const waits = (idx.out.get(id) ?? [])
			.filter((l) => ev.links.get(l.id) === "blocked")
			.map((l) => l.to);
		return { waitsFor: [...new Set(waits)], within: [] };
	}
	const within: string[] = [];
	const seen = new Set([id]);
	for (const at of seen) {
		if (at !== id && ev.blocked.has(at)) {
			within.push(at);
			continue;
		}
		for (const link of idx.into.get(at) ?? [])
			if (does(ws, link, "counts") && link.from !== root)
				seen.add(link.from);
	}
	// A way up may also lead out of the root.
	return {
		waitsFor: [],
		within: within.filter((w) => ev.parts.get(w)?.has(id)),
	};
}

/**
 * The options that can stand for children that are all done, all not started or
 * anything between, best first. A type may have no option for one of them; the
 * next best never claims more than is true while there is one that doesn't.
 */
const STANDS_FOR: Record<StatusMeaning, StatusMeaning[]> = {
	done: ["done", "partial", "notDone"],
	partial: ["partial", "notDone"],
	notDone: ["notDone", "partial"],
};

/**
 * Gives every node with a status property the status that its children add up
 * to, from the bottom up, when any of them has a status. Children without a
 * status property are looked through; those with no status don't count.
 */
function followChildren(
	ws: Workspace,
	idx: GraphIndex,
): { seen: Workspace; follows: Set<string> } {
	const nodes = { ...ws.nodes };
	const follows = new Set<string>();
	const found = new Map<string, ReadonlySet<StatusMeaning>>();
	/** What the node tells its parents: its own status, or those nearest below it. */
	const meanings = (id: string): ReadonlySet<StatusMeaning> => {
		const cached = found.get(id);
		if (cached) return cached;
		found.set(id, new Set()); // guards against circles
		const below = new Set<StatusMeaning>();
		for (const kid of idx.counted.get(id) ?? [])
			for (const m of meanings(kid)) below.add(m);
		const node = ws.nodes[id];
		const type = node && statusType(ws, node);
		const propId = type?.statusPropertyId;
		const options =
			type?.properties.find((p) => p.id === propId)?.options ?? [];
		if (node && propId && below.size && options.some((o) => o.meaning)) {
			const sum = below.size > 1 ? "partial" : [...below][0]!;
			const meaning = STANDS_FOR[sum].find((m) =>
				options.some((o) => o.meaning === m),
			);
			const fits = options.filter(
				(o) => meaning && o.meaning === meaning,
			);
			// Of several that fit, such as "In progress" and "In review", the user's choice stays.
			const option =
				fits.find((o) => o.id === node.values[propId]) ?? fits[0];
			follows.add(id);
			if (option?.id !== node.values[propId]) {
				const values = { ...node.values };
				if (option) values[propId] = option.id;
				else delete values[propId];
				nodes[id] = { ...node, values };
			}
		}
		const own = nodes[id] && statusMeaning(ws, nodes[id]);
		const out = own ? new Set([own]) : below;
		found.set(id, out);
		return out;
	};
	for (const id of Object.keys(ws.nodes)) meanings(id);
	return { seen: { ...ws, nodes }, follows };
}

export function evaluate(stored: Workspace, idx: GraphIndex): Evaluation {
	const { seen: ws, follows } = followChildren(stored, idx);
	const cyclic = cyclicLinks(ws);
	const counted = (id: string) => idx.counted.get(id) ?? [];

	// How finished each node is: its status, or else the worst of its children.
	const satisfaction = new Map<string, LinkState>();
	const satisfies = (id: string): LinkState => {
		const cached = satisfaction.get(id);
		if (cached) return cached;
		satisfaction.set(id, "unknown"); // guards against circles
		const node = ws.nodes[id];
		const meaning = node && statusMeaning(ws, node);
		const kids = counted(id);
		let state: LinkState = "unknown";
		if (meaning) state = MEANING_STATE[meaning];
		else if (kids.length) state = worst(kids.map(satisfies));
		satisfaction.set(id, state);
		return state;
	};
	for (const id of Object.keys(ws.nodes)) satisfies(id);

	const links = new Map<string, LinkState>();
	const decided = new Map<string, Decision>();
	const blocked = new Set<string>();
	const tracked = new Set<string>();
	const counts = new Map<string, { met: number; total: number }>();
	for (const link of Object.values(ws.links)) {
		const rel = ws.relationships[link.relationshipId];
		if (!rel?.blocks) continue;
		const target = ws.nodes[link.to];
		let state: LinkState;
		let decision: Decision = { by: "progress" };
		if (cyclic.has(link.id) || !target) {
			state = "blocked";
			decision = { by: "circle" };
		} else {
			const progress = satisfies(link.to);
			// A link with rules of its own doesn't use the relationship's.
			const own = !!link.rules?.length;
			const verdict = applyRules(
				ws,
				{
					link: { from: link.from, to: link.to, anyType: !own },
					progress: PROGRESS_OF[progress],
				},
				own ? link : rel,
			);
			if (verdict.hit !== undefined)
				decision = {
					by: own ? "link" : "relationship",
					hit: verdict.hit,
				};
			state = verdict.outcome ?? linkState(progress);
		}
		links.set(link.id, state);
		decided.set(link.id, decision);
		if (state === "blocked") blocked.add(link.from);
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
		for (const a of around(idx, id))
			blockedInside.set(a, (blockedInside.get(a) ?? 0) + 1);

	// The bottom nodes below each node: a status, and nothing measured below.
	const none: ReadonlySet<string> = new Set();
	const bottoms = new Map<string, ReadonlySet<string>>();
	const below = (id: string): ReadonlySet<string> => {
		const cached = bottoms.get(id);
		if (cached) return cached;
		bottoms.set(id, none); // guards against circles
		const out = new Set<string>();
		for (const kid of counted(id)) {
			const under = below(kid);
			if (under.size) for (const b of under) out.add(b);
			else if (ws.nodes[kid] && statusMeaning(ws, ws.nodes[kid]!))
				out.add(kid);
		}
		bottoms.set(id, out);
		return out;
	};
	const completion = new Map<string, Completion>();
	const workability = new Map<string, number>();
	for (const id of Object.keys(ws.nodes)) {
		const under = [...below(id)];
		if (under.length) {
			const count = (meaning: StatusMeaning) =>
				under.filter((b) => statusMeaning(ws, ws.nodes[b]!) === meaning)
					.length;
			completion.set(id, {
				done: count("done"),
				started: count("partial"),
				total: under.length,
			});
		}

		// Finished work is no longer there to be worked on, blocked or not.
		if (satisfies(id) === "met") continue;
		if (blocked.has(id)) {
			workability.set(id, 0);
			continue;
		}
		const left = under.filter((b) => satisfies(b) !== "met");
		if (!left.length) {
			workability.set(id, 100);
			continue;
		}
		const free = reachable(idx, blocked, id);
		const open = left.filter((b) => free.has(b)).length;
		workability.set(id, (100 * open) / left.length);
	}

	return {
		seen: ws,
		follows,
		completion,
		parts: new Map([...bottoms].filter(([, b]) => b.size)),
		links,
		decided,
		blocked,
		workability,
		readiness,
		blockedInside,
		cyclic,
		progress: satisfaction,
	};
}
