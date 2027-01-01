import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Icon } from "./icons";

export interface ListItem {
	id: string;
	name: string;
	tag?: string;
	count: number;
}

/** With more entries than this, a list gets a search field. */
export const FEW = 8;

/** Selects the text of a field that has just been added. */
export function focusSoon(id: string): void {
	const focus = () => {
		const el = document.getElementById(id) as HTMLInputElement | null;
		el?.focus();
		el?.select();
		return !!el;
	};
	// Preact draws in a microtask, which is before this one: a key pressed next
	// can't come in between, however busy the browser is.
	queueMicrotask(() => {
		if (!focus()) setTimeout(focus, 0);
	});
}

export function FindField({
	label,
	value,
	onInput,
}: {
	label: string;
	value: string;
	onInput: (text: string) => void;
}) {
	return (
		<label class="filter-find">
			<Icon name="search" />
			<input
				aria-label={label}
				placeholder={label}
				value={value}
				onInput={(e) => onInput(e.currentTarget.value)}
			/>
		</label>
	);
}

/** A searchable list on the left, and the form of the chosen entry beside it. */
export function ListAndBody(props: {
	label: string;
	find: string;
	add: string;
	items: ListItem[];
	initial?: string;
	/** Makes an entry; gives its id, and the field to start typing in. */
	create: () => [id: string, fieldId: string];
	body: (id: string) => ComponentChildren;
	empty?: ComponentChildren;
}) {
	const { items } = props;
	const [chosen, setChosen] = useState(props.initial);
	const [query, setQuery] = useState("");
	const current = items.find((i) => i.id === chosen) ?? items[0];
	const q = query.trim().toLowerCase();
	const found = items.filter((i) => i.name.toLowerCase().includes(q));
	const create = () => {
		const [id, fieldId] = props.create();
		setQuery("");
		setChosen(id);
		focusSoon(fieldId);
	};
	const add = (cls: string) => (
		<button type="button" class={cls} onClick={create}>
			<Icon name="plus" />
			{props.add}
		</button>
	);
	return (
		<div class="tw">
			<nav class="tl" aria-label={props.label}>
				{(items.length > FEW || q) && (
					<FindField
						label={props.find}
						value={query}
						onInput={setQuery}
					/>
				)}
				{add("mi acc")}
				{items.length > 0 && <hr class="msep" />}
				{found.map((t) => (
					<button
						key={t.id}
						type="button"
						class={`mi${t.id === current?.id ? " on" : ""}`}
						aria-current={t.id === current?.id ? "true" : undefined}
						onClick={() => setChosen(t.id)}
					>
						<span class="mi-text">{t.name}</span>
						{t.tag && <em class="tag">{t.tag}</em>}
						<small>{t.count}</small>
					</button>
				))}
				{q && !found.length && (
					<p class="filter-none">Nothing found.</p>
				)}
			</nav>
			{current ? (
				props.body(current.id)
			) : (
				<div class="tb empty-types">
					{props.empty}
					{add("btn p")}
				</div>
			)}
		</div>
	);
}
