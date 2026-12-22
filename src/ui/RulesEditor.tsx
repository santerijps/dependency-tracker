import { useEffect, useRef, useState } from "preact/hooks";
import { updateLink } from "../model/edit";
import {
	OPERATORS,
	OP_LABEL,
	OUTCOME_LABEL,
	clauseResult,
	comparableKinds,
	groupResult,
	mapItem,
	newClause,
	newGroup,
	newRule,
	retarget,
	takesList,
	takesOperand,
	targetProperty,
	type ClauseResult,
} from "../model/rules";
import { nodeProperties, propertyLabels } from "../model/schema";
import type {
	Clause,
	Group,
	Operator,
	PropertyDef,
	PropertyValue,
	RequiresLink,
	Rule,
	RuleOutcome,
	Workspace,
} from "../model/types";
import { commit, getState, useDerived } from "../state/store";
import { Icon } from "./icons";

const OUTCOMES: RuleOutcome[] = ["met", "warning", "blocked"];
const OUTCOME_CLASS: Record<RuleOutcome, string> = {
	met: "met",
	warning: "warn",
	blocked: "block",
};
/** Nested groups beyond this get hard to read in a side panel. */
const MAX_DEPTH = 2;

function setRules(
	linkId: string,
	fn: (rules: Rule[]) => Rule[],
	key?: string,
): void {
	const ws = getState().ws;
	const link = ws.links[linkId];
	if (!link) return;
	const rules = fn(link.rules ?? []);
	commit(
		updateLink(ws, linkId, {
			rules: rules.length ? rules : undefined,
			fallback: rules.length ? link.fallback : undefined,
		}),
		key,
	);
}

function setItem(
	linkId: string,
	ruleId: string,
	itemId: string,
	fn: (item: Clause | Group) => Clause | Group | null,
	key?: string,
): void {
	setRules(
		linkId,
		(rules) =>
			rules.map((r) =>
				r.id === ruleId
					? { ...r, when: mapItem(r.when, itemId, fn) }
					: r,
			),
		key,
	);
}

/** The node's properties, named so that they can be told apart. */
function propsOf(ws: Workspace, nodeId: string): PropertyDef[] {
	const node = ws.nodes[nodeId];
	const labels = propertyLabels(ws, node);
	return nodeProperties(ws, node).map((p) => ({
		...p,
		name: labels.get(p.id) ?? p.name,
	}));
}

function ResultMark({ result }: { result: ClauseResult }) {
	const [cls, icon, text] =
		result === "incomplete"
			? (["inc", "unknown", "Not finished"] as const)
			: result
				? (["ok", "ok", "Holds now"] as const)
				: (["no", "minus", "Doesn’t hold now"] as const);
	return (
		<span class={`cl-res ${cls}`} title={text}>
			<Icon name={icon} />
			<span class="sr">{text}</span>
		</span>
	);
}

/** A text box that saves only what parses; shows why otherwise. */
function DraftInput({
	label,
	value,
	numeric,
	onCommit,
}: {
	label: string;
	value: PropertyValue | undefined;
	numeric?: boolean;
	onCommit: (v: PropertyValue | undefined) => void;
}) {
	const shown = value === undefined || value === null ? "" : String(value);
	const [draft, setDraft] = useState(shown);
	const [bad, setBad] = useState(false);
	const draftRef = useRef(draft);
	useEffect(() => {
		const d = draftRef.current.trim().replace(",", ".");
		const same = numeric ? d !== "" && Number(d) === value : d === shown;
		if (!same && !(d === "" && shown === "")) {
			draftRef.current = shown;
			setDraft(shown);
			setBad(false);
		}
	}, [shown, value, numeric]);
	return (
		<input
			class={`input sm${bad ? " bad" : ""}`}
			inputMode={numeric ? "decimal" : undefined}
			aria-label={label}
			aria-invalid={bad ? true : undefined}
			title={bad ? "Must be a number. Not saved yet." : undefined}
			placeholder={numeric ? "number" : "value"}
			value={draft}
			onInput={(e) => {
				const text = e.currentTarget.value;
				draftRef.current = text;
				setDraft(text);
				if (!numeric) return onCommit(text === "" ? undefined : text);
				const t = text.trim().replace(",", ".");
				if (t !== "" && !Number.isFinite(Number(t)))
					return setBad(true);
				setBad(false);
				onCommit(t === "" ? undefined : Number(t));
			}}
		/>
	);
}

/** The literal on the right of a clause, shaped by the property's kind. */
function ValueInput({
	prop,
	op,
	value,
	onCommit,
}: {
	prop: PropertyDef;
	op: Operator;
	value: PropertyValue | undefined;
	onCommit: (v: PropertyValue | undefined) => void;
}) {
	const label = `${prop.name} value`;
	const options = prop.options ?? [];
	if (takesList(op)) {
		const chosen = Array.isArray(value) ? value.map(String) : [];
		return (
			<span class="checks sm" role="group" aria-label={label}>
				{options.map((o) => (
					<label key={o.id} class="check">
						<input
							type="checkbox"
							checked={chosen.includes(o.id)}
							onChange={(e) => {
								const on = e.currentTarget.checked;
								const next = options
									.map((x) => x.id)
									.filter((id) =>
										id === o.id ? on : chosen.includes(id),
									);
								onCommit(next.length ? next : undefined);
							}}
						/>
						{o.label}
					</label>
				))}
			</span>
		);
	}
	if (prop.kind === "enum" || prop.kind === "multiEnum")
		return (
			<select
				class="input sm"
				aria-label={label}
				value={typeof value === "string" ? value : ""}
				onChange={(e) => onCommit(e.currentTarget.value || undefined)}
			>
				<option value="">Choose…</option>
				{options.map((o) => (
					<option key={o.id} value={o.id}>
						{o.label}
					</option>
				))}
			</select>
		);
	if (prop.kind === "boolean")
		return (
			<select
				class="input sm"
				aria-label={label}
				value={value === true ? "yes" : value === false ? "no" : ""}
				onChange={(e) => {
					const v = e.currentTarget.value;
					onCommit(v === "" ? undefined : v === "yes");
				}}
			>
				<option value="">Choose…</option>
				<option value="yes">Yes</option>
				<option value="no">No</option>
			</select>
		);
	if (prop.kind === "date")
		return (
			<input
				class="input sm"
				type="date"
				aria-label={label}
				value={typeof value === "string" ? value : ""}
				onInput={(e) => onCommit(e.currentTarget.value || undefined)}
			/>
		);
	return (
		<DraftInput
			label={label}
			value={value}
			numeric={prop.kind === "number"}
			onCommit={onCommit}
		/>
	);
}

function ClauseEditor({
	link,
	ruleId,
	clause,
}: {
	link: RequiresLink;
	ruleId: string;
	clause: Clause;
}) {
	const { ws } = useDerived();
	const targetProps = propsOf(ws, link.to);
	const prop = targetProperty(ws, link, clause.propertyId);
	const set = (fn: (c: Clause) => Clause, key?: string) =>
		setItem(
			link.id,
			ruleId,
			clause.id,
			(item) => (item.kind === "clause" ? fn(item) : item),
			key,
		);
	const deps = prop
		? propsOf(ws, link.from).filter((p) =>
				comparableKinds(prop.kind).includes(p.kind),
			)
		: [];
	const operandKey =
		clause.operand.from === "dependent"
			? `dep:${clause.operand.propertyId ?? ""}`
			: "value";
	return (
		<li class="clause">
			<div class="cl">
				<ResultMark result={clauseResult(ws, link, clause)} />
				<select
					class={`input sm tok-p${prop ? "" : " bad"}`}
					aria-label="Property of the target"
					value={prop?.id ?? ""}
					onChange={(e) => {
						const next = targetProps.find(
							(p) => p.id === e.currentTarget.value,
						);
						set((c) => retarget(c, next));
					}}
				>
					{!prop && (
						<option value="">
							{clause.propertyId ? "Removed property" : "Choose…"}
						</option>
					)}
					{targetProps.map((p) => (
						<option key={p.id} value={p.id}>
							target.{p.name}
						</option>
					))}
				</select>
				<button
					type="button"
					class="btn ic sm cl-x"
					aria-label="Remove condition"
					title="Remove condition"
					onClick={() =>
						setItem(link.id, ruleId, clause.id, () => null)
					}
				>
					<Icon name="trash" />
				</button>
			</div>
			{prop && (
				<div class="cl operand">
					<select
						class="input sm tok-op"
						aria-label="Comparison"
						value={clause.op}
						onChange={(e) => {
							const op = e.currentTarget.value as Operator;
							// A list and a single value don't convert into each other.
							const reset =
								takesList(op) !== takesList(clause.op);
							set((c) => ({
								...c,
								op,
								operand: reset ? { from: "value" } : c.operand,
							}));
						}}
					>
						{OPERATORS[prop.kind].map((op) => (
							<option key={op} value={op}>
								{OP_LABEL[op]}
							</option>
						))}
					</select>

					{takesOperand(clause.op) &&
						deps.length > 0 &&
						!takesList(clause.op) && (
							<select
								class="input sm tok-src"
								aria-label="Compare with"
								value={operandKey}
								onChange={(e) => {
									const v = e.currentTarget.value;
									set((c) => ({
										...c,
										operand:
											v === "value"
												? { from: "value" }
												: {
														from: "dependent",
														propertyId: v.slice(4),
													},
									}));
								}}
							>
								<option value="value">a value</option>
								{deps.map((p) => (
									<option key={p.id} value={`dep:${p.id}`}>
										dependent.{p.name}
									</option>
								))}
							</select>
						)}
					{takesOperand(clause.op) &&
						clause.operand.from === "value" && (
							<ValueInput
								prop={prop}
								op={clause.op}
								value={clause.operand.value}
								onCommit={(value) =>
									set(
										(c) => ({
											...c,
											operand: { from: "value", value },
										}),
										`clv:${clause.id}`,
									)
								}
							/>
						)}
				</div>
			)}
		</li>
	);
}

function GroupEditor({
	link,
	ruleId,
	group,
	depth,
}: {
	link: RequiresLink;
	ruleId: string;
	group: Group;
	depth: number;
}) {
	const add = (item: Clause | Group) =>
		setItem(link.id, ruleId, group.id, (g) =>
			g.kind === "group" ? { ...g, items: [...g.items, item] } : g,
		);
	return (
		<div class={depth ? "grp nested" : "grp"}>
			<div class="grp-h">
				<span>{depth ? "and" : "If"}</span>
				<select
					class="input sm tok-op"
					aria-label="How conditions combine"
					value={group.match}
					onChange={(e) =>
						setItem(link.id, ruleId, group.id, (g) =>
							g.kind === "group"
								? {
										...g,
										match: e.currentTarget
											.value as Group["match"],
									}
								: g,
						)
					}
				>
					<option value="all">all of</option>
					<option value="any">any of</option>
				</select>
				{depth > 0 && (
					<button
						type="button"
						class="btn ic sm cl-x"
						aria-label="Remove group"
						title="Remove group"
						onClick={() =>
							setItem(link.id, ruleId, group.id, () => null)
						}
					>
						<Icon name="trash" />
					</button>
				)}
			</div>
			<ul class="items">
				{group.items.map((item) =>
					item.kind === "group" ? (
						<li key={item.id}>
							<GroupEditor
								link={link}
								ruleId={ruleId}
								group={item}
								depth={depth + 1}
							/>
						</li>
					) : (
						<ClauseEditor
							key={item.id}
							link={link}
							ruleId={ruleId}
							clause={item}
						/>
					),
				)}
			</ul>
			<div class="row">
				<button
					type="button"
					class="btn sm addr"
					onClick={() => add(newClause())}
				>
					<Icon name="plus" />
					Condition
				</button>
				{depth + 1 < MAX_DEPTH && (
					<button
						type="button"
						class="btn sm addr"
						onClick={() =>
							add(newGroup(group.match === "all" ? "any" : "all"))
						}
					>
						<Icon name="plus" />
						Group
					</button>
				)}
			</div>
		</div>
	);
}

function OutcomeSelect({
	label,
	value,
	onChange,
	statusOption,
}: {
	label: string;
	value: RuleOutcome | undefined;
	onChange: (v: RuleOutcome | undefined) => void;
	statusOption?: boolean;
}) {
	return (
		<select
			class={`input sm outcome ${value ? OUTCOME_CLASS[value] : ""}`}
			aria-label={label}
			value={value ?? ""}
			onChange={(e) =>
				onChange((e.currentTarget.value as RuleOutcome) || undefined)
			}
		>
			{statusOption && (
				<option value="">the target’s status decides</option>
			)}
			{OUTCOMES.map((o) => (
				<option key={o} value={o}>
					{OUTCOME_LABEL[o]}
				</option>
			))}
		</select>
	);
}

function RuleCard({
	link,
	rule,
	index,
	count,
	hit,
}: {
	link: RequiresLink;
	rule: Rule;
	index: number;
	count: number;
	hit: boolean;
}) {
	const { ws } = useDerived();
	const result = groupResult(ws, link, rule.when);
	const move = (delta: number) =>
		setRules(link.id, (rules) => {
			const next = [...rules];
			next.splice(index + delta, 0, ...next.splice(index, 1));
			return next;
		});
	return (
		<li class={`rule${hit ? " hit" : ""}`}>
			<div class="rh">
				<b>Rule {index + 1}</b>
				<span class={`pill ${hit ? OUTCOME_CLASS[rule.then] : ""}`}>
					{hit
						? "decides now"
						: result === "incomplete"
							? "not finished"
							: result
								? "matches, but an earlier rule wins"
								: "no match"}
				</span>
				<span class="grow" />
				<button
					type="button"
					class="btn ic sm"
					aria-label={`Move rule ${index + 1} up`}
					disabled={index === 0}
					onClick={() => move(-1)}
				>
					<Icon name="up" />
				</button>
				<button
					type="button"
					class="btn ic sm"
					aria-label={`Move rule ${index + 1} down`}
					disabled={index === count - 1}
					onClick={() => move(1)}
				>
					<Icon name="down" />
				</button>
				<button
					type="button"
					class="btn ic sm dng"
					aria-label={`Delete rule ${index + 1}`}
					title="Delete rule"
					onClick={() =>
						setRules(link.id, (rules) =>
							rules.filter((r) => r.id !== rule.id),
						)
					}
				>
					<Icon name="trash" />
				</button>
			</div>
			<GroupEditor
				link={link}
				ruleId={rule.id}
				group={rule.when}
				depth={0}
			/>
			<div class="then">
				then
				<OutcomeSelect
					label={`Rule ${index + 1} outcome`}
					value={rule.then}
					onChange={(v) =>
						v &&
						setRules(link.id, (rules) =>
							rules.map((r) =>
								r.id === rule.id ? { ...r, then: v } : r,
							),
						)
					}
				/>
			</div>
		</li>
	);
}

/** Ordered rules for one link: the first that matches decides its state. */
export function RulesEditor({ link }: { link: RequiresLink }) {
	const { ws, ev } = useDerived();
	const rules = link.rules ?? [];
	const hit = ev.ruleHit.get(link.id);
	const targetProps = propsOf(ws, link.to);
	const target = ws.nodes[link.to]?.name || "the target";
	return (
		<section class="rules" aria-label="Rules">
			<h3>Rules{rules.length > 1 ? " · first match wins" : ""}</h3>
			{rules.length === 0 && (
				<p class="muted">
					{targetProps.length
						? `Without rules, ${target}’s status decides. Add a rule to check its properties instead, such as “Prod equals Deployed”.`
						: `Rules check ${target}’s properties. Give it a type with properties to add rules.`}
				</p>
			)}
			{rules.length > 0 && (
				<ol class="rule-list">
					{rules.map((r, i) => (
						<RuleCard
							key={r.id}
							link={link}
							rule={r}
							index={i}
							count={rules.length}
							hit={hit === i}
						/>
					))}
					<li class={`rule otherwise${hit === -1 ? " hit" : ""}`}>
						<div class="then">
							Otherwise
							<OutcomeSelect
								label="When no rule matches"
								value={link.fallback}
								statusOption
								onChange={(fallback) =>
									commit(
										updateLink(getState().ws, link.id, {
											fallback,
										}),
									)
								}
							/>
						</div>
					</li>
				</ol>
			)}
			{targetProps.length > 0 && (
				<button
					type="button"
					class="btn o sm"
					onClick={() => setRules(link.id, (r) => [...r, newRule()])}
				>
					<Icon name="plus" />
					Add rule
				</button>
			)}
		</section>
	);
}
