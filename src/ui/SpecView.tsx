import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import {
	endpointView,
	foldableKeys,
	isSpecField,
	specRows,
	type EndpointView,
	type ResponseView,
	type SpecField,
	type SpecRow,
} from "../model/apiView";
import { wayTo } from "../model/graph";
import { nodeProperties } from "../model/schema";
import { derive, select, setState, useStore } from "../state/store";
import { Icon } from "./icons";

/** "/orders/{orderId}" with its parameters picked out. */
function Path({ path }: { path: string }) {
	return (
		<code class="ep-path">
			{path
				.split(/(\{[^}]*\})/)
				.map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
		</code>
	);
}

/** Method and path; the node's own name comes first if it was renamed. */
export function EndpointTitle({
	spec,
	name,
	id,
}: {
	spec: EndpointView;
	name: string;
	id?: string;
}) {
	const line = (
		<>
			<span class="ep-verb">{spec.method}</span>
			<Path path={spec.path} />
		</>
	);
	if (!spec.method || !spec.path)
		return <h2 id={id}>{name || "Untitled"}</h2>;
	if (!name || name === `${spec.method} ${spec.path}`)
		return (
			<h2 id={id} class="ep-title">
				{line}
			</h2>
		);
	return (
		<>
			<h2 id={id}>{name}</h2>
			<div class="ep-title">{line}</div>
		</>
	);
}

/** A type whose format, such as "date-time", stays on one line. */
function Type({ type }: { type: string }) {
	const at = type.indexOf(", ");
	if (at < 0) return <>{type}</>;
	return (
		<>
			{type.slice(0, at + 2)}
			<span>{type.slice(at + 2)}</span>
		</>
	);
}

/** Which fields get a word: required ones going in, optional ones coming out. */
type Mark = "required" | "optional";

function Row({
	row,
	mark,
	onToggle,
}: {
	row: SpecRow;
	mark: Mark;
	onToggle: (key: string) => void;
}) {
	const { field: f, depth, inside, open } = row;
	const about = [f.description, ...f.notes].filter(Boolean);
	const name = (
		<>
			{inside.length > 0 && <span class="sr">{inside.join(", ")}: </span>}
			<code>{f.name}</code>
		</>
	);
	return (
		<li class="sf" style={{ "--depth": depth }}>
			<div class="sf-name">
				{open === undefined ? (
					name
				) : (
					<button
						type="button"
						class="sf-fold"
						aria-expanded={open}
						onClick={() => onToggle(row.key)}
					>
						<Icon name="right" />
						{name}
					</button>
				)}
				{f.required === (mark === "required") && (
					<span class={`sf-mark ${mark}`}>{mark}</span>
				)}
			</div>
			<div class="sf-type">
				<Type type={f.type} />
				{open === false &&
					` · ${f.children.length} ${f.children.length === 1 ? "field" : "fields"}`}
			</div>
			{(about.length > 0 || f.options.length > 0) && (
				<div class="sf-about">
					{about.map((line) => (
						<p key={line}>{line}</p>
					))}
					<Options options={f.options} />
				</div>
			)}
		</li>
	);
}

function Options({ options }: { options: string[] }) {
	if (!options.length) return null;
	return (
		<div class="sf-options">
			<span class="sr">One of: </span>
			{options.map((o) => (
				<code key={o}>{o}</code>
			))}
		</div>
	);
}

/** A titled list of fields, with deep objects folded. */
function Fields({
	title,
	body,
	fields,
	mark,
}: {
	title: string;
	/** For a body: the value the fields belong to. */
	body?: SpecField;
	fields: SpecField[];
	mark: Mark;
}) {
	const foldable = useMemo(() => foldableKeys(fields), [fields]);
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	const allOpen = foldable.every((k) => open.has(k));
	const toggle = (key: string) => {
		const next = new Set(open);
		if (!next.delete(key)) next.add(key);
		setOpen(next);
	};
	const about = body ? [body.description, ...body.notes].filter(Boolean) : [];
	return (
		<div class="spec-group">
			<div class="spec-group-h">
				<h4>{title}</h4>
				{body && <span>{body.type}</span>}
				{foldable.length > 0 && (
					<button
						type="button"
						class="btn sm"
						onClick={() =>
							setOpen(new Set(allOpen ? [] : foldable))
						}
					>
						{allOpen ? "Fold deep objects" : "Expand all"}
					</button>
				)}
			</div>
			{body && (about.length > 0 || body.options.length > 0) && (
				<div class="sf-about spec-body-about">
					{about.map((line) => (
						<p key={line}>{line}</p>
					))}
					<Options options={body.options} />
				</div>
			)}
			{fields.length > 0 && (
				<ul class="sfs">
					{specRows(fields, open).map((row) => (
						<Row
							key={row.key}
							row={row}
							mark={mark}
							onToggle={toggle}
						/>
					))}
				</ul>
			)}
		</div>
	);
}

function Body({ body, mark }: { body: SpecField | undefined; mark: Mark }) {
	if (!body) return <p class="muted">No body.</p>;
	return (
		<Fields title="Body" body={body} fields={body.children} mark={mark} />
	);
}

function statusName(status: string): string {
	return status === "default" ? "Any other" : status;
}

function ErrorRow({ response }: { response: ResponseView }) {
	return (
		<details class="spec-err">
			<summary>
				<Icon name="right" />
				<code>{statusName(response.status)}</code>
				<span>{response.description}</span>
			</summary>
			<Body body={response.body} mark="optional" />
		</details>
	);
}

/** Request, then response, then errors. Side by side where there is room. */
export function SpecSections({ spec }: { spec: EndpointView }) {
	const { parameters, request, responses, errors } = spec;
	return (
		<div class="spec">
			<section class="spec-side" aria-label="Request">
				<div class="spec-h">
					<h3>Request</h3>
				</div>
				{parameters.map((g) => (
					<Fields
						key={g.title}
						title={g.title}
						fields={g.fields}
						mark="required"
					/>
				))}
				{!parameters.length && !request ? (
					<p class="muted">No parameters or body.</p>
				) : (
					<Body body={request} mark="required" />
				)}
			</section>
			<section class="spec-side" aria-label="Response">
				{!responses.length && (
					<>
						<div class="spec-h">
							<h3>Response</h3>
						</div>
						<p class="muted">No success response described.</p>
					</>
				)}
				{responses.map((r) => (
					<div key={r.status} class="spec-res">
						<div class="spec-h">
							<h3>Response</h3>
							<code class="spec-status">
								{r.status === "default"
									? "Any status"
									: r.status}
							</code>
							<span>{r.description}</span>
						</div>
						<Body body={r.body} mark="optional" />
					</div>
				))}
				{errors.length > 0 && (
					<div class="spec-errs">
						<h4>Errors</h4>
						{errors.map((r) => (
							<ErrorRow key={r.status} response={r} />
						))}
					</div>
				)}
			</section>
		</div>
	);
}

/** The full view: the same sections with room to sit side by side. */
export function SpecDialog({ id }: { id: string }) {
	const ws = useStore((s) => s.ws);
	const ref = useRef<HTMLDialogElement>(null);
	const node = ws.nodes[id];
	const spec = useMemo(() => node && endpointView(ws, node), [ws, node]);
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	if (!node || !spec) return null;
	const path = wayTo(derive(ws).idx, id).map(
		(a) => ws.nodes[a]?.name || "Untitled",
	);
	const edit = () => {
		ref.current?.close();
		select({ kind: "node", id });
		setState({ editingSpec: id, dialog: null });
		const first = nodeProperties(ws, node).find(isSpecField);
		// The form is drawn on the next frame.
		requestAnimationFrame(() => {
			if (first) document.getElementById(`v-${id}-${first.id}`)?.focus();
		});
	};
	return (
		<dialog
			ref={ref}
			class="modal spec-full"
			aria-labelledby="spec-title"
			onClose={() => setState({ dialog: null })}
		>
			<div class="spec-top">
				<div class="spec-top-main">
					{path.length > 0 && (
						<div class="kicker">{path.join(" › ")}</div>
					)}
					<EndpointTitle
						spec={spec}
						name={node.name}
						id="spec-title"
					/>
					{node.description && <p>{node.description}</p>}
				</div>
				<button type="button" class="btn o" onClick={edit}>
					<Icon name="pen" />
					Edit schemas
				</button>
				<button
					type="button"
					class="btn o ic"
					aria-label="Close"
					onClick={() => ref.current?.close()}
				>
					<Icon name="x" />
				</button>
			</div>
			{/* Focusable so the arrow keys scroll it. */}
			<div
				class="spec-scroll"
				tabIndex={0}
				aria-label="Spec"
				role="region"
			>
				<SpecSections spec={spec} />
			</div>
		</dialog>
	);
}
