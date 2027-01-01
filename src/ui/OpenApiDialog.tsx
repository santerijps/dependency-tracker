import {
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import {
	SpecError,
	importSpec,
	mergeCandidates,
	parseSpecText,
	readSpec,
	type ApiSpec,
	type ImportRow,
} from "../model/openapi";
import { wayTo } from "../model/graph";
import { derive, finishImport, setState, useStore } from "../state/store";
import { Icon } from "./icons";

const SHOWN_ROWS = 300;

interface Source {
	name: string;
	size: number;
}

type Parsed = { spec: ApiSpec } | { error: SpecError } | null;

function sizeText(bytes: number): string {
	return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

function Row({ row }: { row: ImportRow }) {
	return (
		<li class="op">
			<span class={`verb v-${row.method.toLowerCase()}`}>
				{row.method}
			</span>
			<span class="op-main">
				<code>{row.path}</code>
				{row.changes.length > 0 && (
					<small>{row.changes.join(", ")}</small>
				)}
			</span>
			{row.status === "new" ? (
				<span class="pill met">New</span>
			) : row.status === "changed" ? (
				<span class="pill warn">Changed</span>
			) : (
				<span class="pill">Unchanged</span>
			)}
		</li>
	);
}

/** OpenAPI 3.x import: choose or paste a spec, preview, then import. */
export function OpenApiDialog({ targetId }: { targetId?: string }) {
	const ws = useStore((s) => s.ws);
	const [tab, setTab] = useState<"file" | "paste">("file");
	const [source, setSource] = useState<Source>();
	const [pasted, setPasted] = useState("");
	const [parsed, setParsed] = useState<Parsed>(null);
	const [busy, setBusy] = useState(false);
	const [target, setTarget] = useState<string>("new");
	const [dragging, setDragging] = useState(false);
	const ref = useRef<HTMLDialogElement>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	const run = useRef(0);
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const close = () => setState({ dialog: null });

	const read = async (text: string) => {
		const mine = ++run.current;
		setBusy(true);
		let next: Parsed;
		try {
			next = { spec: readSpec(await parseSpecText(text)) };
		} catch (e) {
			next = {
				error:
					e instanceof SpecError
						? e
						: new SpecError("This file couldn’t be read."),
			};
		}
		if (mine !== run.current) return;
		setBusy(false);
		setParsed(next);
	};
	const readFile = async (file: File) => {
		setSource({ name: file.name, size: file.size });
		await read(await file.text());
	};
	// Pasted text is read once typing pauses.
	useEffect(() => {
		if (tab !== "paste") return;
		if (!pasted.trim()) {
			setParsed(null);
			return;
		}
		const t = setTimeout(() => void read(pasted), 350);
		return () => clearTimeout(t);
	}, [pasted, tab]);

	const spec = parsed && "spec" in parsed ? parsed.spec : undefined;
	const candidates = useMemo(() => {
		if (!spec) return [];
		const ids = mergeCandidates(ws, spec).slice(0, 3);
		if (targetId && ws.nodes[targetId])
			return [targetId, ...ids.filter((id) => id !== targetId)];
		return ids;
	}, [ws, spec, targetId]);
	// Pick the best target once a spec is read.
	useEffect(() => setTarget(candidates[0] ?? "new"), [candidates]);
	const result = useMemo(
		() =>
			spec
				? importSpec(ws, spec, target === "new" ? undefined : target)
				: undefined,
		[ws, spec, target],
	);
	const counts = { new: 0, changed: 0, unchanged: 0 };
	for (const r of result?.rows ?? []) counts[r.status]++;
	const name = (id: string) => ws.nodes[id]?.name || "Untitled";
	const where = (id: string) => {
		const path = wayTo(derive(ws).idx, id).map(name);
		return path.length ? path.join(" › ") : "top level";
	};
	const doImport = () => {
		if (!spec || !result) return;
		const n = spec.operations.length;
		finishImport(
			result.ws,
			result.rootId,
			target === "new"
				? `Imported “${spec.title}” with ${n} ${n === 1 ? "operation" : "operations"}`
				: `Merged ${n} ${n === 1 ? "operation" : "operations"} into “${name(target)}”`,
		);
	};
	const error = parsed && "error" in parsed ? parsed.error : undefined;

	return (
		<dialog
			ref={ref}
			class="modal imp"
			aria-labelledby="imp-title"
			onClose={close}
		>
			<div class="mh">
				<Icon name="api" />
				<h2 id="imp-title">Import OpenAPI spec</h2>
				<button
					type="button"
					class="btn ic"
					aria-label="Close"
					onClick={close}
				>
					<Icon name="x" />
				</button>
			</div>
			<div class="tabs" role="tablist" aria-label="Source">
				{(["file", "paste"] as const).map((t) => (
					<button
						key={t}
						type="button"
						role="tab"
						id={`imp-tab-${t}`}
						aria-selected={tab === t}
						aria-controls="imp-panel"
						class={tab === t ? "on" : ""}
						onClick={() => {
							setTab(t);
							setParsed(null);
							setSource(undefined);
						}}
					>
						{t === "file" ? "File" : "Paste"}
					</button>
				))}
			</div>
			<div
				class="pb imp-body"
				id="imp-panel"
				role="tabpanel"
				aria-labelledby={`imp-tab-${tab}`}
			>
				{tab === "file" ? (
					<div
						class={`drop${dragging ? " over" : ""}`}
						onDragOver={(e) => {
							e.preventDefault();
							setDragging(true);
						}}
						onDragLeave={() => setDragging(false)}
						onDrop={(e) => {
							e.preventDefault();
							setDragging(false);
							const file = e.dataTransfer?.files[0];
							if (file) void readFile(file);
						}}
					>
						<Icon name="file" />
						<div class="drop-text">
							{source ? (
								<>
									<b>{source.name}</b>
									<span class="muted">
										{sizeText(source.size)}
										{spec &&
											` · OpenAPI ${spec.openapi} · ${spec.title}${spec.version ? ` v${spec.version}` : ""}`}
									</span>
								</>
							) : (
								<>
									<b>Drop a spec here</b>
									<span class="muted">
										OpenAPI 3.x as JSON or YAML
									</span>
								</>
							)}
						</div>
						<button
							type="button"
							class="btn o sm"
							onClick={() => fileRef.current?.click()}
						>
							{source ? "Choose another file" : "Choose file"}
						</button>
						<input
							ref={fileRef}
							type="file"
							hidden
							accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
							onChange={(e) => {
								const file = e.currentTarget.files?.[0];
								e.currentTarget.value = "";
								if (file) void readFile(file);
							}}
						/>
					</div>
				) : (
					<label class="field" for="imp-paste">
						<span class="field-label">
							OpenAPI document (JSON or YAML)
						</span>
						<textarea
							id="imp-paste"
							class="input mono"
							rows={8}
							spellcheck={false}
							placeholder={
								"openapi: 3.0.3\ninfo:\n  title: My API\npaths:\n  …"
							}
							value={pasted}
							onInput={(e) => setPasted(e.currentTarget.value)}
						/>
					</label>
				)}
				{busy && (
					<p class="muted" role="status">
						Reading…
					</p>
				)}
				{error && !busy && (
					<>
						<div class="state block" role="alert">
							<Icon name="blocked" />
							<div>
								<b>
									Couldn’t read this{" "}
									{tab === "file" ? "file" : "text"}.
								</b>{" "}
								{error.message} Nothing was imported.
							</div>
						</div>
						{error.excerpt && (
							<pre class="code">
								{error.excerpt.map((l) => (
									<span
										key={l.n}
										class={l.bad ? "bad" : undefined}
									>
										{String(l.n).padStart(4, " ")} {l.text}
										{"\n"}
									</span>
								))}
							</pre>
						)}
					</>
				)}
				{spec && result && !busy && (
					<>
						<fieldset class="choice">
							<legend>Import into</legend>
							<label>
								<input
									type="radio"
									name="imp-target"
									checked={target === "new"}
									onChange={() => setTarget("new")}
								/>
								<span>
									New top-level node
									<small>
										Creates “{spec.title}” with{" "}
										{spec.operations.length}{" "}
										{spec.operations.length === 1
											? "child"
											: "children"}
									</small>
								</span>
							</label>
							{candidates.map((id) => (
								<label key={id}>
									<input
										type="radio"
										name="imp-target"
										checked={target === id}
										onChange={() => setTarget(id)}
									/>
									<span>
										Merge into <b>{name(id)}</b>
										<small>
											{where(id)} · matched by method and
											path
										</small>
									</span>
								</label>
							))}
						</fieldset>
						<h3 class="imp-h">
							{spec.operations.length}{" "}
							{spec.operations.length === 1
								? "operation"
								: "operations"}
							{target !== "new" &&
								` · ${counts.new} new · ${counts.changed} changed · ${counts.unchanged} unchanged`}
						</h3>
						<ul class="opl">
							{result.rows.slice(0, SHOWN_ROWS).map((r) => (
								<Row key={`${r.method} ${r.path}`} row={r} />
							))}
						</ul>
						{result.rows.length > SHOWN_ROWS && (
							<p class="muted">
								And {result.rows.length - SHOWN_ROWS} more.
							</p>
						)}
						{result.missing.length > 0 && (
							<p class="muted">
								{result.missing.length}{" "}
								{result.missing.length === 1
									? "endpoint under it isn’t"
									: "endpoints under it aren’t"}{" "}
								in this spec.{" "}
								{result.missing.length === 1
									? "It is"
									: "They are"}{" "}
								kept as is.
							</p>
						)}
						{spec.warnings.map((w) => (
							<p key={w} class="hint-t">
								<Icon name="warn" /> {w}
							</p>
						))}
					</>
				)}
			</div>
			<div class="mf">
				<span class="muted">
					{error
						? "Supports OpenAPI 3.x as JSON or YAML."
						: "Each endpoint keeps its request and response schemas."}
				</span>
				<span class="sp" />
				<button type="button" class="btn o" onClick={close}>
					Cancel
				</button>
				<button
					type="button"
					class="btn p"
					disabled={!spec || busy}
					onClick={doImport}
				>
					{spec
						? `Import ${spec.operations.length} ${spec.operations.length === 1 ? "operation" : "operations"}`
						: "Import"}
				</button>
			</div>
		</dialog>
	);
}
