import { Handle, type NodeProps, Position } from "@xyflow/react";
import { Fragment } from "preact";
import { statusOption } from "../model/status";
import type { GraphNode, Workspace } from "../model/types";
import {
	derive,
	getState,
	openProgress,
	showPeek,
	toggleContents,
	useStore,
} from "../state/store";
import type { CardView } from "./cardView";
import { meaningClass } from "./format";
import { Icon } from "./icons";
import { TypeChip } from "./TypeChip";

/** Shown after the status when a node marked done has something unfinished in it. */
export function openSuffix(open: number | undefined): string {
	return open ? ` · ${open} open` : "";
}

export function StatusPill({
	ws,
	node,
	open,
}: {
	ws: Workspace;
	node: GraphNode;
	/** What keeps a node marked done from being done: it counts as in progress. */
	open?: string[];
}) {
	const option = statusOption(ws, node);
	if (!option) return null;
	const cls = open?.length ? "warn" : meaningClass(option.meaning);
	return (
		<span
			class={`pill ${cls}`}
			title={
				open?.length
					? `Marked ${option.label}, but ${open.length} of what counts towards it ${open.length === 1 ? "isn’t" : "aren’t"} done yet, so it counts as in progress`
					: undefined
			}
		>
			{cls === "met" && <Icon name="ok" />}
			{cls === "warn" && <Icon name="warn" />}
			<span class="pill-text">{option.label}</span>
			{open?.length ? (
				<span class="pill-open">{openSuffix(open.length)}</span>
			) : null}
		</span>
	);
}

let peekTimer: ReturnType<typeof setTimeout> | undefined;
/** The card that the mouse has come onto. */
let hoveredId: string | undefined;

/** Hover (mouse only) opens the quick peek after a short pause. */
function peekHandlers(id: string) {
	return {
		// Not on entering: a card can also move under a mouse that is still.
		onPointerMove: (e: PointerEvent) => {
			if (e.pointerType !== "mouse" || e.buttons || hoveredId === id)
				return;
			if (!e.movementX && !e.movementY) return;
			hoveredId = id;
			const el = e.currentTarget as HTMLElement;
			clearTimeout(peekTimer);
			peekTimer = setTimeout(() => {
				if (getState().peek?.pinned) return;
				showPeek({
					id,
					rect: el.getBoundingClientRect(),
					pinned: false,
				});
			}, 450);
		},
		onPointerLeave: () => {
			hoveredId = undefined;
			clearTimeout(peekTimer);
			const peek = getState().peek;
			if (peek && !peek.pinned && peek.id === id) showPeek(null);
		},
		onPointerDown: () => {
			clearTimeout(peekTimer);
			const peek = getState().peek;
			if (peek && !peek.pinned) showPeek(null);
		},
	};
}

/** Tap or click target for the quick peek; always visible on touch screens. */
function PeekButton({ id, name }: { id: string; name: string }) {
	const open = useStore((s) => s.peek?.id === id && s.peek.pinned);
	return (
		<button
			type="button"
			class={`info nodrag${open ? " on" : ""}`}
			aria-label={`All properties of ${name || "Untitled"}`}
			aria-expanded={open}
			title="All properties"
			onClick={(e) => {
				e.stopPropagation();
				clearTimeout(peekTimer);
				const card = (e.currentTarget as HTMLElement).closest(
					".react-flow__node",
				);
				showPeek(
					open || !card
						? null
						: {
								id,
								rect: card.getBoundingClientRect(),
								pinned: true,
							},
				);
			}}
		>
			<Icon name="info" />
		</button>
	);
}

function BadTag({ count }: { count: number }) {
	if (!count) return null;
	return (
		<span
			class="bad-tag"
			title={`${count} ${count === 1 ? "value doesn’t" : "values don’t"} fit the type`}
		>
			<Icon name="warn" />
			{count}
			<span class="sr">
				{count === 1 ? " invalid value" : " invalid values"}
			</span>
		</span>
	);
}

export interface CardData extends Record<string, unknown> {
	view: CardView;
}

export function CardNode({ id, data }: NodeProps) {
	const ws = useStore((s) => s.ws);
	const node = ws.nodes[id];
	if (!node) return null;
	const { view } = data as CardData;
	const { ev } = derive(ws);
	const { button } = view;
	return (
		<>
			<Handle type="target" position={Position.Left} />
			<div
				class={`card${view.bare ? " bare" : ""}${view.blocked ? " blk" : ""}${view.insideBlocked ? " blk-in" : ""}`}
				{...peekHandlers(id)}
			>
				<div class="card-head">
					<TypeChip ws={ws} node={node} />
					{view.homes > 1 && (
						<span class="homes">{view.homes} homes</span>
					)}
					<span class="grow" />
					<BadTag count={view.bad} />
					<PeekButton id={id} name={node.name} />
					{button && (
						<button
							type="button"
							class="exp nodrag nopan"
							aria-label={button.label}
							aria-expanded={button.open}
							title={button.label}
							onClick={(e) => {
								e.stopPropagation();
								toggleContents(id);
							}}
							// Two quick clicks are not for the card.
							onDblClick={(e) => e.stopPropagation()}
						>
							{button.text}
						</button>
					)}
				</div>
				<b
					class="card-name"
					style={{ WebkitLineClamp: view.nameLines }}
				>
					{view.name}
				</b>
				{view.hasStatus && (
					<div class="card-status">
						<StatusPill
							ws={ws}
							node={node}
							open={ev.unfinished.get(id)}
						/>
					</div>
				)}
				{view.done && (
					<button
						type="button"
						class="figures nodrag nopan"
						title="What is done and started in it"
						onClick={(e) => {
							// In link mode the whole card is there to be chosen.
							if (getState().linking) return;
							e.stopPropagation();
							openProgress(id);
						}}
						onDblClick={(e) => e.stopPropagation()}
					>
						<span>{view.done}</span>
						{view.started && <span>{view.started}</span>}
					</button>
				)}
				{(view.blocked || view.ready) && (
					<div class="card-line">
						{view.blocked && (
							<span class="blk-tag">
								<Icon name="blocked" />
								Blocked
							</span>
						)}
						{view.ready && (
							<span class={`ready${view.allReady ? " all" : ""}`}>
								{view.ready}
							</span>
						)}
					</div>
				)}
				{view.insideBlocked > 0 && (
					<div class="card-line">
						<span class="blk-tag in">
							<Icon name="blocked" />
							{view.insideBlocked} blocked inside
						</span>
					</div>
				)}
				{view.notes.map((note) => (
					<div class="card-line note" key={note} title={note}>
						<span>{note}</span>
					</div>
				))}
				{view.rows.length > 0 && (
					<dl class="props">
						{view.rows.map(([k, v]) => (
							<Fragment key={k}>
								<dt>{k}</dt>
								<dd>{v}</dd>
							</Fragment>
						))}
					</dl>
				)}
			</div>
			<Handle
				type="source"
				position={Position.Right}
				title="Drag to another node to link them"
			/>
		</>
	);
}

/** The ground behind a level's cards, or the strip that stands for hidden levels. */
export function BandNode({ data }: NodeProps) {
	return <div class={`band ${data.kind as string}`} />;
}
