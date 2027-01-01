import {
	type Edge,
	type Node,
	Position,
	ReactFlow,
	useReactFlow,
	useViewportStore,
} from "@xyflow/react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import { layoutCards } from "../map/cards";
import {
	CARD_WIDTH,
	keptLayout,
	type LayoutInput,
	type Plan,
} from "../map/layout";
import {
	drawnLines,
	type Line,
	MANY_HOMES,
	type Shown,
	showLevel,
	type Strip,
} from "../map/shown";
import { levelName } from "../model/levels";
import {
	asksFirst,
	getState,
	link,
	linkClick,
	select,
	setChoice,
	setState,
	showOnly,
	toTopLevel,
	useMap,
	useStore,
} from "../state/store";
import { type CardView, cardView } from "./cardView";
import { EmptyState, LinkHint } from "./chrome";
import {
	EdgeMarkers,
	LineEdge,
	type LineData,
	lineLook,
	lineText,
} from "./edges";
import { plural } from "./format";
import { Icon } from "./icons";
import { BandNode, type CardData, CardNode } from "./nodes";

const nodeTypes = { card: CardNode, band: BandNode };
const edgeTypes = { line: LineEdge };

/** Below this zoom a card shows only its name. */
const FAR = 0.5;
/** Room on the left for the names of the levels. */
const NAMES = 140;
const MARGIN = 20;
/** Bands go on to the sides, further than one can see. */
const BEYOND = 6000;

const LAYER = { band: -1, line: 0, hot: 1, card: 2 };

/** Whether nobody has moved the map since it was fitted on the screen. */
export const view = { fitted: true };

function reducedMotion(): boolean {
	return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** How much of the canvas's right side the panel covers, on a narrow screen. */
function covered(canvas: HTMLElement): number {
	const panel = document.querySelector("aside.panel");
	return panel
		? Math.max(
				0,
				canvas.getBoundingClientRect().right -
					panel.getBoundingClientRect().left,
			)
		: 0;
}

function useSize(ref: { current: HTMLElement | null }, on: () => void) {
	const latest = useRef(on);
	latest.current = on;
	useEffect(() => {
		if (!ref.current) return;
		const observer = new ResizeObserver(() => latest.current());
		observer.observe(ref.current);
		return () => observer.disconnect();
	}, [ref]);
}

/** "Service to Field" for a strip of hidden levels. */
function stripName(strip: Strip, name: (at: number) => string): string {
	const [first, last] = [strip.levels[0]!, strip.levels.at(-1)!];
	return first === last ? name(first) : `${name(first)} to ${name(last)}`;
}

/** The names of the levels, and buttons for the hidden ones, beside the map. */
function BandNames({ plan, shown }: { plan: Plan; shown: Shown }) {
	const { ws, idx } = useMap();
	const y = useViewportStore((s) => s.transform[1]);
	const zoom = useViewportStore((s) => s.transform[2]);
	const height = useViewportStore((s) => s.height);
	const totals = useMemo(() => {
		const out = new Map<number, number>();
		for (const at of idx.level.values())
			out.set(at, (out.get(at) ?? 0) + 1);
		return out;
	}, [idx]);
	// Zoomed far out there isn't room for every name.
	let free = -Infinity;
	return (
		<>
			{plan.bands.map((b, i) => {
				const top = b.y * zoom + y;
				const bottom = top + b.height * zoom;
				const name = levelName(ws, b.level);
				if (b.count !== undefined) {
					if (bottom < 24 || top > height) return null;
					const at = Math.min(Math.max(top + 2, 2), bottom - 24);
					const small = b.height * zoom < 40;
					if (small && top < free) return null;
					free = top + 18;
					return (
						<div
							class={`band-name${i % 2 ? " alt" : ""}${small ? " small" : ""}`}
							key={b.level}
							style={{
								top: small ? Math.max(top, 0) : at,
							}}
						>
							<b>{name}</b>{" "}
							<span>
								{b.count} of {totals.get(b.level)}
							</span>
						</div>
					);
				}
				const strip = shown.strips.find((s) => s.levels[0] === b.level);
				const middle = (top + bottom) / 2;
				// A button needs its room; zoomed out, the Levels menu does this.
				if (!strip || b.height * zoom < 26) return null;
				if (middle < 0 || middle > height) return null;
				return (
					<button
						type="button"
						class="strip-btn"
						key={b.level}
						style={{ top: middle }}
						title={`Show ${name}`}
						onClick={() =>
							setChoice((c) => showLevel(ws, c, b.level))
						}
					>
						<Icon name="plus" />
						<span class="strip-text">
							{strip.levels.length > 1 &&
								`${strip.levels.length} levels: `}
							<b>{stripName(strip, (at) => levelName(ws, at))}</b>
							{` · ${strip.hidden.toLocaleString("en")} hidden`}
						</span>
						{strip.blocked > 0 && (
							<span class="blk-tag">
								<Icon name="blocked" />
								{strip.blocked.toLocaleString("en")} blocked
							</span>
						)}
					</button>
				);
			})}
		</>
	);
}

/** Lines drawn for a node on top of the others: its own, and to its many homes. */
function linesAbout(shown: Shown, id: string): Line[] {
	return shown.lines.filter((l) => l.from === id || l.to === id);
}

export function Canvas() {
	const { ws, idx, choice, shown } = useMap();
	const selection = useStore((s) => s.selection);
	const focus = useStore((s) => s.focus);
	const linking = useStore((s) => s.linking !== null);
	const [connecting, setConnecting] = useState(false);
	const [hovered, setHovered] = useState<string>();
	const far = useViewportStore((s) => s.transform[2] < FAR);
	const flow = useReactFlow();
	const canvas = useRef<HTMLDivElement>(null);

	// Text is measured to size cards, so measure again once the fonts are in.
	const [fontsReady, setFontsReady] = useState(false);
	useEffect(() => {
		void document.fonts?.ready.then(() => setFontsReady(true));
	}, []);

	// The shape of the screen decides how many cards go side by side. It is read
	// when the choice changes, so that nothing moves when the side panel opens.
	const aspect = useRef(1.5);
	const [resized, setResized] = useState(0);
	useLayoutEffect(() => {
		const body = canvas.current?.parentElement;
		if (!body) return;
		const next =
			Math.max(200, body.clientWidth - NAMES) /
			Math.max(200, canvas.current!.clientHeight);
		if (Math.abs(next / aspect.current - 1) < 0.02) return;
		aspect.current = next;
		setResized((n) => n + 1);
	}, [choice]);

	const agreed = useStore((s) => s.agreed);
	const asking = asksFirst(shown.nodes.length, agreed);

	const lines = useMemo(() => drawnLines(shown, choice), [shown, choice]);
	// Most edits change no height or line, so the last plan still holds.
	const [layoutAll] = useState(keptLayout);
	const [layoutHot] = useState(keptLayout);
	const { input, plan, views } = useMemo(() => {
		void fontsReady; // not read, but the heights below change with it
		void resized;
		const views = new Map<string, CardView>();
		if (!asking)
			for (const n of shown.nodes)
				views.set(n.id, cardView(ws, shown, n.id));
		const input: LayoutInput = {
			cards: asking
				? []
				: layoutCards(shown, idx, (id) => views.get(id)!.height),
			lines,
			strips: asking ? [] : shown.strips.map((s) => s.levels[0]!),
			aspect: aspect.current,
			more: lines.length < shown.lines.length,
		};
		return { input, plan: layoutAll(input), views };
	}, [ws, idx, shown, lines, asking, fontsReady, resized, layoutAll]);

	const linkIds = useMemo(
		() =>
			selection?.kind === "links"
				? new Set(selection.linkIds)
				: undefined,
		[selection],
	);
	const nodeId = selection?.kind === "node" ? selection.id : undefined;
	const manyHomes =
		hovered && (shown.homes.get(hovered)?.length ?? 0) > MANY_HOMES
			? hovered
			: undefined;
	const hot = useMemo(() => {
		const own = linkIds
			? shown.lines.filter((l) => l.links.some((x) => linkIds.has(x.id)))
			: nodeId
				? linesAbout(shown, nodeId)
				: [];
		const also = manyHomes
			? linesAbout(shown, manyHomes).filter((l) => !own.includes(l))
			: [];
		const extra = [...own, ...also].filter((l) => !lines.includes(l));
		// Around a single chosen node everything belongs to it: nothing to fade.
		const alone = !linkIds && nodeId === choice.only?.[0];
		return {
			lines: new Set([...own, ...also].map((l) => l.id)),
			near: new Set(own.flatMap((l) => [l.from, l.to])),
			fades: own.length > 0 && !(alone && choice.only?.length === 1),
			drawn: [...lines, ...extra],
			// The cards stay where they are; only the lines are laid out again.
			plan: extra.length
				? layoutHot({
						...input,
						lines: [...lines, ...extra],
						channels: plan.channels,
					})
				: plan,
		};
	}, [
		shown,
		lines,
		input,
		plan,
		linkIds,
		nodeId,
		manyHomes,
		choice.only,
		layoutHot,
	]);
	const drawn = hot.plan;

	// ——— Zooming ———

	const planRef = useRef(plan);
	planRef.current = plan;

	const fit = useCallback(
		(duration = 0) => {
			const box = canvas.current;
			const { width: cards, height, points } = planRef.current;
			if (!box || !cards) return;
			// Lines can go around the first column, beside the names of the levels.
			const left = Math.max(
				0,
				...[...points.values()].flat().map(([x]) => 4 - x),
			);
			const width = left + cards;
			const right = covered(box) + MARGIN;
			const room = {
				width: box.clientWidth - NAMES - right,
				height: box.clientHeight - 2 * MARGIN,
			};
			// A small map isn't blown up beyond full size, and starts at the top.
			const zoom = Math.max(
				0.02,
				Math.min(1, room.width / width, room.height / height),
			);
			const free = Math.max(0, room.width - width * zoom);
			view.fitted = true;
			void flow.setViewport(
				{
					x: NAMES + free / 2 + left * zoom,
					y: MARGIN + Math.max(0, room.height - height * zoom) / 3,
					zoom,
				},
				{ duration: reducedMotion() ? 0 : duration },
			);
		},
		[flow],
	);

	/** Brings the cards into view, moving the map as little as possible. */
	const bring = useCallback(
		(ids: string[], duration: number, closer = true) => {
			const el = canvas.current;
			const boxes = ids.flatMap((id) => {
				const at = planRef.current.boxes.get(id);
				const h = input.cards.find((c) => c.id === id)?.height;
				return at && h ? [{ ...at, h }] : [];
			});
			if (!el || !boxes.length) return;
			const left = Math.min(...boxes.map((b) => b.x));
			const top = Math.min(...boxes.map((b) => b.y));
			const width =
				Math.max(...boxes.map((b) => b.x)) + CARD_WIDTH - left;
			const height = Math.max(...boxes.map((b) => b.y + b.h)) - top;
			const room = {
				width: el.clientWidth - NAMES - covered(el) - 2 * MARGIN,
				height: el.clientHeight - 2 * MARGIN,
			};
			const now = flow.getViewport();
			// Near enough to read, and all of them at once.
			const zoom = Math.min(
				closer ? Math.max(now.zoom, 0.75) : now.zoom,
				room.width / width,
				room.height / height,
			);
			const x0 = NAMES + MARGIN;
			const clamp = (v: number, lo: number, hi: number) =>
				Math.min(Math.max(v, lo), Math.max(lo, hi));
			const keep = zoom === now.zoom;
			const x = keep
				? now.x
				: x0 + room.width / 2 - (left + width / 2) * zoom;
			const y = keep
				? now.y
				: MARGIN + room.height / 2 - (top + height / 2) * zoom;
			const to = {
				x: clamp(
					x,
					x0 - left * zoom,
					x0 + room.width - (left + width) * zoom,
				),
				y: clamp(
					y,
					MARGIN - top * zoom,
					MARGIN + room.height - (top + height) * zoom,
				),
				zoom,
			};
			// Both ends of the range are the same when it doesn't fit.
			if (to.x === now.x && to.y === now.y && zoom === now.zoom) return;
			view.fitted = false;
			void flow.setViewport(to, {
				duration: reducedMotion() ? 0 : duration,
			});
		},
		[flow, input],
	);

	// After a change of what is shown: keep the opened card in place, or fit
	// everything when it was fitted before.
	const before = useRef(plan);
	const lastWs = useRef(ws);
	useLayoutEffect(() => {
		const was = before.current;
		before.current = plan;
		const edited = lastWs.current !== ws && lastWs.current.id === ws.id;
		lastWs.current = ws;
		const { anchor: opened, selection: sel } = getState();
		if (opened) setState({ anchor: null });
		// An edit moves as little as it can: what is being edited stays in place.
		const cards = (p: Plan) => [...p.boxes.keys()].join("\n");
		const same =
			edited && sel?.kind === "node" && cards(was) === cards(plan);
		if (view.fitted && !same) return fit();
		const anchor =
			opened ?? (edited && sel?.kind === "node" ? sel.id : undefined);
		const a = anchor && was.boxes.get(anchor);
		const b = anchor && plan.boxes.get(anchor);
		// Setting it, even to the same, would stop a movement that is under way.
		if (!a || !b || (a.x === b.x && a.y === b.y)) return;
		const v = flow.getViewport();
		void flow.setViewport({
			...v,
			x: v.x - (b.x - a.x) * v.zoom,
			y: v.y - (b.y - a.y) * v.zoom,
		});
	}, [plan, ws, fit, flow]);

	const bringRef = useRef(bring);
	bringRef.current = bring;
	useLayoutEffect(() => {
		if (!focus) return;
		// The side panel may open in the same step, and takes some of the room.
		const t = setTimeout(
			() => (focus.ids ? bringRef.current(focus.ids, 250) : fit()),
			0,
		);
		return () => clearTimeout(t);
	}, [focus, fit]);

	const size = useRef({ body: 0, width: 0, height: 0 });
	useSize(canvas, () => {
		const el = canvas.current;
		if (!el) return;
		const was = size.current;
		size.current = {
			body: el.parentElement!.clientWidth,
			width: el.clientWidth,
			height: el.clientHeight,
		};
		const windowChanged =
			was.body !== size.current.body ||
			was.height !== size.current.height;
		if (windowChanged && view.fitted) fit();
		// The side panel opened: what it is about must not be under it.
		else if (was.width > size.current.width) {
			const sel = getState().selection;
			if (sel?.kind === "node" && planRef.current.boxes.has(sel.id))
				bring([sel.id], 200, false);
		}
	});

	// ——— What React Flow draws ———

	// It gets the same object for a card or line that has not changed, so that
	// it draws only what has.
	const nodeCache = useRef(new Map<string, [string, Node]>());
	const edgeCache = useRef(new Map<string, [string, Edge]>());
	function cached<T>(
		cache: { current: Map<string, [string, T]> },
		next: Map<string, [string, T]>,
		id: string,
		of: unknown,
		make: () => T,
	): T {
		const key = JSON.stringify(of);
		const was = cache.current.get(id);
		const now: [string, T] = was?.[0] === key ? was : [key, make()];
		next.set(id, now);
		return now[1];
	}
	const nextNodes = new Map<string, [string, Node]>();
	const rfNodes: Node[] = drawn.bands.map((b, i) => {
		const kind =
			b.count === undefined ? "strip" : i % 2 ? "level alt" : "level";
		const width = drawn.width + 2 * BEYOND;
		const { y, height } = b;
		const id = `band ${b.level}`;
		return cached(
			nodeCache,
			nextNodes,
			id,
			[y, width, height, kind],
			() => ({
				id,
				type: "band",
				position: { x: -BEYOND, y },
				width,
				height,
				measured: { width, height },
				data: { kind },
				selectable: false,
				focusable: false,
				zIndex: LAYER.band,
			}),
		);
	});
	for (const { id, height } of input.cards) {
		const at = plan.boxes.get(id)!;
		const card = views.get(id)!;
		const className = `${linkIds && hot.near.has(id) ? "hl" : ""}${hot.fades && !hot.near.has(id) ? " dim" : ""}`;
		const selected = id === nodeId;
		const of = [at, height, card, className, selected];
		rfNodes.push(
			cached(nodeCache, nextNodes, id, of, () => ({
				id,
				type: "card",
				position: at,
				width: CARD_WIDTH,
				height,
				// The size is known, so it needs no measuring; and lines can end at
				// a card that isn't on the screen.
				measured: { width: CARD_WIDTH, height },
				handles: [
					{
						type: "target",
						position: Position.Left,
						x: 0,
						y: height / 2,
					},
					{
						type: "source",
						position: Position.Right,
						x: CARD_WIDTH,
						y: height / 2,
					},
				],
				style: { width: CARD_WIDTH, height },
				data: { view: card } satisfies CardData,
				zIndex: LAYER.card,
				draggable: false,
				selected,
				className,
				ariaLabel: card.name,
			})),
		);
	}
	nodeCache.current = nextNodes;

	const nextEdges = new Map<string, [string, Edge]>();
	const rfEdges = hot.drawn.flatMap((line): Edge[] => {
		const path = drawn.paths.get(line.id);
		if (!path) return [];
		const isHot = hot.lines.has(line.id);
		const data: LineData = {
			line,
			path,
			label: drawn.labels.get(line.id),
			hot: isHot,
			dim: hot.fades && !isHot,
			text: lineText(ws, line),
			...lineLook(ws, line),
		};
		return [
			cached(edgeCache, nextEdges, line.id, data, () => ({
				id: line.id,
				source: line.from,
				target: line.to,
				type: "line",
				data,
				selectable: false,
				focusable: true,
				// Preact writes React Flow's `tabIndex` as it is, which SVG ignores.
				domAttributes: { tabindex: 0 } as Edge["domAttributes"],
				ariaLabel: data.text.replaceAll("\n", ". "),
				ariaRole: "button",
				zIndex: isHot ? LAYER.hot : LAYER.line,
			})),
		];
	});
	edgeCache.current = nextEdges;

	return (
		<div
			ref={canvas}
			class={`canvas${linking ? " linking" : ""}${connecting ? " connecting" : ""}${far ? " far" : ""}`}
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
				// LAYER alone decides: by default React Flow lifts selected nodes.
				zIndexMode="manual"
				elevateNodesOnSelect={false}
				// Only such nodes show more; for others, nothing is drawn again.
				onNodeMouseEnter={(_, n) => {
					const homes = shown.homes.get(n.id)?.length ?? 0;
					setHovered(homes > MANY_HOMES ? n.id : undefined);
				}}
				onNodeMouseLeave={() => setHovered(undefined)}
				elementsSelectable
				minZoom={0.02}
				maxZoom={2}
				onlyRenderVisibleElements
				proOptions={{ hideAttribution: true }}
				onNodeClick={(_, n) => {
					if (n.type !== "card") return;
					if (getState().linking) linkClick(n.id);
					else select({ kind: "node", id: n.id });
				}}
				onNodeDoubleClick={(_, n) => {
					if (n.type === "card" && !getState().linking)
						showOnly([n.id]);
				}}
				onEdgeClick={(_, e) => {
					if (getState().linking) return;
					const { line } = e.data as LineData;
					select({
						kind: "links",
						linkIds: line.links.map((l) => l.id),
					});
				}}
				zoomOnDoubleClick={false}
				onPaneClick={() => setState({ selection: null, peek: null })}
				onMoveStart={(e) => {
					// Without an event, the app itself moves the map.
					if (e) view.fitted = false;
					if (getState().peek) setState({ peek: null });
				}}
				deleteKeyCode={null}
				selectionKeyCode={null}
				multiSelectionKeyCode={null}
			/>
			<BandNames plan={drawn} shown={shown} />
			{asking && (
				<div class="ask">
					<div class="empty-card">
						<h2>{plural(shown.nodes.length, "node")} at once</h2>
						<p class="muted">
							That is hard to read, and slow to draw. Choose fewer
							levels or types, or show only the nodes you are
							interested in.
						</p>
						<button
							type="button"
							class="btn o"
							onClick={() =>
								setState({ agreed: shown.nodes.length })
							}
						>
							Show them anyway
						</button>
					</div>
				</div>
			)}
			{Object.keys(ws.nodes).length === 0 ? (
				<EmptyState />
			) : (
				shown.nodes.length === 0 && <NothingShown />
			)}
			<LinkHint />
		</div>
	);
}

function NothingShown() {
	return (
		<div class="ask">
			<div class="empty-card">
				<h2>No nodes shown</h2>
				<p class="muted">
					The levels and types that are chosen hide all of them.
				</p>
				<button type="button" class="btn o" onClick={toTopLevel}>
					Show the top level
				</button>
			</div>
		</div>
	);
}
