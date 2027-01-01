import { useLayoutEffect, useRef, useState } from "preact/hooks";
import {
	problemCounts,
	reportText,
	sizeText,
	type FileCheck,
} from "../model/check";
import { importWorkspace, setState } from "../state/store";
import { Icon } from "./icons";

/** A broken file can have thousands of problems; the copied report has them all. */
const SHOWN = 100;

/** What an import would drop, change or hide, shown before anything is imported. */
export function ImportReport({
	fileName,
	check,
}: {
	fileName: string;
	check: FileCheck;
}) {
	const { ws, problems } = check;
	const ref = useRef<HTMLDialogElement>(null);
	const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
	useLayoutEffect(() => {
		const d = ref.current;
		if (d && !d.open) d.showModal();
	}, []);
	const close = () => setState({ dialog: null });
	const copyReport = async () => {
		try {
			await navigator.clipboard.writeText(reportText(check));
			setCopy("copied");
		} catch {
			setCopy("failed");
		}
	};
	return (
		<dialog
			ref={ref}
			class="modal imp"
			aria-labelledby="report-title"
			onClose={close}
		>
			<div class="mh">
				<Icon name="upload" />
				<h2 id="report-title">
					{ws
						? `Import “${ws.name}”?`
						: "This file can’t be imported"}
				</h2>
				<button
					type="button"
					class="btn ic"
					aria-label="Close"
					onClick={close}
				>
					<Icon name="x" />
				</button>
			</div>
			{/* Focusable, so a long list can be scrolled with the keyboard. */}
			<div
				class="imp-body"
				tabIndex={0}
				role="group"
				aria-label="Problems"
			>
				<div class="muted">
					{fileName}
					{ws && ` · ${sizeText(ws)}`} · {problemCounts(problems)}
				</div>
				<ul class="problems">
					{problems.slice(0, SHOWN).map((p, i) => (
						<li key={i}>
							<span
								class={`state-ic ${p.level === "error" ? "block" : "warn"}`}
								role="img"
								aria-label={
									p.level === "error" ? "Error" : "Warning"
								}
							>
								<Icon
									name={
										p.level === "error" ? "blocked" : "warn"
									}
								/>
							</span>
							<div>
								<b>{p.where}</b>
								{p.text}
							</div>
						</li>
					))}
				</ul>
				{problems.length > SHOWN && (
					<div class="muted">
						And {problems.length - SHOWN} more. The copied report
						has them all.
					</div>
				)}
			</div>
			<div class="mf">
				<button
					type="button"
					class="btn o"
					onClick={() => void copyReport()}
				>
					<Icon name="copy" />
					Copy report
				</button>
				<span class="muted" role="status">
					{copy === "copied" && "Copied"}
					{copy === "failed" && "The browser didn’t allow copying"}
				</span>
				<span class="sp" />
				<button type="button" class="btn o" onClick={close}>
					{ws ? "Cancel" : "Close"}
				</button>
				{ws && (
					<button
						type="button"
						class="btn p"
						onClick={() => void importWorkspace(ws, check.upgraded)}
					>
						Import anyway
					</button>
				)}
			</div>
		</dialog>
	);
}
