import { useState } from "preact/hooks";
import {
	addRelationship,
	circleText,
	deleteRelationship,
	isBuiltIn,
	LINE_COLORS,
	linksOf,
	type Switch,
	typeProblem,
	updateRelationship,
} from "../model/relationships";
import type { Relationship } from "../model/types";
import { commit, getState, useStore } from "../state/store";
import { plural } from "./format";
import { Icon } from "./icons";
import { ListAndBody } from "./ListAndBody";
import { propsOfTypes, RulesEditor } from "./RulesEditor";

const SWITCHES: [Switch, string, string][] = [
	[
		"blocks",
		"Can block",
		"The second node can block the first: when it isn’t ready, the first is blocked.",
	],
	[
		"hides",
		"Hides when closed",
		"The second is inside the first. Closing the first on the map hides it.",
	],
	[
		"counts",
		"Counts towards progress",
		"The second’s progress counts towards the first’s.",
	],
];

/** Which types one end can have: any, or those that are listed. */
function TypeLimit({
	id,
	label,
	typeIds,
	onChange,
}: {
	id: string;
	label: string;
	typeIds: string[] | undefined;
	onChange: (ids: string[] | undefined) => void;
}) {
	const ws = useStore((s) => s.ws);
	const others = Object.values(ws.types)
		.filter((t) => !typeIds?.includes(t.id))
		.sort((a, b) => a.name.localeCompare(b.name));
	return (
		<div class="field">
			<label class="field-label" for={id}>
				{label}
			</label>
			{typeIds && (
				<div class="lv-types">
					{typeIds.map((t) => (
						<span class="chip multi" key={t}>
							<span>{ws.types[t]?.name || "Untitled type"}</span>
							<button
								type="button"
								aria-label={`Remove ${ws.types[t]?.name}`}
								onClick={() => {
									const left = typeIds.filter((x) => x !== t);
									onChange(left.length ? left : undefined);
								}}
							>
								<Icon name="x" />
							</button>
						</span>
					))}
				</div>
			)}
			<select
				id={id}
				class="input"
				value=""
				disabled={!others.length}
				onChange={(e) => {
					const t = e.currentTarget.value;
					e.currentTarget.value = "";
					if (t) onChange([...(typeIds ?? []), t]);
				}}
			>
				<option value="">
					{typeIds
						? "Add another type…"
						: others.length
							? "Any type. Choose some to limit it…"
							: "Any type"}
				</option>
				{others.map((t) => (
					<option key={t.id} value={t.id}>
						{t.name || "Untitled type"}
					</option>
				))}
			</select>
		</div>
	);
}

function RelationshipBody({ rel }: { rel: Relationship }) {
	const ws = useStore((s) => s.ws);
	const [refused, setRefused] = useState<string>();
	const [deleting, setDeleting] = useState(false);
	const builtIn = isBuiltIn(rel.id);
	const links = linksOf(ws, rel.id);
	const unfit = links.filter((l) => typeProblem(ws, rel, l.from, l.to));
	const change = (
		patch: Partial<Omit<Relationship, "id">>,
		key?: string,
	): void => {
		const now = getState().ws;
		const next = updateRelationship(now, rel.id, patch);
		if ("ids" in next) {
			setRefused(
				`Not possible: ${next.what}. ${circleText(now, next.ids)}.`,
			);
			return;
		}
		setRefused(undefined);
		commit(next, key && `${key}:${rel.id}`);
	};
	return (
		<div class="tb">
			<div class="type-head">
				<div class="field">
					<label class="field-label" for="rel-name">
						Name
					</label>
					<input
						id="rel-name"
						class={`input${rel.name.trim() ? "" : " bad"}`}
						value={rel.name}
						aria-invalid={rel.name.trim() ? undefined : true}
						onInput={(e) =>
							change({ name: e.currentTarget.value }, "rname")
						}
					/>
				</div>
				{!rel.bothWays && (
					<div class="field">
						<label class="field-label" for="rel-back">
							Read backwards
						</label>
						<input
							id="rel-back"
							class="input"
							value={rel.backwards}
							placeholder="such as “needed by”"
							onInput={(e) =>
								change(
									{ backwards: e.currentTarget.value },
									"rback",
								)
							}
						/>
					</div>
				)}
				{!builtIn && (
					<button
						type="button"
						class="btn o dng"
						onClick={() =>
							links.length
								? setDeleting(true)
								: commit(
										deleteRelationship(
											getState().ws,
											rel.id,
										),
									)
						}
					>
						<Icon name="trash" />
						Delete
					</button>
				)}
			</div>
			<p class="rel-reads muted">
				First <b>{rel.name || "…"}</b> second
				{!rel.bothWays && (
					<>
						; second <b>{rel.backwards || "…"}</b> first
					</>
				)}
			</p>
			{deleting && (
				<div class="state block" role="alertdialog" aria-label="Delete">
					<Icon name="warn" />
					<div>
						Delete “{rel.name}” and its{" "}
						{plural(links.length, "link")}? You can undo this.
						<div class="row">
							<button
								type="button"
								class="btn sm dng-fill"
								onClick={() =>
									commit(
										deleteRelationship(
											getState().ws,
											rel.id,
										),
									)
								}
							>
								Delete
							</button>
							<button
								type="button"
								class="btn o sm"
								onClick={() => setDeleting(false)}
							>
								Cancel
							</button>
						</div>
					</div>
				</div>
			)}
			<fieldset class="switches" disabled={builtIn}>
				<legend>
					What it does
					{builtIn && (
						<span class="muted"> · fixed, as it is built in</span>
					)}
				</legend>
				{!builtIn && (
					<label class="check">
						<input
							type="checkbox"
							checked={rel.bothWays === true}
							onChange={(e) =>
								change({
									bothWays:
										e.currentTarget.checked || undefined,
								})
							}
						/>
						<span>
							<b>Same both ways</b>
							<small>
								Such as “shares code with”. Neither node is
								first, so it is only shown.
							</small>
						</span>
					</label>
				)}
				{SWITCHES.map(([key, name, what]) => (
					<label class="check" key={key}>
						<input
							type="checkbox"
							checked={rel[key]}
							disabled={rel.bothWays}
							onChange={(e) =>
								change({ [key]: e.currentTarget.checked })
							}
						/>
						<span>
							<b>{name}</b>
							<small>{what}</small>
						</span>
					</label>
				))}
			</fieldset>
			{rel.blocks && (
				<label class="check circles">
					<input
						type="checkbox"
						checked={rel.noCircles === true}
						onChange={(e) =>
							change({
								noCircles: e.currentTarget.checked || undefined,
							})
						}
					/>
					<span>
						<b>Never in a circle</b>
						<small>
							A link that would close a circle can’t be made.
							Otherwise it can, and everything in it is blocked.
						</small>
					</span>
				</label>
			)}
			{refused && (
				<div class="state warn" role="alert">
					<Icon name="warn" />
					<div>{refused}</div>
				</div>
			)}
			<div class="g2">
				<TypeLimit
					id="rel-from"
					label="From"
					typeIds={rel.fromTypeIds}
					onChange={(fromTypeIds) => change({ fromTypeIds })}
				/>
				<TypeLimit
					id="rel-to"
					label="To"
					typeIds={rel.toTypeIds}
					onChange={(toTypeIds) => change({ toTypeIds })}
				/>
			</div>
			{unfit.length > 0 && (
				<span class="err-t">
					<Icon name="warn" />
					{plural(unfit.length, "link")} between other types stay
					{unfit.length === 1 ? "s" : ""}, and{" "}
					{unfit.length === 1 ? "is" : "are"} flagged.
				</span>
			)}
			<div class="g2 rel-line">
				<div class="field">
					<span class="field-label" id="rel-color">
						{rel.blocks ? "Line, when nothing is tracked" : "Line"}
					</span>
					<div
						class="swatches"
						role="radiogroup"
						aria-labelledby="rel-color"
					>
						{LINE_COLORS.map((c) => (
							<label key={c} class={`swatch line-${c}`} title={c}>
								<input
									type="radio"
									name="rel-color"
									aria-label={c}
									checked={rel.line.color === c}
									onChange={() =>
										change({
											line: { ...rel.line, color: c },
										})
									}
								/>
							</label>
						))}
					</div>
				</div>
				<div class="field">
					<label class="field-label" for="rel-style">
						Style
					</label>
					<select
						id="rel-style"
						class="input"
						value={rel.line.style}
						onChange={(e) =>
							change({
								line: {
									...rel.line,
									style:
										e.currentTarget.value === "dotted"
											? "dotted"
											: "solid",
								},
							})
						}
					>
						<option value="solid">Solid</option>
						<option value="dotted">Dotted</option>
					</select>
				</div>
			</div>
			{rel.blocks && (
				<RulesEditor
					owner={{
						rules: rel.rules,
						fallback: rel.fallback,
						change: (fn, key) => {
							const now = getState().ws.relationships[rel.id];
							if (now) change(fn(now), key);
						},
						to: propsOfTypes(ws, rel.toTypeIds),
						from: propsOfTypes(ws, rel.fromTypeIds),
					}}
					empty="Without rules, the second node’s progress decides: done is ready, anything else blocks. Add a rule to check its properties instead. A link can also have rules of its own."
				/>
			)}
			<p class="muted">
				{plural(links.length, "link uses", "links use")} it.
			</p>
		</div>
	);
}

/** The tab for relationships: the built-in ones first, then the user's own. */
export function RelationshipsTab({ initial }: { initial?: string }) {
	const ws = useStore((s) => s.ws);
	const rels = Object.values(ws.relationships);
	const own = rels
		.filter((r) => !isBuiltIn(r.id))
		.sort((a, b) => a.name.localeCompare(b.name));
	return (
		<ListAndBody
			label="Relationships"
			find="Find a relationship"
			add="New relationship"
			items={[...rels.filter((r) => isBuiltIn(r.id)), ...own].map(
				(r) => ({
					id: r.id,
					name: r.name || "Unnamed",
					tag: isBuiltIn(r.id) ? "built in" : undefined,
					count: linksOf(ws, r.id).length,
				}),
			)}
			initial={initial}
			create={() => {
				const [next, id] = addRelationship(
					getState().ws,
					"new relationship",
				);
				commit(next);
				return [id, "rel-name"];
			}}
			body={(id) => (
				<RelationshipBody key={id} rel={ws.relationships[id]!} />
			)}
		/>
	);
}
