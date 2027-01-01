import { useRef, useState } from "preact/hooks";
import {
	addLevel,
	deleteLevel,
	levelName,
	moveLevel,
	renameLevel,
	setTypeLevel,
} from "../model/levels";
import type { NodeType, Workspace } from "../model/types";
import { commit, getState, useDerived } from "../state/store";
import { plural } from "./format";
import { Icon } from "./icons";
import { FEW, FindField, focusSoon } from "./ListAndBody";

const byName = (a: NodeType, b: NodeType) => a.name.localeCompare(b.name);

function typesOn(ws: Workspace, levelId: string | undefined): NodeType[] {
	return Object.values(ws.types)
		.filter((t) =>
			levelId
				? t.levelId === levelId
				: !ws.levels.some((l) => l.id === t.levelId),
		)
		.sort(byName);
}

/** The types of a level, and a list to add more from. */
function LevelTypes({ levelId, name }: { levelId?: string; name: string }) {
	const { ws } = useDerived();
	const here = typesOn(ws, levelId);
	const others = Object.values(ws.types)
		.filter((t) => !here.includes(t))
		.sort(byName);
	return (
		<div class="lv-types">
			{here.map((t) => (
				<span class="chip multi" key={t.id}>
					<span>{t.name || "Untitled type"}</span>
					{levelId && (
						<button
							type="button"
							aria-label={`Take ${t.name} off ${name}`}
							title="Take off this level"
							onClick={() =>
								commit(
									setTypeLevel(
										getState().ws,
										t.id,
										undefined,
									),
								)
							}
						>
							<Icon name="x" />
						</button>
					)}
				</span>
			))}
			{levelId && others.length > 0 && (
				<select
					class="input sm lv-add"
					aria-label={`Add a type to ${name}`}
					value=""
					onChange={(e) => {
						const id = e.currentTarget.value;
						e.currentTarget.value = "";
						if (id)
							commit(setTypeLevel(getState().ws, id, levelId));
					}}
				>
					<option value="">Add type…</option>
					{others.map((t) => (
						<option key={t.id} value={t.id}>
							{t.name || "Untitled type"}
							{t.levelId
								? ` (now ${levelName(
										ws,
										ws.levels.findIndex(
											(l) => l.id === t.levelId,
										),
									)})`
								: ""}
						</option>
					))}
				</select>
			)}
		</div>
	);
}

/** The tab for levels: an ordered list, top first. */
export function LevelsTab({ upgraded }: { upgraded?: boolean }) {
	const { ws, idx } = useDerived();
	const [query, setQuery] = useState("");
	/** While a level is dragged: which one, and where it would go. */
	const [drag, setDrag] = useState<{ id: string; to: number }>();
	const list = useRef<HTMLOListElement>(null);
	const counts = new Map<number, number>();
	for (const at of idx.level.values())
		counts.set(at, (counts.get(at) ?? 0) + 1);
	const q = query.trim().toLowerCase();
	const none = ws.levels.length;
	const noLevel = typesOn(ws, undefined);

	const create = () => {
		const [next, id] = addLevel(getState().ws, "New level");
		commit(next);
		setQuery("");
		focusSoon(`level-${id}`);
	};
	const move = (id: string, to: number) =>
		commit(moveLevel(getState().ws, id, to));
	/** The place in the list nearest to the pointer. */
	const placeAt = (y: number): number => {
		const rows = [...(list.current?.children ?? [])];
		const at = rows.findIndex((r) => {
			const box = r.getBoundingClientRect();
			return y < box.bottom;
		});
		return at < 0 ? rows.length - 1 : at;
	};

	return (
		<div class="tb levels">
			{upgraded && (
				<div class="state acc" role="status">
					<Icon name="info" />
					<div>
						<b>This workspace is from the previous version.</b> What
						was inside a node is now drawn below it, in rows called
						levels. These levels are a suggestion from how deep your
						nodes were: rename, reorder or change them here. A
						node’s status now follows what is in it, which can
						change what is blocked. The old copy can be exported
						from the workspace menu.
					</div>
				</div>
			)}
			<p class="muted">
				The map has a row for each level, the first on top. A node is on
				the level of its first type.
			</p>
			{(none > FEW || q) && (
				<FindField
					label="Find a level or type"
					value={query}
					onInput={setQuery}
				/>
			)}
			{none === 0 && (
				<div class="empty-types">
					<h3>No levels yet</h3>
					<p class="muted">
						For example: Product, Feature, Task. Until there are
						some, all nodes are in one row.
					</p>
				</div>
			)}
			<ol class="lv-list" ref={list}>
				{ws.levels.map((l, i) => {
					const name = levelName(ws, i);
					const shown =
						!q ||
						[l, ...typesOn(ws, l.id)].some((x) =>
							x.name.toLowerCase().includes(q),
						);
					if (!shown) return null;
					const from =
						drag && ws.levels.findIndex((x) => x.id === drag.id);
					const mark =
						!drag || drag.to === from || drag.to !== i
							? ""
							: drag.to > from!
								? " drop-after"
								: " drop-before";
					return (
						<li
							key={l.id}
							class={`lv${drag?.id === l.id ? " dragged" : ""}${mark}`}
						>
							<button
								type="button"
								class="btn ic sm lv-grip"
								aria-label={`Move ${name}: drag, or press up and down`}
								title={
									q
										? "Clear the search to reorder"
										: "Drag to reorder"
								}
								disabled={!!q || none < 2}
								onKeyDown={(e) => {
									const by = {
										ArrowUp: -1,
										ArrowDown: 1,
									}[e.key];
									if (!by) return;
									e.preventDefault();
									move(l.id, i + by);
								}}
								onPointerDown={(e) => {
									e.currentTarget.setPointerCapture(
										e.pointerId,
									);
									setDrag({ id: l.id, to: i });
								}}
								onPointerMove={(e) => {
									if (drag)
										setDrag({
											...drag,
											to: placeAt(e.clientY),
										});
								}}
								onPointerUp={() => {
									if (drag) move(drag.id, drag.to);
									setDrag(undefined);
								}}
								onPointerCancel={() => setDrag(undefined)}
							>
								<Icon name="grip" />
							</button>
							<span class="lv-no">{i + 1}</span>
							<input
								id={`level-${l.id}`}
								class={`input lv-name${l.name.trim() ? "" : " bad"}`}
								aria-label={`Name of level ${i + 1}`}
								value={l.name}
								onInput={(e) =>
									commit(
										renameLevel(
											getState().ws,
											l.id,
											e.currentTarget.value,
										),
										`level:${l.id}`,
									)
								}
							/>
							<LevelTypes levelId={l.id} name={name} />
							<small class="lv-count">
								{plural(counts.get(i) ?? 0, "node")}
							</small>
							<span class="lv-acts">
								<button
									type="button"
									class="btn ic sm"
									aria-label={`Move ${name} up`}
									disabled={i === 0 || !!q}
									onClick={() => move(l.id, i - 1)}
								>
									<Icon name="up" />
								</button>
								<button
									type="button"
									class="btn ic sm"
									aria-label={`Move ${name} down`}
									disabled={i === none - 1 || !!q}
									onClick={() => move(l.id, i + 1)}
								>
									<Icon name="down" />
								</button>
								<button
									type="button"
									class="btn ic sm dng"
									aria-label={`Delete ${name}`}
									title="Delete level. Its types move to No level."
									onClick={() =>
										commit(deleteLevel(getState().ws, l.id))
									}
								>
									<Icon name="trash" />
								</button>
							</span>
						</li>
					);
				})}
			</ol>
			<div class="type-foot">
				<button type="button" class="btn o" onClick={create}>
					<Icon name="plus" />
					Add level
				</button>
			</div>
			{(noLevel.length > 0 || !!counts.get(none)) && !q && (
				<div class="lv-none">
					<b>No level</b>
					<small class="lv-count">
						{plural(counts.get(none) ?? 0, "node")}
					</small>
					<LevelTypes name="No level" />
					<p class="muted">
						Always the last row: nodes without a type, and types
						that are on no level.
					</p>
				</div>
			)}
		</div>
	);
}
