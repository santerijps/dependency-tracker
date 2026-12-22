import { Fragment, type Ref } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { newId } from "../model/edit";
import {
	KIND_LABEL,
	KINDS,
	addProperty,
	addType,
	addTypeToAll,
	deleteType,
	guessMeaning,
	hasOptions,
	moveProperty,
	nodeIssues,
	nodesOfType,
	relabelStatus,
	removeProperty,
	updateProperty,
	updateType,
} from "../model/schema";
import type {
	EnumOption,
	NodeType,
	PropertyDef,
	PropertyKind,
	StatusMeaning,
} from "../model/types";
import {
	commit,
	getState,
	setState,
	undo,
	redo,
	useStore,
} from "../state/store";
import { MEANING_LABEL } from "./fields";
import { Icon } from "./icons";

function kindSummary(prop: PropertyDef): string {
	const base = KIND_LABEL[prop.kind];
	if (hasOptions(prop.kind)) {
		const n = prop.options?.length ?? 0;
		return `${base} · ${n} ${n === 1 ? "option" : "options"}`;
	}
	if (
		prop.kind === "number" &&
		(prop.min !== undefined || prop.max !== undefined)
	)
		return `${base} · ${prop.min ?? "…"} to ${prop.max ?? "…"}`;
	return base;
}

function editProp(
	typeId: string,
	propId: string,
	patch: Partial<Omit<PropertyDef, "id">>,
	key?: string,
) {
	commit(
		updateProperty(getState().ws, typeId, propId, patch),
		key && `${key}:${propId}`,
	);
}

/** A number box that saves only when what is typed is a number, or empty. */
function NumberInput({
	id,
	label,
	value,
	invalid,
	onCommit,
}: {
	id: string;
	label: string;
	value: number | undefined;
	invalid?: string;
	onCommit: (n: number | undefined) => void;
}) {
	const [draft, setDraft] = useState(
		value === undefined ? "" : String(value),
	);
	const [bad, setBad] = useState(false);
	useEffect(() => {
		setDraft((d) =>
			Number(d) === value || (d.trim() === "" && value === undefined)
				? d
				: value === undefined
					? ""
					: String(value),
		);
	}, [value]);
	const error = bad ? "Must be a number. Not saved yet." : invalid;
	return (
		<div class="field">
			<label class="field-label" for={id}>
				{label}
			</label>
			<input
				id={id}
				class={`input${error ? " bad" : ""}`}
				inputMode="decimal"
				value={draft}
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? `${id}-err` : undefined}
				onInput={(e) => {
					const text = e.currentTarget.value;
					setDraft(text);
					const t = text.trim().replace(",", ".");
					const n = Number(t);
					if (t !== "" && !Number.isFinite(n)) return setBad(true);
					setBad(false);
					onCommit(t === "" ? undefined : n);
				}}
			/>
			{error && (
				<span class="err-t" id={`${id}-err`} role="alert">
					<Icon name="warn" />
					{error}
				</span>
			)}
		</div>
	);
}

function OptionsEditor({ type, prop }: { type: NodeType; prop: PropertyDef }) {
	const isStatus = type.statusPropertyId === prop.id;
	const options = prop.options ?? [];
	const contradictory = isStatus
		? options.filter(
				(o) =>
					o.meaning === "notDone" && guessMeaning(o.label) === "done",
			)
		: [];
	const set = (next: EnumOption[], key?: string) =>
		editProp(type.id, prop.id, { options: next }, key);
	const lastRef = useRef<HTMLInputElement>(null);
	const [focusLast, setFocusLast] = useState(false);
	useEffect(() => {
		if (focusLast) {
			lastRef.current?.select();
			setFocusLast(false);
		}
	}, [focusLast]);
	return (
		<div class={`opts${isStatus ? " status" : ""}`}>
			<span class="h">{isStatus ? "Status options" : "Options"}</span>
			{isStatus && <span class="h">Counts as</span>}
			<span />
			{options.map((o, i) => (
				<Fragment key={o.id}>
					<input
						ref={i === options.length - 1 ? lastRef : undefined}
						class={`input${o.label.trim() ? "" : " bad"}`}
						aria-label={`Option ${i + 1}`}
						value={o.label}
						onInput={(e) =>
							set(
								options.map((x) => {
									if (x.id !== o.id) return x;
									const label = e.currentTarget.value;
									return isStatus
										? relabelStatus(x, label)
										: { ...x, label };
								}),
								`opt:${o.id}`,
							)
						}
					/>
					{isStatus && (
						<select
							class="input"
							aria-label={`${o.label || `Option ${i + 1}`} counts as`}
							value={o.meaning ?? ""}
							onChange={(e) =>
								set(
									options.map((x) =>
										x.id === o.id
											? {
													...x,
													meaning:
														(e.currentTarget
															.value as StatusMeaning) ||
														undefined,
												}
											: x,
									),
								)
							}
						>
							<option value="">Choose…</option>
							{(["notDone", "partial", "done"] as const).map(
								(m) => (
									<option key={m} value={m}>
										{MEANING_LABEL[m]}
									</option>
								),
							)}
						</select>
					)}
					<button
						type="button"
						class="btn ic"
						aria-label={`Remove option ${o.label}`}
						title="Remove option"
						disabled={options.length <= 1}
						onClick={() =>
							set(options.filter((x) => x.id !== o.id))
						}
					>
						<Icon name="trash" />
					</button>
				</Fragment>
			))}
			<button
				type="button"
				class="btn sm addr"
				onClick={() => {
					set([
						...options,
						{
							id: newId(),
							label: `Option ${options.length + 1}`,
						},
					]);
					setFocusLast(true);
				}}
			>
				<Icon name="plus" />
				Add option
			</button>
			{isStatus && options.some((o) => !o.meaning) && (
				<span class="err-t wide">
					<Icon name="warn" />
					Options without “counts as” leave dependents untracked.
				</span>
			)}
			{contradictory.map((o) => (
				<span key={o.id} class="err-t wide">
					<Icon name="warn" />“{o.label}” counts as not done, so it
					blocks dependents.
				</span>
			))}
		</div>
	);
}

function PropertySettings({
	type,
	prop,
}: {
	type: NodeType;
	prop: PropertyDef;
}) {
	if (hasOptions(prop.kind)) return <OptionsEditor type={type} prop={prop} />;
	if (prop.kind === "number")
		return (
			<div class="g2">
				<NumberInput
					id={`min-${prop.id}`}
					label="Minimum"
					value={prop.min}
					onCommit={(min) =>
						editProp(type.id, prop.id, { min }, "min")
					}
				/>
				<NumberInput
					id={`max-${prop.id}`}
					label="Maximum"
					value={prop.max}
					invalid={
						prop.min !== undefined &&
						prop.max !== undefined &&
						prop.min > prop.max
							? "Maximum is below the minimum: no value can fit."
							: undefined
					}
					onCommit={(max) =>
						editProp(type.id, prop.id, { max }, "max")
					}
				/>
			</div>
		);
	return (
		<p class="muted">
			{KIND_LABEL[prop.kind]} has no settings
			{prop.kind === "jsonSchema"
				? ". Values must be a JSON object."
				: prop.kind === "url"
					? ". Values must start with http:// or https://."
					: "."}
		</p>
	);
}

function PropertyRow({
	type,
	prop,
	index,
	open,
	onOpen,
	nameRef,
}: {
	type: NodeType;
	prop: PropertyDef;
	index: number;
	open: boolean;
	onOpen: () => void;
	nameRef?: Ref<HTMLInputElement>;
}) {
	const isStatus = type.statusPropertyId === prop.id;
	const dupe = type.properties.some(
		(p) => p.id !== prop.id && p.name.trim() === prop.name.trim(),
	);
	const nameError = !prop.name.trim()
		? "Needs a name."
		: dupe
			? "Another property has this name."
			: undefined;
	const label = prop.name || `Property ${index + 1}`;
	return (
		<>
			<tr class={open ? "open" : ""}>
				<td class="ord">
					<button
						type="button"
						class="btn ic sm"
						aria-label={`Move ${label} up`}
						disabled={index === 0}
						onClick={() =>
							commit(
								moveProperty(
									getState().ws,
									type.id,
									prop.id,
									-1,
								),
							)
						}
					>
						<Icon name="up" />
					</button>
					<button
						type="button"
						class="btn ic sm"
						aria-label={`Move ${label} down`}
						disabled={index === type.properties.length - 1}
						onClick={() =>
							commit(
								moveProperty(
									getState().ws,
									type.id,
									prop.id,
									1,
								),
							)
						}
					>
						<Icon name="down" />
					</button>
				</td>
				<td>
					<input
						ref={nameRef}
						class={`input${nameError ? " bad" : ""}`}
						aria-label="Property name"
						aria-invalid={nameError ? true : undefined}
						title={nameError}
						value={prop.name}
						onFocus={onOpen}
						onInput={(e) =>
							editProp(
								type.id,
								prop.id,
								{ name: e.currentTarget.value },
								"pname",
							)
						}
					/>
				</td>
				<td>
					<select
						class="input"
						aria-label={`${label} kind`}
						title={kindSummary(prop)}
						value={prop.kind}
						onFocus={onOpen}
						onChange={(e) =>
							editProp(type.id, prop.id, {
								kind: e.currentTarget.value as PropertyKind,
							})
						}
					>
						{KINDS.map((k) => (
							<option key={k} value={k}>
								{KIND_LABEL[k]}
							</option>
						))}
					</select>
				</td>
				<td class="c">
					<input
						type="checkbox"
						aria-label={`${label} is required`}
						checked={prop.required}
						onChange={(e) =>
							editProp(type.id, prop.id, {
								required: e.currentTarget.checked,
							})
						}
					/>
				</td>
				<td class="c">
					<input
						type="checkbox"
						aria-label={`Show ${label} on the card`}
						checked={prop.alwaysShow}
						onChange={(e) =>
							editProp(type.id, prop.id, {
								alwaysShow: e.currentTarget.checked,
							})
						}
					/>
				</td>
				<td class="c">
					<input
						type="radio"
						name={`status-${type.id}`}
						aria-label={`${label} is the status`}
						title={
							prop.kind === "enum"
								? "Use as the status"
								: "Only a dropdown can be the status"
						}
						disabled={prop.kind !== "enum"}
						checked={isStatus}
						onClick={() => {
							commit(
								updateType(getState().ws, type.id, {
									statusPropertyId: isStatus
										? undefined
										: prop.id,
								}),
							);
							onOpen();
						}}
					/>
				</td>
				<td class="c">
					<button
						type="button"
						class="btn ic sm"
						aria-label={`Settings for ${label}`}
						aria-expanded={open}
						title="Settings"
						onClick={onOpen}
					>
						<Icon name={open ? "down" : "right"} />
					</button>
					<button
						type="button"
						class="btn ic sm dng"
						aria-label={`Delete ${label}`}
						title="Delete property"
						onClick={() =>
							commit(
								removeProperty(getState().ws, type.id, prop.id),
							)
						}
					>
						<Icon name="trash" />
					</button>
				</td>
			</tr>
			{open && (
				<tr class="settings">
					<td />
					<td colSpan={6}>
						<div class="settings-box">
							{nameError && (
								<span class="err-t">
									<Icon name="warn" />
									{nameError}
								</span>
							)}
							<PropertySettings type={type} prop={prop} />
						</div>
					</td>
				</tr>
			)}
		</>
	);
}

function TypeBody({ type }: { type: NodeType }) {
	const ws = useStore((s) => s.ws);
	const [openId, setOpenId] = useState<string | undefined>(
		type.statusPropertyId ?? type.properties[0]?.id,
	);
	const [focusId, setFocusId] = useState<string>();
	const newRef = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (focusId) {
			newRef.current?.select();
			setFocusId(undefined);
		}
	}, [focusId]);
	const nodes = nodesOfType(ws, type.id);
	const without = Object.keys(ws.nodes).length - nodes.length;
	const flagged = nodes.filter(
		(n) => Object.keys(nodeIssues(ws, n)).length > 0,
	).length;
	return (
		<div class="tb">
			<div class="type-head">
				<div class="field">
					<label class="field-label" for="type-name">
						Type name
					</label>
					<input
						id="type-name"
						class={`input${type.name.trim() ? "" : " bad"}`}
						value={type.name}
						aria-invalid={type.name.trim() ? undefined : true}
						onInput={(e) =>
							commit(
								updateType(getState().ws, type.id, {
									name: e.currentTarget.value,
								}),
								`tname:${type.id}`,
							)
						}
					/>
				</div>
				<button
					type="button"
					class="btn o dng"
					onClick={() => commit(deleteType(getState().ws, type.id))}
				>
					<Icon name="trash" />
					Delete type
				</button>
			</div>
			<div class="type-default">
				<label class="check">
					<input
						type="checkbox"
						checked={type.addToNew === true}
						onChange={(e) =>
							commit(
								updateType(getState().ws, type.id, {
									addToNew:
										e.currentTarget.checked || undefined,
								}),
							)
						}
					/>
					Add to new nodes
				</label>
				<span class="muted">
					{type.addToNew
						? "Every node you create starts with this type."
						: "Make this one of the types every new node starts with."}
				</span>
				{type.addToNew && without > 0 && (
					<button
						type="button"
						class="btn sm o"
						onClick={() =>
							commit(addTypeToAll(getState().ws, type.id))
						}
					>
						<Icon name="plus" />
						{without === 1
							? "Add to the 1 node without it"
							: `Add to the ${without} nodes without it`}
					</button>
				)}
			</div>
			{type.properties.length === 0 ? (
				<p class="muted">
					No properties yet. Add one for each fact you want to track,
					such as an owner, a version or a status.
				</p>
			) : (
				<div class="pt-wrap">
					<table class="pt">
						<thead>
							<tr>
								<th>
									<span class="sr">Order</span>
								</th>
								<th>Property</th>
								<th>Kind</th>
								<th class="c">Required</th>
								<th class="c">On card</th>
								<th class="c">Status</th>
								<th>
									<span class="sr">Actions</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{type.properties.map((p, i) => (
								<PropertyRow
									key={p.id}
									type={type}
									prop={p}
									index={i}
									open={openId === p.id}
									onOpen={() => setOpenId(p.id)}
									nameRef={
										p.id === focusId ? newRef : undefined
									}
								/>
							))}
						</tbody>
					</table>
				</div>
			)}
			<div class="type-foot">
				<button
					type="button"
					class="btn o"
					onClick={() => {
						const [next, id] = addProperty(getState().ws, type.id);
						commit(next);
						setOpenId(id);
						setFocusId(id);
					}}
				>
					<Icon name="plus" />
					Add property
				</button>
				<span class="muted">
					{nodes.length}{" "}
					{nodes.length === 1 ? "node uses" : "nodes use"} this type.
					{flagged > 0
						? ` ${flagged} ${flagged === 1 ? "has" : "have"} values that no longer fit; they are flagged, not deleted.`
						: " Values that no longer fit are flagged, not deleted."}
				</span>
			</div>
		</div>
	);
}

export function TypeEditor({ initial }: { initial?: string }) {
	const ws = useStore((s) => s.ws);
	const canUndo = useStore((s) => s.past.length > 0);
	const canRedo = useStore((s) => s.future.length > 0);
	const types = Object.values(ws.types).sort((a, b) =>
		a.name.localeCompare(b.name),
	);
	const [currentId, setCurrentId] = useState(initial ?? types[0]?.id);
	const current = (currentId && ws.types[currentId]) || types[0];
	const counts = new Map<string, number>();
	for (const n of Object.values(ws.nodes))
		for (const id of n.typeIds) counts.set(id, (counts.get(id) ?? 0) + 1);
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const close = () => setState({ dialog: null });
	const create = () => {
		const [next, id] = addType(getState().ws, "New type");
		commit(next);
		setCurrentId(id);
		requestAnimationFrame(() =>
			(
				document.getElementById("type-name") as HTMLInputElement | null
			)?.select(),
		);
	};
	return (
		<dialog
			ref={ref}
			class="modal types"
			aria-labelledby="types-title"
			onClose={close}
			onKeyDown={(e) => {
				const t = e.target as HTMLElement;
				if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
				if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
					e.preventDefault();
					e.shiftKey ? redo() : undo();
				}
			}}
		>
			<div class="mh">
				<Icon name="types" />
				<h2 id="types-title">Node types</h2>
				<span class="muted">{ws.name}</span>
				<button
					type="button"
					class="btn ic"
					aria-label="Close"
					onClick={close}
				>
					<Icon name="x" />
				</button>
			</div>
			<div class="tw">
				<nav class="tl" aria-label="Types">
					{types.map((t) => (
						<button
							key={t.id}
							type="button"
							class={`mi${t.id === current?.id ? " on" : ""}`}
							aria-current={
								t.id === current?.id ? "true" : undefined
							}
							onClick={() => setCurrentId(t.id)}
						>
							<span class="mi-text">
								{t.name || "Untitled type"}
							</span>
							{t.addToNew && <em class="tag">new nodes</em>}
							<small>{counts.get(t.id) ?? 0}</small>
						</button>
					))}
					{types.length > 0 && <hr class="msep" />}
					<button type="button" class="mi acc" onClick={create}>
						<Icon name="plus" />
						New type
					</button>
				</nav>
				{current ? (
					<TypeBody key={current.id} type={current} />
				) : (
					<div class="tb empty-types">
						<h3>No types yet</h3>
						<p class="muted">
							A type is a kind of node, like “Service” or “Story”,
							with the properties every node of that kind has. A
							node can have several. Nodes without a type are base
							nodes: just a name and a description.
						</p>
						<button type="button" class="btn p" onClick={create}>
							<Icon name="plus" />
							New type
						</button>
					</div>
				)}
			</div>
			<div class="mf">
				<button
					type="button"
					class="btn o"
					disabled={!canUndo}
					onClick={undo}
					title="Undo (Ctrl+Z)"
				>
					<Icon name="undo" />
					Undo
				</button>
				<button
					type="button"
					class="btn ic o"
					disabled={!canRedo}
					onClick={redo}
					aria-label="Redo"
					title="Redo (Ctrl+Shift+Z)"
				>
					<Icon name="redo" />
				</button>
				<span class="sp" />
				<span class="muted">Changes save as you go.</span>
				<button type="button" class="btn p" onClick={close}>
					Done
				</button>
			</div>
		</dialog>
	);
}
