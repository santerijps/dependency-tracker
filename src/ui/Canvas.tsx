import {
	Background,
	BackgroundVariant,
	getBezierPath,
	Panel,
	Position,
	ReactFlow,
	useReactFlow,
	useViewport,
	type Edge,
	type Node,
} from "@xyflow/react";
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import {
	attachedEdges,
	childrenOf,
	visibleEdges,
	visibleNodes,
	type VisibleEdge,
} from "../model/graph";
import { layoutLatest, type Box, type LayoutInput } from "../layout/layout";
import type { Workspace } from "../model/types";
import {
	collapseAll,
	getState,
	link,
	openGroups,
	linkClick,
	select,
	setState,
	toggleExpand,
	useDerived,
	useStore,
} from "../state/store";
import { EmptyState, LinkHint } from "./chrome";
import { EdgeMarkers, LinkEdge, labelWidth, type LinkEdgeData } from "./edges";
import { Icon } from "./icons";
import { placeLabels, type LabelledPath, type Rect } from "./labels";
import {
	BarNode,
	CardNode,
	CellNode,
	cardSize,
	cellHeight,
	cellWidth,
	headerWidth,
	type PlaceData,
} from "./nodes";

const nodeTypes = { card: CardNode, bar: BarNode, cell: CellNode };
const edgeTypes = { link: LinkEdge };
const ANIMATION_MS = 180;

function reducedMotion(): boolean {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/** Moves boxes from where they are to where the layout put them. */
function useAnimatedBoxes(
	target: Map<string, Box> | undefined,
	onSettled: () => void,
	current: { current: Map<string, Box> | undefined },
) {
	const [boxes, setBoxes] = useState<Map<string, Box>>();
	const settled = useRef(onSettled);
	settled.current = onSettled;
	useEffect(() => {
		if (!target) return;
		const from = current.current;
		if (!from || reducedMotion()) {
			current.current = target;
			setBoxes(target);
			settled.current();
			return;
		}
		const start = performance.now();
		let frame = 0;
		const step = (now: number) => {
			const t = Math.min(1, (now - start) / ANIMATION_MS);
			const ease = 1 - (1 - t) ** 3;
			const next = new Map<string, Box>();
			for (const [id, to] of target) {
				const was = from.get(id);
				next.set(
					id,
					was
						? {
								...to,
								x: lerp(was.x, to.x, ease),
								y: lerp(was.y, to.y, ease),
								width: lerp(was.width, to.width, ease),
								height: lerp(was.height, to.height, ease),
							}
						: to,
				);
			}
			// The very same map at the end, so that others can tell it has settled.
			const drawn = t < 1 ? next : target;
			current.current = drawn;
			setBoxes(drawn);
			if (t < 1) frame = requestAnimationFrame(step);
			else settled.current();
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [target, current]);
	return boxes;
}

/** A node's position on the canvas, adding up its parents' offsets. */
function absolute(ws: Workspace, boxes: Map<string, Box>, id: string) {
	let x = 0;
	let y = 0;
	let at: string | undefined = id;
	while (at) {
		const box = boxes.get(at);
		if (!box) return undefined;
		x += box.x;
		y += box.y;
		at = ws.nodes[at]?.parentId;
		if (at && !boxes.has(at)) break;
	}
	return { x, y };
}

/**
 * Room to leave around what is zoomed to, as a percentage of the canvas. On a narrow
 * screen the side panel lies over the canvas, so its width is left free as well.
 */
function fitPadding(percent: number) {
	const canvas = document.querySelector(".canvas")?.getBoundingClientRect();
	const panel = document
		.querySelector("aside.panel")
		?.getBoundingClientRect();
	const covered =
		canvas && panel ? Math.max(0, canvas.right - panel.left) : 0;
	const side = ((canvas?.width ?? 0) - covered) * (percent / 100);
	return {
		y: `${percent}%`,
		left: `${side}px`,
		right: `${side + covered}px`,
	} as const;
}

/** Half the height of an open node's header, where its links start and end. */
const HEADER_MIDDLE = 22;

/** How far along each link its label goes, once everything is in place. */
function labelSpots(
	ws: Workspace,
	boxes: Map<string, Box> | undefined,
	edges: VisibleEdge[],
): Map<string, number> {
	if (!boxes) return new Map();
	const rects = new Map<string, Rect>();
	const closed: Rect[] = [];
	for (const [id, box] of boxes) {
		const at = absolute(ws, boxes, id);
		if (!at) continue;
		const rect = { ...at, width: box.width, height: box.height };
		rects.set(id, rect);
		if (!box.open) closed.push(rect);
	}
	const middle = (id: string, r: Rect) =>
		r.y + (boxes.get(id)?.open ? HEADER_MIDDLE : r.height / 2);
	const links: LabelledPath[] = [];
	for (const e of edges) {
		const from = rects.get(e.from);
		const to = rects.get(e.to);
		if (!from || !to) continue;
		const [path] = getBezierPath({
			sourceX: from.x + from.width,
			sourceY: middle(e.from, from),
			sourcePosition: Position.Right,
			targetX: to.x,
			targetY: middle(e.to, to),
			targetPosition: Position.Left,
		});
		links.push({ id: e.id, path, width: labelWidth(ws, e) });
	}
	return placeLabels(links, closed);
}

function ZoomControls() {
	const { zoomIn, zoomOut, fitView } = useReactFlow();
	const { zoom } = useViewport();
	const anyOpen = useStore((s) => openGroups(s).length > 0);
	return (
		<div class="zoom">
			<button
				type="button"
				class="btn ic"
				aria-label="Zoom in"
				onClick={() => zoomIn({ duration: 150 })}
			>
				<Icon name="plus" />
			</button>
			<small aria-live="polite">{Math.round(zoom * 100)}%</small>
			<button
				type="button"
				class="btn ic"
				aria-label="Zoom out"
				onClick={() => zoomOut({ duration: 150 })}
			>
				<Icon name="minus" />
			</button>
			<button
				type="button"
				class="btn ic"
				aria-label="Fit to screen"
				onClick={() =>
					fitView({ padding: fitPadding(7), duration: 200 })
				}
			>
				<Icon name="fit" />
			</button>
			<button
				type="button"
				class="btn ic sep"
				aria-label="Collapse all"
				title={anyOpen ? "Collapse all (C)" : "Nothing is expanded"}
				disabled={!anyOpen}
				onClick={collapseAll}
			>
				<Icon name="collapse" />
			</button>
		</div>
	);
}

/**
 * What covers what. Open nodes are at the bottom, at their depth, so links show
 * on top of them; closed ones hide the links that pass behind. The links of the
 * node in focus come out on top, so they can be followed all the way. Labels fit
 * in between, see .edge-label in styles.css.
 */
const LAYER = { link: 1000, closed: 2000, raisedLink: 3000 };

function Summary() {
	const { ev } = useDerived();
	let warnings = 0;
	for (const s of ev.links.values()) if (s === "warning") warnings++;
	return (
		<div class="summary" role="status">
			{ev.blocked.size > 0 && (
				<span class="pill block">
					<Icon name="blocked" />
					{ev.blocked.size} blocked
				</span>
			)}
			{warnings > 0 && (
				<span class="pill warn">
					<Icon name="warn" />
					{warnings} {warnings === 1 ? "warning" : "warnings"}
				</span>
			)}
		</div>
	);
}

export function Canvas() {
	const chromeHidden = useStore((s) => s.chromeHidden);
	const { ws, idx } = useDerived();
	const expanded = useStore((s) => s.expanded);
	const selection = useStore((s) => s.selection);
	const focus = useStore((s) => s.focus);
	const linking = useStore((s) => s.linking !== null);
	const [connecting, setConnecting] = useState(false);
	const [hovered, setHovered] = useState<string>();
	const { fitView, getViewport, setViewport } = useReactFlow();

	const visible = useMemo(() => visibleNodes(idx, expanded), [idx, expanded]);
	const edges = useMemo(
		() => visibleEdges(ws, new Set(visible)),
		[ws, visible],
	);

	// Where nodes are drawn right now, for keeping the anchor in place.
	const current = useRef<Map<string, Box> | undefined>(undefined);

	// Text is measured to size nodes, so measure again once the fonts are in.
	const [fontsReady, setFontsReady] = useState(false);
	useEffect(() => {
		void document.fonts?.ready.then(() => setFontsReady(true));
	}, []);

	// What the layout needs, and a key that changes only when the result could.
	// Edits that leave sizes and structure alone (typing a name, most status
	// changes) skip the layout entirely.
	const layoutInput = useMemo(() => {
		void fontsReady; // not read, but the sizes below change with it
		const groups = new Set(
			visible.filter(
				(id) => expanded.has(id) && childrenOf(idx, id).length,
			),
		);
		const cards = new Map(visible.map((id) => [id, cardSize(ws, id)]));
		const input: LayoutInput = {
			nodes: visible,
			parentOf: (id) => ws.nodes[id]?.parentId,
			expanded: groups,
			cardSize: (id) => cards.get(id) ?? cardSize(ws, id),
			hasChildren: (id) => childrenOf(idx, id).length > 0,
			headerWidth: (id) => headerWidth(ws, id),
			cellWidth: (id) => cellWidth(ws, id),
			cellHeight: (id, width) => cellHeight(ws, id, width),
			edges,
		};
		const key = [
			visible
				.map((id) => {
					const card = cards.get(id)!;
					const parentId = ws.nodes[id]?.parentId ?? "";
					// Only nodes inside another, and open ones, are bars or cells.
					// A cell's height at no width at all covers all but the wrapping
					// of its name, which its header width follows.
					const inside =
						parentId || groups.has(id)
							? `,${headerWidth(ws, id)},${cellWidth(ws, id)},${cellHeight(ws, id, 0)}`
							: "";
					const kids = childrenOf(idx, id).length ? "*" : "";
					return `${id}<${parentId}${groups.has(id) ? "+" : kids}${card.width}x${card.height}${inside}`;
				})
				.join(" "),
			edges.map((e) => e.id).join(" "),
		].join("|");
		return { input, key };
	}, [ws, idx, visible, edges, expanded, fontsReady]);
	const inputRef = useRef(layoutInput.input);
	inputRef.current = layoutInput.input;

	// Run the layout whenever what is drawn changes size or shape.
	const [target, setTarget] = useState<Map<string, Box>>();
	useEffect(() => {
		let cancelled = false;
		layoutLatest(inputRef.current).then((boxes) => {
			if (cancelled || !boxes) return;
			const { ws } = getState();
			// Shift the view so the node that was expanded or collapsed stays put.
			const { anchor } = getState();
			const before =
				anchor &&
				current.current &&
				absolute(ws, current.current, anchor);
			const after = anchor && absolute(ws, boxes, anchor);
			if (before && after) {
				const vp = getViewport();
				setViewport(
					{
						x: vp.x - (after.x - before.x) * vp.zoom,
						y: vp.y - (after.y - before.y) * vp.zoom,
						zoom: vp.zoom,
					},
					{ duration: reducedMotion() ? 0 : ANIMATION_MS },
				);
			}
			setState({ anchor: null });
			setTarget(boxes);
		});
		return () => {
			cancelled = true;
		};
	}, [layoutInput.key, getViewport, setViewport]);

	// Zoom requests, and fitting everything the first time, wait for the layout to
	// settle and then for React Flow to place the nodes: sooner, they would aim at
	// where the nodes were during the animation.
	const fitted = useRef(false);
	const handledFocus = useRef(0);
	const zoomWhenPlaced = useCallback(() => {
		setTimeout(() => {
			const f = getState().focus;
			if (!fitted.current) {
				fitted.current = true;
				fitView({ padding: fitPadding(6), maxZoom: 1 });
			} else if (f && f.seq !== handledFocus.current) {
				handledFocus.current = f.seq;
				fitView({
					nodes: f.ids.map((id) => ({ id })),
					padding: fitPadding(12),
					duration: reducedMotion() ? 0 : 300,
					maxZoom: 1,
				});
			}
		}, 50);
	}, [fitView]);
	const boxes = useAnimatedBoxes(target, zoomWhenPlaced, current);
	// A request with no layout change (e.g. "Zoom to path") has nothing to wait for.
	useEffect(() => {
		if (!focus || focus.seq === handledFocus.current) return;
		if (!boxes || boxes !== target) return;
		if (focus.ids.every((id) => boxes.has(id) && visible.includes(id)))
			zoomWhenPlaced();
	}, [focus, boxes, target, visible, zoomWhenPlaced]);

	const spots = useMemo(
		() => labelSpots(ws, target, edges),
		[ws, target, edges],
	);

	const selectedLinks =
		selection?.kind === "links" ? new Set(selection.linkIds) : undefined;
	const highlightedNodes = new Set<string>();
	const highlightedEdges = new Set<string>();
	if (selectedLinks) {
		for (const e of edges) {
			if (e.linkIds.some((id) => selectedLinks.has(id))) {
				highlightedEdges.add(e.id);
				highlightedNodes.add(e.from);
				highlightedNodes.add(e.to);
			}
		}
	}
	const dimming = highlightedEdges.size > 0;

	// Pointing at a node, or selecting it, fades the links it has no part in. A
	// node without links fades nothing, and a selected link path comes first.
	const about =
		dimming || linking || connecting
			? undefined
			: (hovered ??
				(selection?.kind === "node" ? selection.id : undefined));
	const attached = useMemo(
		() => (about ? attachedEdges(ws, edges, about) : new Set<string>()),
		[ws, edges, about],
	);

	// Hand React Flow the same object for a node or edge that has not changed,
	// so it keeps its measurements instead of re-mounting every node to measure.
	const nodeCache = useRef(new Map<string, Node>());
	const edgeCache = useRef(new Map<string, Edge<LinkEdgeData>>());
	const rfNodes: Node[] = [];
	if (boxes) {
		const nextCache = new Map<string, Node>();
		for (const id of visible) {
			const box = boxes.get(id);
			const node = ws.nodes[id];
			if (!box || !node) continue;
			const { open, fit, right, depth, corner } = box;
			const parentId =
				node.parentId && boxes.has(node.parentId)
					? node.parentId
					: undefined;
			const hl = highlightedNodes.has(id);
			const type =
				open || fit === "bar"
					? "bar"
					: fit === "cell"
						? "cell"
						: "card";
			const selected = selection?.kind === "node" && selection.id === id;
			const className = `${hl ? "hl" : ""}${dimming && !hl && !open ? " dim" : ""}`;
			const prev = nodeCache.current.get(id);
			const same =
				prev &&
				prev.type === type &&
				prev.data.open === open &&
				prev.data.fit === fit &&
				prev.data.right === right &&
				prev.data.corner === corner &&
				prev.data.depth === depth &&
				prev.position.x === box.x &&
				prev.position.y === box.y &&
				prev.parentId === parentId &&
				prev.width === box.width &&
				prev.height === box.height &&
				prev.selected === selected &&
				prev.className === className &&
				prev.ariaLabel === node.name;
			const rfNode: Node = same
				? prev
				: {
						id,
						type,
						position: { x: box.x, y: box.y },
						parentId,
						data: {
							open,
							fit,
							right,
							depth,
							corner,
						} satisfies PlaceData,
						width: box.width,
						height: box.height,
						// The size is known from the layout; saying so keeps React Flow
						// from re-measuring (and so mounting) every node on each change.
						measured: { width: box.width, height: box.height },
						style: { width: box.width, height: box.height },
						zIndex: open ? (depth ?? 0) : LAYER.closed,
						draggable: false,
						selected,
						className,
						ariaLabel: node.name,
					};
			nextCache.set(id, rfNode);
			rfNodes.push(rfNode);
		}
		nodeCache.current = nextCache;
	}
	const nextEdgeCache = new Map<string, Edge<LinkEdgeData>>();
	const rfEdges: Edge<LinkEdgeData>[] = [];
	for (const e of edges) {
		if (!boxes?.has(e.from) || !boxes.has(e.to)) continue;
		const highlighted = highlightedEdges.has(e.id);
		const raised = highlighted || attached.has(e.id);
		const dimmed = (dimming || attached.size > 0) && !raised;
		const cached = edgeCache.current.get(e.id);
		const prev = cached?.data;
		const labelAt = spots.get(e.id) ?? 0.5;
		const same =
			prev &&
			prev.labelAt === labelAt &&
			prev.raised === raised &&
			prev.highlighted === highlighted &&
			prev.dimmed === dimmed &&
			prev.edge.rolledUp === e.rolledUp &&
			prev.edge.linkIds.join() === e.linkIds.join();
		const rfEdge: Edge<LinkEdgeData> = same
			? cached
			: {
					id: e.id,
					source: e.from,
					target: e.to,
					type: "link",
					selectable: false,
					zIndex: raised ? LAYER.raisedLink : LAYER.link,
					data: { edge: e, highlighted, raised, dimmed, labelAt },
				};
		nextEdgeCache.set(e.id, rfEdge);
		rfEdges.push(rfEdge);
	}
	edgeCache.current = nextEdgeCache;

	return (
		<div
			class={`canvas${linking ? " linking" : ""}${connecting ? " connecting" : ""}`}
		>
			<EdgeMarkers />
			<ReactFlow
				nodes={rfNodes}
				edges={rfEdges}
				nodeTypes={nodeTypes}
				edgeTypes={edgeTypes}
				nodesDraggable={false}
				nodesConnectable
				connectionRadius={24}
				onConnectStart={() => setConnecting(true)}
				onConnectEnd={() => setConnecting(false)}
				onConnect={(c) => {
					if (c.source && c.target) link(c.source, c.target);
				}}
				// LAYER alone decides: by default React Flow lifts selected nodes, and
				// links that end inside an open node.
				zIndexMode="manual"
				elevateNodesOnSelect={false}
				onNodeMouseEnter={(_, n) => setHovered(n.id)}
				onNodeMouseLeave={() => setHovered(undefined)}
				elementsSelectable
				minZoom={0.1}
				maxZoom={2}
				onlyRenderVisibleElements
				proOptions={{ hideAttribution: true }}
				onNodeClick={(_, n) => {
					if (getState().linking) linkClick(n.id);
					else select({ kind: "node", id: n.id });
				}}
				onNodeDoubleClick={(_, n) => {
					if (!getState().linking && childrenOf(idx, n.id).length)
						toggleExpand(n.id);
				}}
				onPaneClick={() => setState({ selection: null, peek: null })}
				onMoveStart={() => {
					if (getState().peek) setState({ peek: null });
				}}
				deleteKeyCode={null}
				selectionKeyCode={null}
				multiSelectionKeyCode={null}
			>
				<Background
					variant={BackgroundVariant.Dots}
					gap={22}
					size={1.4}
				/>
				{!chromeHidden && (
					<Panel position="bottom-left">
						<ZoomControls />
					</Panel>
				)}
				{!chromeHidden && (
					<Panel position="bottom-right">
						<Summary />
					</Panel>
				)}
			</ReactFlow>
			{visible.length === 0 ? (
				<EmptyState />
			) : (
				!boxes && (
					<p class="canvas-loading">
						Laying out {visible.length} nodes…
					</p>
				)
			)}
			<LinkHint />
		</div>
	);
}
