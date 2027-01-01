import { useEffect, useRef, useState } from "preact/hooks";
import {
	isEmpty,
	isUrl,
	parseInput,
	rangeText,
	validate,
} from "../model/schema";
import type { PropertyDef, PropertyValue, StatusMeaning } from "../model/types";
import { Icon } from "./icons";

export const MEANING_LABEL: Record<StatusMeaning, string> = {
	done: "Done",
	partial: "In progress",
	notDone: "Not started",
};

function toText(prop: PropertyDef, value: PropertyValue | undefined): string {
	if (value === undefined || value === null) return "";
	if (prop.kind === "jsonSchema") return JSON.stringify(value, null, 2);
	return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function same(
	a: PropertyValue | undefined,
	b: PropertyValue | undefined,
): boolean {
	return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

interface FieldProps {
	/** Unique per node and property, for the input's id. */
	uid: string;
	prop: PropertyDef;
	value: PropertyValue | undefined;
	isStatus: boolean;
	/** For the status property: options that can't be chosen now, and why. */
	statusLimits?: { disabled: string[]; note: string };
	/** Something to know about the property on this node. */
	hint?: string;
	onCommit: (value: PropertyValue | undefined) => void;
}

function Label({
	prop,
	isStatus,
	htmlFor,
}: {
	prop: PropertyDef;
	isStatus: boolean;
	htmlFor?: string;
}) {
	const Tag = htmlFor ? "label" : "span";
	return (
		<Tag class="field-label" for={htmlFor}>
			{prop.name || "Unnamed"}
			{prop.required && (
				<i class="req" title="Required">
					*
				</i>
			)}
			{isStatus && <em class="tag">status</em>}
			{prop.alwaysShow && (
				<em class="eye" title="Shown on the card">
					<Icon name="eye" />
					<span class="sr">shown on the card</span>
				</em>
			)}
		</Tag>
	);
}

function ErrorText({ id, text }: { id: string; text: string | undefined }) {
	if (!text) return null;
	return (
		<span class="err-t" id={id} role="alert">
			<Icon name="warn" />
			{text}
		</span>
	);
}

/** Fields typed as text: kept as a draft until the value is valid, then saved. */
function TextField({ uid, prop, value, isStatus, onCommit }: FieldProps) {
	const [draft, setDraft] = useState(() => toText(prop, value));
	const [draftError, setDraftError] = useState<string>();
	const draftRef = useRef(draft);
	// Follow outside changes (undo, a type edit), but never fight the typist:
	// a draft that already means the stored value is left as typed.
	useEffect(() => {
		const parsed = parseInput(prop, draftRef.current);
		if (!("value" in parsed) || !same(parsed.value, value)) {
			const text = toText(prop, value);
			draftRef.current = text;
			setDraft(text);
			setDraftError(undefined);
		}
	}, [value, prop]);
	const onInput = (text: string) => {
		draftRef.current = text;
		setDraft(text);
		const parsed = parseInput(prop, text);
		const problem =
			"error" in parsed ? parsed.error : validate(prop, parsed.value);
		if (problem) {
			setDraftError(`${problem} Not saved yet.`);
			return;
		}
		setDraftError(undefined);
		if ("value" in parsed && !same(parsed.value, value))
			onCommit(parsed.value);
	};
	const shown = draftError ?? validate(prop, value);
	const errId = `${uid}-err`;
	const common = {
		id: uid,
		class: `input${shown ? " bad" : ""}`,
		value: draft,
		"aria-invalid": shown ? true : undefined,
		"aria-describedby": shown ? errId : undefined,
		onInput: (e: { currentTarget: { value: string } }) =>
			onInput(e.currentTarget.value),
	};
	let input;
	if (prop.kind === "longText") input = <textarea {...common} rows={3} />;
	else if (prop.kind === "jsonSchema")
		input = (
			<textarea
				{...common}
				class={`${common.class} mono`}
				rows={5}
				spellcheck={false}
				placeholder="No schema"
			/>
		);
	else if (prop.kind === "number")
		input = (
			<input
				{...common}
				inputMode="decimal"
				placeholder={rangeText(prop) || undefined}
			/>
		);
	else if (prop.kind === "date") input = <input {...common} type="date" />;
	else if (prop.kind === "url")
		input = (
			<span class="input-row">
				<input
					{...common}
					type="url"
					inputMode="url"
					placeholder="https://"
				/>
				{typeof value === "string" && isUrl(value) && (
					<a
						class="btn ic o"
						href={value}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={`Open ${prop.name}`}
						title="Open in a new tab"
					>
						<Icon name="external" />
					</a>
				)}
			</span>
		);
	else input = <input {...common} />;
	return (
		<div class="field">
			<Label prop={prop} isStatus={isStatus} htmlFor={uid} />
			{input}
			<ErrorText id={errId} text={shown} />
		</div>
	);
}

function EnumField({
	uid,
	prop,
	value,
	isStatus,
	statusLimits,
	hint,
	onCommit,
}: FieldProps) {
	const options = prop.options ?? [];
	const current = options.find((o) => o.id === value);
	const problem = validate(prop, value);
	const errId = `${uid}-err`;
	const off = (id: string) =>
		id !== value && !!statusLimits?.disabled.includes(id);
	return (
		<div class="field">
			<Label prop={prop} isStatus={isStatus} htmlFor={uid} />
			<select
				id={uid}
				class={`input${problem ? " bad" : ""}`}
				value={typeof value === "string" ? value : ""}
				// Nothing else to choose.
				disabled={
					!!statusLimits &&
					options.every((o) => o.id === value || off(o.id))
				}
				aria-invalid={problem ? true : undefined}
				aria-describedby={
					[problem && errId, (statusLimits || hint) && `${uid}-note`]
						.filter(Boolean)
						.join(" ") || undefined
				}
				onChange={(e) => onCommit(e.currentTarget.value || undefined)}
			>
				{(!prop.required || isEmpty(value)) && (
					<option value="" disabled={!!statusLimits}>
						—
					</option>
				)}
				{!isEmpty(value) && !current && (
					<option value={String(value)}>(removed option)</option>
				)}
				{options.map((o) => (
					<option key={o.id} value={o.id} disabled={off(o.id)}>
						{o.label || "Untitled option"}
					</option>
				))}
			</select>
			{statusLimits || hint ? (
				<span class="hint-t" id={`${uid}-note`}>
					{statusLimits?.note ?? hint}
				</span>
			) : (
				isStatus &&
				current?.meaning &&
				// Only when its name doesn't say so already.
				current.label.trim().toLowerCase() !==
					MEANING_LABEL[current.meaning].toLowerCase() && (
					<span class="hint-t">
						Counts as {MEANING_LABEL[current.meaning].toLowerCase()}
					</span>
				)
			)}
			<ErrorText id={errId} text={problem} />
		</div>
	);
}

function MultiField({ uid, prop, value, isStatus, onCommit }: FieldProps) {
	const chosen = Array.isArray(value) ? value.map(String) : [];
	const problem = validate(prop, value);
	const errId = `${uid}-err`;
	const toggle = (id: string, on: boolean) => {
		const next = on ? [...chosen, id] : chosen.filter((c) => c !== id);
		// Keep option order, so the same choice is always the same value.
		const order = (prop.options ?? []).map((o) => o.id);
		next.sort((a, b) => order.indexOf(a) - order.indexOf(b));
		onCommit(next);
	};
	return (
		<fieldset
			class="field"
			aria-invalid={problem ? true : undefined}
			aria-describedby={problem ? errId : undefined}
		>
			<legend>
				<Label prop={prop} isStatus={isStatus} />
			</legend>
			<div class="checks">
				{(prop.options ?? []).map((o) => (
					<label key={o.id} class="check">
						<input
							type="checkbox"
							checked={chosen.includes(o.id)}
							onChange={(e) =>
								toggle(o.id, e.currentTarget.checked)
							}
						/>
						{o.label || "Untitled option"}
					</label>
				))}
			</div>
			<ErrorText id={errId} text={problem} />
		</fieldset>
	);
}

function BoolField({ uid, prop, value, isStatus, onCommit }: FieldProps) {
	const problem = validate(prop, value);
	return (
		<div class="field">
			<label class="check" for={uid}>
				<input
					id={uid}
					type="checkbox"
					checked={value === true}
					onChange={(e) => onCommit(e.currentTarget.checked)}
				/>
				<Label prop={prop} isStatus={isStatus} />
			</label>
			<ErrorText id={`${uid}-err`} text={problem} />
		</div>
	);
}

/** The input for one property, chosen by its kind and validated as you type. */
export function PropertyField(props: FieldProps) {
	switch (props.prop.kind) {
		case "enum":
			return <EnumField {...props} />;
		case "multiEnum":
			return <MultiField {...props} />;
		case "boolean":
			return <BoolField {...props} />;
		default:
			return <TextField {...props} />;
	}
}
