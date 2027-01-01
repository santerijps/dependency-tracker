import { deleteLink, linkProblem, updateLink, updateNode } from "../model/edit";
import { endpointView } from "../model/apiView";
import { homesOf, inside, isRough, wayTo } from "../model/graph";
import {
	addLevel,
	chosenLevels,
	deleteLevel,
	levelId,
	levelName,
	moveLevel,
	renameLevel,
	setTypeLevel,
} from "../model/levels";
import {
	addRelationship,
	CONTAINS,
	deleteRelationship,
	isBuiltIn,
	linksOf,
	relationshipList,
	updateRelationship,
	wording,
} from "../model/relationships";
import {
	addNodeType,
	addProperty,
	addType,
	addTypeToAll,
	deleteType,
	hasOptions,
	isEmpty,
	KIND_LABEL,
	KINDS,
	nodeTypes,
	parseInput,
	propertyLabels,
	putNodeTypeFirst,
	rangeText,
	removeNodeType,
	setValue,
	statusType,
	updateProperty,
	updateType,
	validate,
} from "../model/schema";
import {
	type Level,
	type Link,
	NO_LEVEL,
	type NodeType,
	type PropertyDef,
	type Relationship,
	type View,
	type Workspace,
} from "../model/types";
import { deleteView, setViewChoice, viewOf } from "../model/views";
import {
	chooseLevels,
	clearFilters,
	commit,
	copyAgentGuide,
	createNode,
	derive,
	duplicateCurrent,
	exportCurrent,
	exportOld,
	filterOnly,
	fitAll,
	getState,
	goTo,
	hasSelection,
	leaveOnly,
	link,
	mapOf,
	openModel,
	openProgress,
	openSample,
	openView,
	pickImportFile,
	problemText,
	redo,
	rememberRelationship,
	removeLink,
	removeNode,
	reveal,
	select,
	setState,
	showOnly,
	showToast,
	startLinking,
	switchWorkspace,
	toggleChrome,
	toggleContents,
	toggleFilter,
	toggleLevel,
	togglePanel,
	toTopLevel,
	UNDO,
	undo,
	whyNot,
} from "../state/store";
import { LINE_MODES } from "./Filters";
import { formatValue, MOD, plural } from "./format";
import type { IconName } from "./icons";
import { name } from "./panelParts";
import { searchNodes } from "./search";
import { openInside, statusLimits } from "./statusLimits";

/** What choosing an entry does: something, or asking the next question. */
type Act =
	| {
			run: () => void;
			/** The list stays open, to tick more of it. */
			stay?: boolean;
			step?: undefined;
	  }
	| { step: () => Step; run?: undefined; stay?: undefined };

export type Item = Act & {
	id: string;
	title: string;
	/** On the right: what it is about, or where it is. */
	detail?: string;
	icon?: IconName;
	keys?: string[];
	/** Other words that find it. */
	words?: string;
	/** Why it can't be chosen. */
	why?: string;
	/** For entries that are on or off. */
	on?: boolean;
};

export type Step =
	| {
			kind: "list";
			title: string;
			find: string;
			items: (query: string) => Item[];
	  }
	| {
			kind: "text";
			title: string;
			value: string;
			hint?: string;
			/** What Enter does with the text, in words. */
			says: (text: string) => string;
			problem?: (text: string) => string | undefined;
			act: (text: string) => Act;
	  };

/** What the map can do that only its own components can. */
export interface MapControls {
	zoomIn: () => void;
	zoomOut: () => void;
}

// ——— Finding ———

/** How well a title fits the words that were typed; 0 when it doesn't. */
function score(item: Item, query: string): number {
	const title = item.title.toLowerCase();
	const all = `${title} ${item.words ?? ""}`.toLowerCase();
	const words = query.split(/\s+/);
	if (!words.every((w) => all.includes(w))) return 0;
	if (title.startsWith(query)) return 4;
	const starts = (w: string) =>
		title.split(/[\s:“(/]+/).some((t) => t.startsWith(w));
	if (words.every(starts)) return 3;
	return words.every((w) => title.includes(w)) ? 2 : 1;
}

/** The entries that fit all typed words, best first. */
export function match(items: Item[], query: string): Item[] {
	const q = query.trim().toLowerCase();
	if (!q) return items;
	return items
		.map((item) => ({ item, score: score(item, q) }))
		.filter((x) => x.score)
		.sort((a, b) => b.score - a.score)
		.map((x) => x.item);
}

// ——— Steps ———

const list = (title: string, find: string, items: () => Item[]): Step => ({
	kind: "list",
	title,
	find,
	items: (query) => match(items(), query),
});

/** More than this isn't listed; typing narrows it down. */
export const LIMIT = 60;

/** Choose a node. Those with a reason against them are listed with it. */
function pickNode(
	title: string,
	use: (id: string) => Act,
	opts: {
		leaveOut?: Iterable<string>;
		why?: (id: string) => string | undefined;
	} = {},
): Step {
	return {
		kind: "list",
		title,
		find: "Find a node",
		items: (query) => {
			const { ws } = getState();
			const { idx } = derive(ws);
			const out = new Set(opts.leaveOut);
			const ids = query.trim()
				? searchNodes(ws, query).map((h) => h.id)
				: Object.values(ws.nodes)
						.sort((a, b) => a.name.localeCompare(b.name))
						.map((n) => n.id);
			return ids
				.filter((id) => !out.has(id))
				.slice(0, LIMIT + 1)
				.map((id) => ({
					id,
					title: name(ws, id),
					detail:
						wayTo(idx, id)
							.map((a) => name(ws, a))
							.join(" › ") || "top level",
					why: opts.why?.(id),
					...use(id),
				}));
		},
	};
}

const needsName = (text: string) => (text.trim() ? undefined : "Needs a name.");

const nameStep = (
	title: string,
	value: string,
	says: (text: string) => string,
	run: (name: string) => void,
): Step => ({
	kind: "text",
	title,
	value,
	hint: "Name",
	says,
	problem: needsName,
	act: (text) => ({ run: () => run(text.trim()) }),
});

/** Commits, and says what happened where it can't be seen. */
function change(next: Workspace, message: string): void {
	if (next === getState().ws) return;
	commit(next);
	showToast(message, UNDO);
}

/** Puts the cursor in a field of the side panel, once it is there. */
function focusField(id: string): void {
	let tries = 0;
	const attempt = () => {
		const el = document.getElementById(id);
		if (el) {
			el.scrollIntoView({ block: "nearest" });
			el.focus();
		} else if (tries++ < 20) setTimeout(attempt, 50);
	};
	setTimeout(attempt, 0);
}

function editInPanel(nodeId: string, fieldId: string): void {
	setState({
		selection: { kind: "node", id: nodeId },
		panelOpen: true,
		// An endpoint's form is behind its spec.
		editingSpec: nodeId,
	});
	focusField(fieldId);
}

// ——— Nodes ———

const typeName = (t: NodeType | undefined) => t?.name || "Untitled type";
const sortedTypes = (ws: Workspace) =>
	Object.values(ws.types).sort((a, b) => a.name.localeCompare(b.name));

function pickType(
	title: string,
	types: () => NodeType[],
	use: (type: NodeType) => Act,
): Step {
	return list(title, "Find a type", () => {
		const { ws } = getState();
		return types().map((t) => ({
			id: t.id,
			title: typeName(t),
			detail: levelName(
				ws,
				ws.levels.findIndex((l) => l.id === t.levelId),
			),
			...use(t),
		}));
	});
}

/** Asks for the value of a property, in the way that suits its kind. */
function setProperty(nodeId: string, prop: PropertyDef, label: string): Act {
	const now = () => getState().ws;
	const value = () => now().nodes[nodeId]?.values[prop.id];
	const title = `${label} of ${name(now(), nodeId)}`;
	const save = (v: Parameters<typeof setValue>[3]) =>
		commit(setValue(now(), nodeId, prop.id, v));
	switch (prop.kind) {
		case "longText":
		case "jsonSchema":
			return {
				run: () => editInPanel(nodeId, `v-${nodeId}-${prop.id}`),
			};
		case "boolean":
			return {
				step: () =>
					list(title, "Yes or no", () =>
						[true, false].map((v) => ({
							id: String(v),
							title: v ? "Yes" : "No",
							on: value() === v,
							run: () => save(v),
						})),
					),
			};
		case "multiEnum":
			return {
				step: () =>
					list(title, "Find an option", () => {
						const v = value();
						const chosen = Array.isArray(v) ? v.map(String) : [];
						return (prop.options ?? []).map((o) => ({
							id: o.id,
							title: o.label || "Untitled option",
							on: chosen.includes(o.id),
							stay: true,
							run: () =>
								// In the order of the options, as in the form.
								save(
									(prop.options ?? [])
										.map((x) => x.id)
										.filter(
											(x) =>
												chosen.includes(x) !==
												(x === o.id),
										),
								),
						}));
					}),
			};
		case "enum":
			return {
				step: () =>
					list(title, "Find an option", () => {
						const { ws } = getState();
						const { idx, ev } = derive(ws);
						const status = statusType(ws, ws.nodes[nodeId]);
						const limits =
							status?.statusPropertyId === prop.id
								? statusLimits(
										prop,
										value(),
										openInside(ws, idx, ev, nodeId),
									)
								: undefined;
						const items: Item[] = (prop.options ?? []).map((o) => ({
							id: o.id,
							title: o.label || "Untitled option",
							on: value() === o.id,
							why:
								value() !== o.id &&
								limits?.disabled.includes(o.id)
									? limits.note
									: undefined,
							run: () => save(o.id),
						}));
						if (!prop.required && !isEmpty(value()))
							items.push({
								id: "",
								title: "Leave it empty",
								words: "clear none",
								run: () => save(undefined),
							});
						return items;
					}),
			};
		default: {
			const parse = (text: string) => parseInput(prop, text);
			const old = value();
			return {
				step: () => ({
					kind: "text",
					title,
					value:
						old === undefined || old === null
							? ""
							: typeof old === "object"
								? JSON.stringify(old)
								: String(old),
					hint:
						prop.kind === "date"
							? "YYYY-MM-DD"
							: prop.kind === "url"
								? "https://"
								: rangeText(prop) || "Empty",
					says: (text) =>
						text.trim()
							? `Set ${label} to “${text.trim()}”`
							: `Leave ${label} empty`,
					problem: (text) => {
						const parsed = parse(text);
						return "error" in parsed
							? parsed.error
							: validate(prop, parsed.value);
					},
					act: (text) => ({
						run: () => {
							const parsed = parse(text);
							if ("value" in parsed) save(parsed.value);
						},
					}),
				}),
			};
		}
	}
}

/** Links two nodes, and brings them into view when one is hidden. */
function makeLink(rel: Relationship, from: string, to: string): void {
	rememberRelationship(rel.id);
	link(from, to, rel.id);
	const { ws, choice, selection } = getState();
	const { shown } = mapOf(ws, choice);
	if (
		selection?.kind === "links" &&
		!(shown.ids.has(from) && shown.ids.has(to))
	)
		reveal(selection.linkIds);
}

/** Asks for the node at the other end. */
function otherEnd(id: string, rel: Relationship, back: boolean): Step {
	const { ws } = getState();
	return pickNode(
		`${name(ws, id)} ${wording(rel, back)} …`,
		(other) => ({
			run: () =>
				back ? makeLink(rel, other, id) : makeLink(rel, id, other),
		}),
		{
			leaveOut: [id],
			why: (other) => {
				const [from, to] = back ? [other, id] : [id, other];
				const problem = linkProblem(ws, {
					id: "",
					relationshipId: rel.id,
					from,
					to,
					note: "",
				});
				return problem && problemText(ws, problem);
			},
		},
	);
}

function linkCommands(ws: Workspace, selected: string | undefined): Item[] {
	const items: Item[] = [
		{
			id: "link-mode",
			title: "Link nodes by clicking them",
			icon: "link",
			keys: ["L"],
			words: "connect relationship create add new",
			run: startLinking,
		},
	];
	relationshipList(ws).forEach((rel, i) => {
		for (const back of rel.bothWays ? [false] : [false, true]) {
			const text = wording(rel, back);
			items.push({
				id: `link-${rel.id}-${back}`,
				title: `Link: ${text}…`,
				detail: selected && name(ws, selected),
				icon: "link",
				keys: !back && i < 9 ? ["L", String(i + 1)] : undefined,
				words: "connect relationship create add new",
				step: () =>
					selected
						? otherEnd(selected, rel, back)
						: pickNode(`Which node “${text}” another?`, (id) => ({
								step: () => otherEnd(id, rel, back),
							})),
			});
		}
	});
	return items;
}

function nodeCommands(ws: Workspace, selected: string | undefined): Item[] {
	const { choice, shown } = mapOf(ws, getState().choice);
	const { idx } = derive(ws);
	const node = selected ? ws.nodes[selected] : undefined;
	const types = nodeTypes(ws, node);
	/** About the selected node, or else one that is asked for first. */
	const about = (
		id: string,
		icon: IconName,
		title: string,
		use: (nodeId: string) => Act,
		more: Partial<Pick<Item, "keys" | "words">> = {},
	): Item => {
		const item = { id, icon, title, ...more };
		if (selected)
			return { ...item, detail: name(ws, selected), ...use(selected) };
		return {
			...item,
			title: title.endsWith("…") ? title : `${title}…`,
			step: () =>
				pickNode(title.replace("…", ""), (nodeId) => {
					const act = use(nodeId);
					const choose = () => select({ kind: "node", id: nodeId });
					return act.step
						? {
								step: () => {
									choose();
									return act.step();
								},
							}
						: {
								run: () => {
									choose();
									act.run();
								},
							};
				}),
		};
	};
	const items: Item[] = [
		about("node-rename", "pen", "Rename node…", (id) => ({
			step: () =>
				nameStep(
					"Rename node",
					getState().ws.nodes[id]?.name ?? "",
					(text) => `Rename it to “${text}”`,
					(text) =>
						commit(updateNode(getState().ws, id, { name: text })),
				),
		})),
		about("node-desc", "pen", "Edit description", (id) => ({
			run: () => editInPanel(id, "node-desc"),
		})),
		{
			...about(
				"node-progress",
				"info",
				"Show progress",
				(id) => ({ run: () => openProgress(id) }),
				{ words: "done started percentage completion inside" },
			),
			why:
				selected && !derive(ws).ev.completion.has(selected)
					? "Nothing in it has a status."
					: undefined,
		},
	];
	if (node) {
		const labels = propertyLabels(ws, node);
		for (const type of types)
			for (const p of type.properties) {
				const label = labels.get(p.id)!;
				const text = formatValue(p, node.values[p.id]);
				items.push({
					id: `set-${p.id}`,
					title: `Set ${label}…`,
					detail: text || "empty",
					icon: "pen",
					words: `edit change property value ${type.name}${type.statusPropertyId === p.id ? " status" : ""}`,
					...setProperty(node.id, p, label),
				});
			}
	} else if (Object.values(ws.types).some((t) => t.properties.length))
		items.push(
			about("set", "pen", "Set status or another property…", (id) => ({
				step: () =>
					list(
						`Set a property of ${name(ws, id)}`,
						"Find a property",
						() => {
							const now = getState().ws;
							const n = now.nodes[id];
							const labels = propertyLabels(now, n);
							return nodeTypes(now, n).flatMap((t) =>
								t.properties.map((p) => ({
									id: p.id,
									title: labels.get(p.id)!,
									detail: n
										? formatValue(p, n.values[p.id])
										: "",
									words: t.name,
									...setProperty(id, p, labels.get(p.id)!),
								})),
							);
						},
					),
			})),
		);
	const typesOf = (id: string) =>
		nodeTypes(getState().ws, getState().ws.nodes[id]);
	if (Object.keys(ws.types).length) {
		if (!node || types.length < Object.keys(ws.types).length)
			items.push(
				about(
					"node-type-add",
					"types",
					"Add a type to node…",
					(id) => ({
						step: () =>
							pickType(
								`Add a type to ${name(ws, id)}`,
								() =>
									sortedTypes(getState().ws).filter(
										(t) => !typesOf(id).includes(t),
									),
								(t) => ({
									run: () =>
										commit(
											addNodeType(
												getState().ws,
												id,
												t.id,
											),
										),
								}),
							),
					}),
				),
			);
		if (!node || types.length)
			items.push(
				about(
					"node-type-remove",
					"types",
					"Remove a type from node…",
					(id) => ({
						step: () =>
							pickType(
								`Remove a type from ${name(ws, id)}`,
								() => typesOf(id),
								(t) => ({
									run: () =>
										change(
											removeNodeType(
												getState().ws,
												id,
												t.id,
											),
											`Removed ${typeName(t)} and its values`,
										),
								}),
							),
					}),
				),
			);
		if (types.length > 1)
			items.push(
				about("node-type-first", "up", "Put a type first…", (id) => ({
					step: () =>
						pickType(
							"Put first: it names the node and gives its status",
							() => typesOf(id).slice(1),
							(t) => ({
								run: () =>
									commit(
										putNodeTypeFirst(
											getState().ws,
											id,
											t.id,
										),
									),
							}),
						),
				})),
			);
	}
	items.push(
		about(
			"node-inside",
			"child",
			"Add a node inside",
			(id) => ({ run: () => createNode(id) }),
			{ words: "new create child contains" },
		),
		about(
			"node-home",
			"child",
			"Put node in another…",
			(id) => ({
				step: () =>
					otherEnd(id, getState().ws.relationships[CONTAINS]!, true),
			}),
			{ words: "home parent part of move" },
		),
	);
	const homeLinks = (id: string) => {
		const now = getState().ws;
		return (derive(now).idx.into.get(id) ?? []).filter(
			(l) => now.relationships[l.relationshipId]?.hides,
		);
	};
	if (!selected || homesOf(idx, selected).length)
		items.push(
			about(
				"node-out",
				"x",
				"Take node out of another…",
				(id) => ({
					step: () =>
						list(
							`Take ${name(ws, id)} out of …`,
							"Find a node",
							() =>
								homeLinks(id).map((l) => ({
									id: l.id,
									title: name(ws, l.from),
									run: () =>
										change(
											deleteLink(getState().ws, l.id),
											`Took it out of “${name(ws, l.from)}”`,
										),
								})),
						),
				}),
				{ words: "home parent remove" },
			),
		);
	items.push(
		about(
			"node-zoom",
			"fit",
			"Zoom to node",
			(id) => ({
				run: () => goTo(id),
			}),
			{ words: "reveal go to find" },
		),
		about(
			"node-only",
			"eye",
			"Show only node and its links",
			(id) => ({ run: () => showOnly([id]) }),
			{ keys: ["O"], words: "focus isolate" },
		),
	);
	if (choice.only && (!selected || !choice.only.includes(selected)))
		items.push(
			about("node-also", "eye", "Show node too", (id) => ({
				run: () => showOnly([...choice.only!, id]),
			})),
		);
	if (
		selected &&
		(shown.openable.has(selected) || shown.closable.has(selected))
	)
		items.push(
			about(
				"node-open",
				shown.openable.has(selected) ? "down" : "collapse",
				shown.openable.has(selected) ? "Open node" : "Close node",
				(id) => ({ run: () => toggleContents(id) }),
				{ keys: ["Enter"], words: "expand collapse contents" },
			),
		);
	if (node && endpointView(ws, node))
		items.push(
			about("node-spec", "expand", "Open endpoint’s full view", (id) => ({
				run: () => setState({ dialog: { kind: "endpoint", id } }),
			})),
		);
	items.push(
		about("node-openapi", "api", "Import OpenAPI into node", (id) => ({
			run: () => setState({ dialog: { kind: "openapi", targetId: id } }),
		})),
		about(
			"node-delete",
			"trash",
			"Delete node",
			(id) => ({
				run: () => removeNode(id),
			}),
			{ keys: ["Delete"], words: "remove" },
		),
	);
	return items;
}

// ——— Links ———

const linkText = (ws: Workspace, l: Link) =>
	`${name(ws, l.from)} ${wording(ws.relationships[l.relationshipId])} ${name(ws, l.to)}`;

function editLinkCommands(
	ws: Workspace,
	node: string | undefined,
	linkIds: string[],
): Item[] {
	const single = linkIds.length === 1 ? ws.links[linkIds[0]!] : undefined;
	/** The links to choose from: of the chosen line or node, or else all. */
	const choices = () => {
		const now = getState().ws;
		const all = Object.values(now.links);
		if (linkIds.length) return all.filter((l) => linkIds.includes(l.id));
		const own = all.filter((l) => l.from === node || l.to === node);
		return own.length ? own : all;
	};
	const about = (
		id: string,
		icon: IconName,
		title: string,
		use: (link: Link) => Act,
		more: Partial<Pick<Item, "keys" | "words">> = {},
	): Item => {
		const item = { id, icon, title, ...more };
		if (single)
			return { ...item, detail: linkText(ws, single), ...use(single) };
		return {
			...item,
			title: title.endsWith("…") ? title : `${title}…`,
			step: () =>
				list(title.replace("…", ""), "Find a link", () => {
					const now = getState().ws;
					return choices().map((l) => {
						const act = use(l);
						const choose = () =>
							select({ kind: "links", linkIds: [l.id] });
						return {
							id: l.id,
							title: linkText(now, l),
							detail: l.note,
							...(act.step
								? {
										step: () => {
											choose();
											return act.step();
										},
									}
								: {
										run: () => {
											choose();
											act.run();
										},
									}),
						};
					});
				}),
		};
	};
	const patch = (l: Link, p: Partial<Link>) => {
		const now = getState().ws;
		const why = whyNot(now, now.links[l.id] ?? l, p);
		if (why) showToast(why);
		else commit(updateLink(now, l.id, p));
	};
	const items: Item[] = [
		about(
			"link-rel",
			"link",
			"Change relationship of link…",
			(l) => ({
				step: () =>
					list(linkText(ws, l), "Find a relationship", () => {
						const now = getState().ws;
						return relationshipList(now).map((r) => ({
							id: r.id,
							title: wording(r),
							on: r.id === l.relationshipId,
							why:
								r.id === l.relationshipId
									? undefined
									: whyNot(now, l, { relationshipId: r.id }),
							run: () => {
								patch(l, { relationshipId: r.id });
								rememberRelationship(r.id);
							},
						}));
					}),
			}),
			{ words: "edit type kind" },
		),
		about(
			"link-note",
			"pen",
			"Edit note of link…",
			(l) => ({
				step: () => ({
					kind: "text",
					title: linkText(ws, l),
					value: l.note,
					hint: "Note",
					says: (text) =>
						text.trim()
							? `Set the note to “${text.trim()}”`
							: "Leave the note empty",
					act: (text) => ({
						run: () => patch(l, { note: text.trim() }),
					}),
				}),
			}),
			{ words: "comment description" },
		),
		about(
			"link-open",
			"eye",
			"Show both ends of link",
			(l) => ({
				run: () => reveal([l.id]),
			}),
			{ words: "go to reveal zoom select" },
		),
		about(
			"link-delete",
			"trash",
			"Delete link",
			(l) => ({
				run: () => removeLink(l.id),
			}),
			{
				words: "remove unlink disconnect",
				keys: single ? ["Delete"] : undefined,
			},
		),
	];
	if (!single) return items;
	const rel = ws.relationships[single.relationshipId];
	const { idx } = derive(ws);
	if (!rel?.bothWays)
		items.push(
			about(
				"link-turn",
				"swap",
				"Turn link around",
				(l) => ({
					run: () => patch(l, { from: l.to, to: l.from }),
				}),
				{ words: "reverse flip swap direction" },
			),
		);
	if (!rel?.hides)
		for (const end of ["from", "to"] as const) {
			const at = single[end];
			const ids = [...inside(idx, at)].filter((id) => id !== at);
			if (!ids.length) continue;
			items.push({
				id: `link-refine-${end}`,
				title: `Refine link: something inside ${name(ws, at)}…`,
				detail: linkText(ws, single),
				icon: "child",
				words: "rough move end",
				step: () =>
					list(
						`Instead of ${name(ws, at)}`,
						"Find a node inside it",
						() =>
							ids.map((id) => ({
								id,
								title: name(ws, id),
								detail: wayTo(idx, id)
									.map((a) => name(ws, a))
									.join(" › "),
								why: whyNot(ws, single, { [end]: id }),
								run: () => patch(single, { [end]: id }),
							})),
					),
			});
		}
	if (rel?.blocks && isRough(idx, single) && !single.roughAccepted)
		items.push(
			about("link-rough", "ok", "Keep rough link as is", (l) => ({
				run: () => patch(l, { roughAccepted: true }),
			})),
		);
	if (rel?.blocks)
		items.push(
			about(
				"link-rules",
				"pen",
				"Edit rules of link",
				() => ({
					run: () => {
						setState({ panelOpen: true });
						focusField("add-rule");
					},
				}),
				{ words: "add condition blocked" },
			),
		);
	items.push(
		about("link-only", "eye", "Show only the nodes of link", (l) => ({
			run: () => showOnly([l.from, l.to]),
		})),
	);
	return items;
}

// ——— The map ———

function mapCommands(ws: Workspace, controls: MapControls): Item[] {
	const state = getState();
	const { choice } = mapOf(ws, state.choice);
	const bottom = ws.levels.length;
	const levelItems = (use: (at: number) => Partial<Item> & Act): Item[] =>
		[...Array(bottom + 1).keys()].map((at) => ({
			id: levelId(ws, at),
			title: at < bottom ? `${at + 1}. ${levelName(ws, at)}` : "No level",
			...use(at),
		}));
	const pickLevel = (
		title: string,
		use: (at: number) => Partial<Item> & Act,
		withNone = true,
	) =>
		list(title, "Find a level", () =>
			levelItems(use).slice(0, withNone ? undefined : bottom),
		);
	const items: Item[] = [
		{
			id: "top",
			title: "Go back to the top level",
			icon: "up",
			keys: ["C"],
			words: "collapse reset home",
			run: toTopLevel,
		},
		{
			id: "fit",
			title: "Fit the map to the screen",
			icon: "fit",
			words: "zoom all",
			run: fitAll,
		},
		{
			id: "zoom-in",
			title: "Zoom in",
			icon: "plus",
			run: controls.zoomIn,
		},
		{
			id: "zoom-out",
			title: "Zoom out",
			icon: "minus",
			run: controls.zoomOut,
		},
	];
	if (choice.only) {
		items.push({
			id: "only-leave",
			title: "Leave “Show only”: back to the map",
			icon: "x",
			keys: ["Esc"],
			run: () => leaveOnly(true),
		});
		if (state.trail.some((c) => c.only))
			items.push({
				id: "only-previous",
				title: "Previous “Show only”",
				icon: "undo",
				words: "back",
				run: () => leaveOnly(),
			});
		if (choice.only.length > 1)
			items.push({
				id: "only-remove",
				title: "Remove a node from “Show only”…",
				icon: "x",
				step: () =>
					list("Remove from “Show only”", "Find a node", () =>
						choice.only!.map((id) => ({
							id,
							title: name(ws, id),
							run: () =>
								showOnly(choice.only!.filter((x) => x !== id)),
						})),
					),
			});
	}
	if (bottom)
		items.push(
			{
				id: "levels-all",
				title: "Show all levels",
				icon: "eye",
				run: () => chooseLevels({ downTo: ws.levels.at(-1)!.id }),
			},
			{
				id: "levels-down",
				title: "Show levels down to…",
				icon: "eye",
				words: "and above",
				step: () =>
					pickLevel(
						"Show this level and those above",
						(at) => ({
							run: () =>
								chooseLevels({ downTo: levelId(ws, at) }),
						}),
						false,
					),
			},
			{
				id: "levels-one",
				title: "Show only level…",
				icon: "eye",
				step: () =>
					pickLevel("Show only this level", (at) => ({
						run: () => chooseLevels({ only: [levelId(ws, at)] }),
					})),
			},
			{
				id: "levels-toggle",
				title: "Show or hide levels…",
				icon: "eye",
				words: "filter toggle",
				step: () =>
					pickLevel("Levels on the map", (at) => {
						const { choice: now } = mapOf(ws, getState().choice);
						return {
							on:
								!now.only &&
								chosenLevels(ws, now.levels).has(at),
							stay: true,
							run: () => toggleLevel(at),
						};
					}),
			},
		);
	const filters = [
		[
			"hiddenTypeIds",
			"type",
			sortedTypes(ws).map((t) => [t.id, typeName(t)]),
		],
		[
			"hiddenRelationshipIds",
			"relationship",
			relationshipList(ws).map((r) => [r.id, wording(r)]),
		],
	] as const;
	for (const [key, what, all] of filters) {
		if (!all.length) continue;
		items.push(
			{
				id: `${what}-toggle`,
				title: `Show or hide ${what}s…`,
				icon: "eye",
				words: "filter toggle",
				step: () =>
					list(
						`${what === "type" ? "Types" : "Relationships"} on the map`,
						`Find a ${what}`,
						() =>
							all.map(([id, title]) => ({
								id: id!,
								title: title!,
								on: !getState().choice[key].includes(id!),
								stay: true,
								run: () => toggleFilter(key, id!),
							})),
					),
			},
			{
				id: `${what}-only`,
				title: `Show only ${what}…`,
				icon: "eye",
				words: "filter",
				step: () =>
					list(`Show only this ${what}`, `Find a ${what}`, () =>
						all.map(([id, title]) => ({
							id: id!,
							title: title!,
							run: () => filterOnly(key, id!),
						})),
					),
			},
		);
	}
	if (choice.hiddenTypeIds.length || choice.hiddenRelationshipIds.length)
		items.push({
			id: "filters-clear",
			title: "Clear filters",
			icon: "x",
			words: "reset show all types relationships",
			run: clearFilters,
		});
	for (const [mode, title, what] of LINE_MODES)
		items.push({
			id: `lines-${mode}`,
			title: `Lines: ${title.toLowerCase()}`,
			detail: what,
			icon: "link",
			on: choice.lines === mode,
			words: "show hide",
			run: () => setState({ choice: { ...choice, lines: mode } }),
		});
	return [...items, ...viewCommands(ws)];
}

function viewCommands(ws: Workspace): Item[] {
	const { choice } = mapOf(ws, getState().choice);
	const current = viewOf(ws, choice);
	const pick = (title: string, views: View[], use: (v: View) => Act) =>
		list(title, "Find a view", () =>
			views.map((v) => ({
				id: v.id,
				title: v.name || "Unnamed",
				on: v === current && !choice.only,
				...use(v),
			})),
		);
	const items: Item[] = [];
	if (ws.views.length)
		items.push({
			id: "view-open",
			title: "Open view…",
			icon: "ws",
			words: "switch saved",
			step: () =>
				pick("Open view", ws.views, (v) => ({
					run: () => openView(v),
				})),
		});
	if (!current && !choice.only)
		items.push({
			id: "view-save",
			title: "Save this view…",
			icon: "plus",
			words: "new create",
			run: () => setState({ dialog: { kind: "view" } }),
		});
	if (!ws.views.length) return items;
	const others = ws.views.filter((v) => v !== current);
	if (!choice.only && others.length)
		items.push({
			id: "view-update",
			title: "Update view to what is shown now…",
			icon: "ws",
			step: () =>
				pick("Update view", others, (v) => ({
					run: () =>
						change(
							setViewChoice(getState().ws, v.id, choice),
							`Updated the view “${v.name}”`,
						),
				})),
		});
	items.push(
		{
			id: "view-rename",
			title: "Rename view…",
			icon: "pen",
			step: () =>
				pick("Rename view", ws.views, (v) => ({
					run: () => setState({ dialog: { kind: "view", id: v.id } }),
				})),
		},
		{
			id: "view-delete",
			title: "Delete view…",
			icon: "trash",
			words: "remove",
			step: () =>
				pick("Delete view", ws.views, (v) => ({
					run: () =>
						change(
							deleteView(getState().ws, v.id),
							`Deleted the view “${v.name}”`,
						),
				})),
		},
	);
	return items;
}

// ——— Levels, types and relationships ———

function levelCommands(ws: Workspace): Item[] {
	const pick = (title: string, use: (l: Level, at: number) => Act) =>
		list(title, "Find a level", () =>
			ws.levels.map((l, i) => ({
				id: l.id,
				title: `${i + 1}. ${levelName(ws, i)}`,
				...use(l, i),
			})),
		);
	const items: Item[] = [
		{
			id: "level-edit",
			title: "Edit levels",
			icon: "types",
			keys: ["T"],
			words: "model",
			run: () => openModel("levels"),
		},
		{
			id: "level-new",
			title: "New level…",
			icon: "plus",
			words: "add create",
			step: () =>
				nameStep(
					"New level, below the others",
					"",
					(text) => `Add the level “${text}”`,
					(text) =>
						change(
							addLevel(getState().ws, text)[0],
							`Added the level “${text}”`,
						),
				),
		},
	];
	if (!ws.levels.length) return items;
	items.push({
		id: "level-rename",
		title: "Rename level…",
		icon: "pen",
		step: () =>
			pick("Rename level", (l, i) => ({
				step: () =>
					nameStep(
						`Rename ${levelName(ws, i)}`,
						l.name,
						(text) => `Rename it to “${text}”`,
						(text) =>
							change(
								renameLevel(getState().ws, l.id, text),
								`Renamed the level to “${text}”`,
							),
					),
			})),
	});
	if (ws.levels.length > 1)
		items.push({
			id: "level-move",
			title: "Move level…",
			icon: "grip",
			words: "reorder order up down",
			step: () =>
				pick("Move level", (l, from) => ({
					step: () =>
						list(
							`Move ${levelName(ws, from)} to …`,
							"Find a place",
							() =>
								ws.levels.flatMap((_, to) =>
									to === from
										? []
										: [
												{
													id: String(to),
													title:
														to === 0
															? "The top"
															: to ===
																  ws.levels
																		.length -
																		1
																? "The bottom"
																: `Just ${to < from ? "above" : "below"} ${levelName(ws, to)}`,
													detail: `level ${to + 1}`,
													run: () =>
														change(
															moveLevel(
																getState().ws,
																l.id,
																to,
															),
															`Moved ${levelName(ws, from)}`,
														),
												},
											],
								),
						),
				})),
		});
	items.push({
		id: "level-delete",
		title: "Delete level…",
		icon: "trash",
		words: "remove",
		step: () =>
			pick("Delete level: its types move to No level", (l, i) => ({
				run: () =>
					change(
						deleteLevel(getState().ws, l.id),
						`Deleted the level “${levelName(ws, i)}”`,
					),
			})),
	});
	return items;
}

function typeCommands(ws: Workspace): Item[] {
	const all = () => sortedTypes(getState().ws);
	const items: Item[] = [
		{
			id: "type-new",
			title: "New type…",
			icon: "plus",
			words: "add create",
			step: () =>
				nameStep(
					"New type",
					"",
					(text) => `Make the type “${text}” and edit it`,
					(text) => {
						const [next, id] = addType(getState().ws, text);
						commit(next);
						openModel("types", id);
					},
				),
		},
	];
	if (!all().length) return items;
	items.push(
		{
			id: "type-edit",
			title: "Edit type…",
			icon: "types",
			words: "model properties options status",
			step: () =>
				pickType("Edit type", all, (t) => ({
					run: () => openModel("types", t.id),
				})),
		},
		{
			id: "type-rename",
			title: "Rename type…",
			icon: "pen",
			step: () =>
				pickType("Rename type", all, (t) => ({
					step: () =>
						nameStep(
							`Rename ${typeName(t)}`,
							t.name,
							(text) => `Rename it to “${text}”`,
							(text) =>
								change(
									updateType(getState().ws, t.id, {
										name: text,
									}),
									`Renamed the type to “${text}”`,
								),
						),
				})),
		},
		{
			id: "type-property",
			title: "Add a property to type…",
			icon: "plus",
			words: "new field create",
			step: () =>
				pickType("Add a property to type", all, (t) => ({
					step: () => newProperty(t),
				})),
		},
	);
	if (ws.levels.length)
		items.push({
			id: "type-level",
			title: "Put type on a level…",
			icon: "types",
			words: "set change move",
			step: () =>
				pickType("Put type on a level", all, (t) => ({
					step: () =>
						list(`Level of ${typeName(t)}`, "Find a level", () =>
							[...ws.levels, undefined].map((l, i) => ({
								id: l?.id ?? NO_LEVEL,
								title: l
									? `${i + 1}. ${levelName(ws, i)}`
									: "No level",
								on: t.levelId === l?.id,
								run: () =>
									change(
										setTypeLevel(
											getState().ws,
											t.id,
											l?.id,
										),
										`${typeName(t)} is now on ${l ? levelName(ws, i) : "no level"}`,
									),
							})),
						),
				})),
		});
	items.push(
		{
			id: "type-default",
			title: "Choose the types that new nodes get…",
			icon: "types",
			words: "default add to new nodes",
			step: () =>
				list("Types that new nodes get", "Find a type", () =>
					all().map((t) => ({
						id: t.id,
						title: typeName(t),
						on: t.addToNew === true,
						stay: true,
						run: () =>
							commit(
								updateType(getState().ws, t.id, {
									addToNew: !t.addToNew || undefined,
								}),
							),
					})),
				),
		},
		{
			id: "type-to-all",
			title: "Add type to all nodes…",
			icon: "types",
			step: () =>
				pickType(
					"Add to every node that doesn’t have it",
					all,
					(t) => ({
						run: () =>
							change(
								addTypeToAll(getState().ws, t.id),
								`Added ${typeName(t)} to all nodes`,
							),
					}),
				),
		},
		{
			id: "type-delete",
			title: "Delete type…",
			icon: "trash",
			words: "remove",
			step: () =>
				pickType("Delete type, and its values", all, (t) => ({
					run: () =>
						change(
							deleteType(getState().ws, t.id),
							`Deleted the type “${typeName(t)}”`,
						),
				})),
		},
	);
	return items;
}

/** Asks for the name and the kind of a new property. */
function newProperty(type: NodeType): Step {
	return {
		kind: "text",
		title: `New property of ${typeName(type)}`,
		value: "",
		hint: "Name",
		says: (text) => `Add “${text}”, and choose its kind`,
		problem: (text) =>
			needsName(text) ??
			(type.properties.some((p) => p.name.trim() === text.trim())
				? "Another property has this name."
				: undefined),
		act: (text) => ({
			step: () =>
				list(`Kind of ${text.trim()}`, "Find a kind", () =>
					KINDS.map((kind) => ({
						id: kind,
						title: KIND_LABEL[kind],
						run: () => {
							const [added, id] = addProperty(
								getState().ws,
								type.id,
								kind,
							);
							change(
								updateProperty(added, type.id, id, {
									name: text.trim(),
								}),
								`Added “${text.trim()}” to ${typeName(type)}`,
							);
							// Its options are still to be named.
							if (hasOptions(kind)) {
								setState({ toast: null });
								openModel("types", type.id);
							}
						},
					})),
				),
		}),
	};
}

function relationshipCommands(ws: Workspace): Item[] {
	const pick = (
		title: string,
		use: (r: Relationship) => Act,
		rels = relationshipList(ws),
	) =>
		list(title, "Find a relationship", () =>
			rels.map((r) => ({
				id: r.id,
				title: wording(r),
				detail: plural(linksOf(ws, r.id).length, "link"),
				...use(r),
			})),
		);
	const own = relationshipList(ws).filter((r) => !isBuiltIn(r.id));
	const items: Item[] = [
		{
			id: "rel-new",
			title: "New relationship…",
			icon: "plus",
			words: "add create link type kind",
			step: () =>
				nameStep(
					"New relationship",
					"",
					(text) => `Make “${text}” and edit it`,
					(text) => {
						const [next, id] = addRelationship(getState().ws, text);
						commit(next);
						openModel("relationships", id);
					},
				),
		},
		{
			id: "rel-edit",
			title: "Edit relationship…",
			icon: "types",
			words: "model rules line colour color",
			step: () =>
				pick("Edit relationship", (r) => ({
					run: () => openModel("relationships", r.id),
				})),
		},
		{
			id: "rel-rename",
			title: "Rename relationship…",
			icon: "pen",
			step: () =>
				pick("Rename relationship", (r) => ({
					step: () =>
						nameStep(
							`Rename “${wording(r)}”`,
							r.name,
							(text) => `Rename it to “${text}”`,
							(text) => {
								const next = updateRelationship(
									getState().ws,
									r.id,
									{ name: text },
								);
								if (!("ids" in next))
									change(
										next,
										`Renamed the relationship to “${text}”`,
									);
							},
						),
				})),
		},
	];
	if (own.length)
		items.push({
			id: "rel-delete",
			title: "Delete relationship…",
			icon: "trash",
			words: "remove",
			step: () =>
				pick(
					"Delete relationship, and its links",
					(r) => ({
						run: () =>
							change(
								deleteRelationship(getState().ws, r.id),
								`Deleted “${wording(r)}” and ${plural(linksOf(ws, r.id).length, "link")}`,
							),
					}),
					own,
				),
		});
	return items;
}

// ——— Workspaces and the app ———

function workspaceCommands(): Item[] {
	const { workspaces, ws, hasOld } = getState();
	const dialog = (
		kind:
			| "newWorkspace"
			| "renameWorkspace"
			| "deleteWorkspace"
			| "deleteOld"
			| "openapi",
	) => ({ run: () => setState({ dialog: { kind } }) });
	const items: Item[] = [];
	if (workspaces.length > 1)
		items.push({
			id: "ws-switch",
			title: "Switch workspace…",
			icon: "ws",
			words: "open",
			step: () =>
				list("Switch workspace", "Find a workspace", () =>
					workspaces.map((w) => ({
						id: w.id,
						title: w.name,
						detail: plural(w.nodeCount, "node"),
						on: w.id === ws.id,
						run: () => void switchWorkspace(w.id),
					})),
				),
		});
	items.push(
		{
			id: "ws-new",
			title: "New workspace",
			icon: "plus",
			words: "add create",
			...dialog("newWorkspace"),
		},
		{
			id: "ws-rename",
			title: "Rename workspace",
			icon: "pen",
			...dialog("renameWorkspace"),
		},
		{
			id: "ws-duplicate",
			title: "Duplicate workspace",
			icon: "copy",
			words: "copy",
			run: () => void duplicateCurrent(),
		},
		{
			id: "ws-sample",
			title: "Open sample workspace",
			icon: "ws",
			words: "example demo",
			run: () => void openSample(),
		},
		{
			id: "ws-export",
			title: "Export workspace as JSON",
			icon: "download",
			words: "save file download",
			run: exportCurrent,
		},
		{
			id: "ws-import",
			title: "Import JSON as new workspace",
			icon: "upload",
			words: "open file upload",
			run: pickImportFile,
		},
		{
			id: "ws-openapi",
			title: "Import OpenAPI spec",
			icon: "api",
			words: "swagger",
			...dialog("openapi"),
		},
		{
			id: "ws-ai",
			title: "Copy instructions for AI",
			icon: "copy",
			words: "agent guide",
			run: () => void copyAgentGuide(),
		},
		{
			id: "ws-delete",
			title: "Delete workspace",
			icon: "trash",
			words: "remove",
			...dialog("deleteWorkspace"),
		},
	);
	if (hasOld)
		items.push(
			{
				id: "old-export",
				title: "Export old copy",
				icon: "download",
				words: "before levels upgrade",
				run: () => void exportOld(),
			},
			{
				id: "old-delete",
				title: "Delete old copy",
				icon: "trash",
				words: "before levels upgrade",
				...dialog("deleteOld"),
			},
		);
	return items;
}

function appCommands(): Item[] {
	const s = getState();
	const items: Item[] = [];
	if (s.past.length)
		items.push({
			id: "undo",
			title: "Undo",
			icon: "undo",
			keys: [MOD, "Z"],
			run: undo,
		});
	if (s.future.length)
		items.push({
			id: "redo",
			title: "Redo",
			icon: "redo",
			keys: [MOD, "Shift", "Z"],
			run: redo,
		});
	if (hasSelection(s))
		items.push({
			id: "panel",
			title: s.panelOpen ? "Hide side panel" : "Show side panel",
			icon: "panel",
			keys: ["\\"],
			run: togglePanel,
		});
	items.push(
		{
			id: "chrome",
			title: s.chromeHidden
				? "Show toolbar and controls"
				: "Hide toolbar and controls",
			icon: "expand",
			keys: ["F"],
			words: "full screen",
			run: toggleChrome,
		},
		{
			id: "keys",
			title: "Keyboard shortcuts",
			icon: "keyboard",
			keys: ["?"],
			words: "help",
			run: () => setState({ dialog: { kind: "shortcuts" } }),
		},
	);
	return items;
}

/** Everything that can be done now, by what it is about. */
export function commands(
	controls: MapControls,
): { title: string; items: Item[] }[] {
	const { ws, selection } = getState();
	const node =
		selection?.kind === "node" && ws.nodes[selection.id]
			? selection.id
			: undefined;
	const linkIds =
		selection?.kind === "links"
			? selection.linkIds.filter((id) => ws.links[id])
			: [];
	const create: Item[] = [
		{
			id: "node-new",
			title: "New node",
			icon: "plus",
			keys: ["N"],
			words: "add create",
			run: () => createNode(),
		},
	];
	if (Object.keys(ws.types).length)
		create.push({
			id: "node-new-type",
			title: "New node of type…",
			icon: "plus",
			words: "add create",
			step: () =>
				pickType(
					"New node of type",
					() => sortedTypes(getState().ws),
					(t) => ({ run: () => createNode(undefined, t.id) }),
				),
		});
	const some = Object.keys(ws.nodes).length > 0;
	const nodes = {
		title: "Node",
		items: some ? nodeCommands(ws, node) : [],
	};
	const links = {
		title: "Link",
		items: Object.keys(ws.links).length
			? editLinkCommands(ws, node, linkIds)
			: [],
	};
	return [
		// What is selected comes first.
		...(node ? [nodes] : linkIds.length ? [links] : []),
		{
			title: "Create",
			items: [...create, ...(some ? linkCommands(ws, node) : [])],
		},
		...(node ? [links] : linkIds.length ? [nodes] : [nodes, links]),
		{ title: "Map", items: some ? mapCommands(ws, controls) : [] },
		{ title: "Levels", items: levelCommands(ws) },
		{ title: "Types", items: typeCommands(ws) },
		{ title: "Relationships", items: relationshipCommands(ws) },
		{ title: "Workspace", items: workspaceCommands() },
		{ title: "App", items: appCommands() },
	].filter((g) => g.items.length);
}
