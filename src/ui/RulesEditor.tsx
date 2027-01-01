import { useEffect, useRef, useState } from "preact/hooks";
import { PROGRESSES } from "../model/file";
import {
	OPERATORS,
	OP_LABEL,
	OUTCOME_LABEL,
	PROGRESS_LABEL,
	comparableKinds,
	groupResult,
	itemResult,
	mapItem,
	newClause,
	newGroup,
	newProgressClause,
	newRule,
	retarget,
	takesList,
	takesOperand,
	type ClauseResult,
	type RuleContext,
} from "../model/rules";
import { nodeProperties, propertyLabels } from "../model/schema";
import type {
	Clause,
	Group,
	Operator,
	ProgressClause,
	PropertyDef,
	PropertyValue,
	Rule,
	RuleItem,
	RuleOutcome,
	Workspace,
} from "../model/types";
import { useDerived } from "../state/store";
import { Icon } from "./icons";

const OUTCOMES: RuleOutcome[] = ["met", "warning", "blocked"];
const OUTCOME_CLASS: Record<RuleOutcome, string> = {
	met: "met",
	warning: "warn",
	blocked: "block",
};
/** Nested groups beyond this get hard to read in a side panel. */
const MAX_DEPTH = 2;

/** Properties under a heading, such as the type they belong to. */
export interface PropGroup {
	name: string;
	props: PropertyDef[];
}

interface Rules {
	rules?: Rule[];
	fallback?: RuleOutcome;
}

/** What the rules belong to: one link, or a relationship and so all its links. */
export interface RuleOwner extends Rules {
	change: (fn: (now: Rules) => Rules, key?: string) => void;
	/** Properties of the second node, which the rules check, and of the first. */
	to: PropGroup[];
	from: PropGroup[];
	/** The link that the rules decide now; left out for a relationship. */
	on?: RuleContext;
	hit?: number;
}

const all = (groups: PropGroup[]) => groups.flatMap((g) => g.props);

function setRules(
	owner: RuleOwner,
	fn: (rules: Rule[]) => Rule[],
	key?: string,
): void {
	owner.change(({ rules, fallback }) => {
		const next = fn(rules ?? []);
		return next.length
			? { rules: next, fallback }
			: { rules: undefined, fallback: undefined };
	}, key);
}

function setItem(
	owner: RuleOwner,
	ruleId: string,
	itemId: string,
	fn: (item: RuleItem) => RuleItem | null,
	key?: string,
): void {
	setRules(
		owner,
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
export function propsOfNode(ws: Workspace, nodeId: string): PropGroup[] {
	const node = ws.nodes[nodeId];
	const labels = propertyLabels(ws, node);
	return [
		{
			name: node?.name || "Untitled",
			props: nodeProperties(ws, node).map((p) => ({
				...p,
				name: labels.get(p.id) ?? p.name,
			})),
		},
	].filter((g) => g.props.length);
}

/** The properties of these types, or of all. */
export function propsOfTypes(ws: Workspace, typeIds?: string[]): PropGroup[] {
	return Object.values(ws.types)
		.filter((t) => t.properties.length && (typeIds?.includes(t.id) ?? true))
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((t) => ({
			name: t.name || "Untitled type",
			props: t.properties,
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

/** The value of the property list's entry for the node's progress. */
const PROGRESS = "progress";

function ItemEditor({
	owner,
	ruleId,
	item,
}: {
	owner: RuleOwner;
	ruleId: string;
	item: Clause | ProgressClause;
}) {
	const { ev } = useDerived();
	const clause = item.kind === "clause" ? item : undefined;
	const prop = all(owner.to).find((p) => p.id === clause?.propertyId);
	const set = (fn: (c: Clause) => Clause, key?: string) =>
		setItem(
			owner,
			ruleId,
			item.id,
			(x) => (x.kind === "clause" ? fn(x) : x),
			key,
		);
	const fits = (p: PropertyDef) =>
		!!prop && comparableKinds(prop.kind).includes(p.kind);
	const deps = owner.from
		.map((g) => ({ ...g, props: g.props.filter(fits) }))
		.filter((g) => g.props.length);
	const operandKey =
		clause?.operand.from === "dependent"
			? `dep:${clause.operand.propertyId ?? ""}`
			: "value";
	return (
		<li class="clause">
			<div class="cl">
				{owner.on && (
					<ResultMark result={itemResult(ev.seen, owner.on, item)} />
				)}
				<select
					class={`input sm tok-p${prop || !clause ? "" : " bad"}`}
					aria-label="What to check"
					value={clause ? (prop?.id ?? "") : PROGRESS}
					onChange={(e) => {
						const v = e.currentTarget.value;
						const next = all(owner.to).find((p) => p.id === v);
						setItem(owner, ruleId, item.id, (x) =>
							v === PROGRESS
								? { ...newProgressClause(), id: x.id }
								: retarget(
										x.kind === "clause"
											? x
											: { ...newClause(), id: x.id },
										next,
									),
						);
					}}
				>
					{clause && !prop && (
						<option value="">
							{clause.propertyId ? "Removed property" : "Choose…"}
						</option>
					)}
					<option value={PROGRESS}>Progress</option>
					{owner.to.map((g) => (
						<optgroup key={g.name} label={g.name}>
							{g.props.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name || "Unnamed"}
								</option>
							))}
						</optgroup>
					))}
				</select>
				<button
					type="button"
					class="btn ic sm cl-x"
					aria-label="Remove condition"
					title="Remove condition"
					onClick={() => setItem(owner, ruleId, item.id, () => null)}
				>
					<Icon name="trash" />
				</button>
			</div>
			{item.kind === "progress" && (
				<div class="cl operand">
					<span
						class="checks sm"
						role="group"
						aria-label="Progress is one of"
					>
						{PROGRESSES.map((p) => (
							<label key={p} class="check">
								<input
									type="checkbox"
									checked={item.is.includes(p)}
									onChange={(e) => {
										const on = e.currentTarget.checked;
										setItem(owner, ruleId, item.id, (x) =>
											x.kind === "progress"
												? {
														...x,
														is: PROGRESSES.filter(
															(q) =>
																q === p
																	? on
																	: x.is.includes(
																			q,
																		),
														),
													}
												: x,
										);
									}}
								/>
								{PROGRESS_LABEL[p]}
							</label>
						))}
					</span>
				</div>
			)}
			{clause && prop && (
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
								{deps.map((g) => (
									<optgroup
										key={g.name}
										label={`The first node: ${g.name}`}
									>
										{g.props.map((p) => (
											<option
												key={p.id}
												value={`dep:${p.id}`}
											>
												its {p.name}
											</option>
										))}
									</optgroup>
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
	owner,
	ruleId,
	group,
	depth,
}: {
	owner: RuleOwner;
	ruleId: string;
	group: Group;
	depth: number;
}) {
	const add = (item: RuleItem) =>
		setItem(owner, ruleId, group.id, (g) =>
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
						setItem(owner, ruleId, group.id, (g) =>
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
							setItem(owner, ruleId, group.id, () => null)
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
								owner={owner}
								ruleId={ruleId}
								group={item}
								depth={depth + 1}
							/>
						</li>
					) : (
						<ItemEditor
							key={item.id}
							owner={owner}
							ruleId={ruleId}
							item={item}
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
			{statusOption && <option value="">its progress decides</option>}
			{OUTCOMES.map((o) => (
				<option key={o} value={o}>
					{OUTCOME_LABEL[o]}
				</option>
			))}
		</select>
	);
}

function RuleCard({
	owner,
	rule,
	index,
	count,
	hit,
}: {
	owner: RuleOwner;
	rule: Rule;
	index: number;
	count: number;
	hit: boolean;
}) {
	const { ev } = useDerived();
	const result = owner.on && groupResult(ev.seen, owner.on, rule.when);
	const move = (delta: number) =>
		setRules(owner, (rules) => {
			const next = [...rules];
			next.splice(index + delta, 0, ...next.splice(index, 1));
			return next;
		});
	return (
		<li class={`rule${hit ? " hit" : ""}`}>
			<div class="rh">
				<b>Rule {index + 1}</b>
				<span
					class={`pill ${hit ? OUTCOME_CLASS[rule.then] : ""}`}
					hidden={result === undefined}
				>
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
						setRules(owner, (rules) =>
							rules.filter((r) => r.id !== rule.id),
						)
					}
				>
					<Icon name="trash" />
				</button>
			</div>
			<GroupEditor
				owner={owner}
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
						setRules(owner, (rules) =>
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

/** Ordered rules: the first that matches decides a link's state. */
export function RulesEditor({
	owner,
	empty,
}: {
	owner: RuleOwner;
	/** What happens without rules. */
	empty: string;
}) {
	const { hit, rules = [] } = owner;
	return (
		<section class="rules" aria-label="Rules">
			<h3>Rules{rules.length > 1 ? " · first match wins" : ""}</h3>
			{rules.length === 0 && <p class="muted">{empty}</p>}
			{rules.length > 0 && (
				<ol class="rule-list">
					{rules.map((r, i) => (
						<RuleCard
							key={r.id}
							owner={owner}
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
								value={owner.fallback}
								statusOption
								onChange={(fallback) =>
									owner.change((now) => ({
										...now,
										fallback,
									}))
								}
							/>
						</div>
					</li>
				</ol>
			)}
			<button
				id="add-rule"
				type="button"
				class="btn o sm"
				onClick={() =>
					setRules(owner, (r) => [
						...r,
						// Without properties, progress is all there is to check.
						all(owner.to).length
							? newRule()
							: {
									...newRule(),
									when: {
										...newGroup(),
										items: [newProgressClause()],
									},
								},
					])
				}
			>
				<Icon name="plus" />
				Add rule
			</button>
		</section>
	);
}
