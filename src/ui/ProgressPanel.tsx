import { useMemo, useState } from "preact/hooks";
import { homesOf } from "../model/graph";
import { blockers, type Part, partsOf, statusOption } from "../model/status";
import type { StatusMeaning } from "../model/types";
import { goToPart, select, useMap, useStore } from "../state/store";
import { pct } from "./format";
import { Icon } from "./icons";
import { Close, LongList, name, names } from "./panelParts";

type Pick = "all" | StatusMeaning | "blocked";

/** What needs work comes first. */
const ORDER: StatusMeaning[] = ["partial", "notDone", "done"];
/** In the order of the bar. */
const GROUPS: [StatusMeaning, string][] = [
	["done", "Done"],
	["partial", "Started"],
	["notDone", "Not started"],
];

const fits = (part: Part, pick: Pick) =>
	pick === "all" ||
	(pick === "blocked" ? part.blocked : part.meaning === pick);

/** The side panel's list of what is done and started in a node. It stays while its nodes are visited. */
export function ProgressPanel({ id }: { id: string }) {
	const { ws, idx, ev } = useMap();
	const at = useStore((s) =>
		s.selection?.kind === "node" ? s.selection.id : undefined,
	);
	const [pick, setPick] = useState<Pick>("all");
	const [query, setQuery] = useState("");
	const parts = useMemo(
		() =>
			partsOf(ws, idx, ev, id).sort(
				(a, b) =>
					ORDER.indexOf(a.meaning) - ORDER.indexOf(b.meaning) ||
					name(ws, a.id).localeCompare(name(ws, b.id)),
			),
		[ws, idx, ev, id],
	);
	const count = (p: Pick) => parts.filter((x) => fits(x, p)).length;
	const total = parts.length;
	const done = count("done");
	const blocked = count("blocked");
	const homes = (part: string) =>
		names(homesOf(idx, part).map((h) => name(ws, h)));
	const words = query.trim().toLowerCase().split(/\s+/);
	const found = parts.filter((p) => {
		if (!fits(p, pick)) return false;
		const text = `${name(ws, p.id)} ${homes(p.id)}`.toLowerCase();
		return words.every((w) => text.includes(w));
	});
	const why = (part: string) => {
		const { waitsFor, within } = blockers(ws, idx, ev, id, part);
		const list = (ids: string[]) => names(ids.map((n) => name(ws, n)));
		if (waitsFor.length) return `Waits for ${list(waitsFor)}`;
		return `${list(within)} ${within.length === 1 ? "is" : "are"} blocked`;
	};
	const filter = (p: Pick, label: string, share?: string) => (
		<button
			key={p}
			type="button"
			class={`part-filter ${p}`}
			aria-pressed={pick === p}
			onClick={() => setPick(p)}
		>
			{p !== "all" && <i class={`dot ${p}`} />}
			{label} <b>{count(p).toLocaleString("en")}</b>
			{share && <small>{share}</small>}
		</button>
	);
	return (
		<aside class="panel progress" aria-label="Details">
			<div class="panel-head">
				<div>
					<button
						type="button"
						class="back"
						aria-label={`Back to ${name(ws, id)}`}
						onClick={() => select({ kind: "node", id })}
					>
						<Icon name="left" />
						<span>{name(ws, id)}</span>
					</button>
					<h2>Progress</h2>
				</div>
				<Close />
			</div>
			<div class="parts-top">
				<div class="parts-sum">
					<b>
						{done.toLocaleString("en")} of{" "}
						{total.toLocaleString("en")} done
					</b>
					{done < total && (
						<span>
							{ev.blocked.has(id)
								? "Blocked, so none is workable"
								: `${pct(ev.workability.get(id) ?? 0)} of the rest is workable`}
						</span>
					)}
				</div>
				<div class="parts-bar" aria-hidden="true">
					{GROUPS.map(
						([m]) =>
							count(m) > 0 && (
								<i
									key={m}
									class={`dot ${m}`}
									style={{ flexGrow: count(m) }}
								/>
							),
					)}
				</div>
				<div class="part-filters" role="group" aria-label="Show">
					{filter("all", "All")}
					{GROUPS.map(([m, label]) =>
						filter(
							m,
							label,
							m === "done"
								? `${Math.floor((100 * done) / total)}%`
								: pct((100 * count(m)) / total),
						),
					)}
					{(blocked > 0 || pick === "blocked") &&
						filter("blocked", "Blocked")}
				</div>
				<label class="parts-find">
					<Icon name="search" />
					<input
						class="input"
						aria-label="Find in the list"
						placeholder="Find by name"
						value={query}
						onInput={(e) => setQuery(e.currentTarget.value)}
					/>
				</label>
			</div>
			{/* A new list for each choice, so that it starts at the top. */}
			<div key={`${pick} ${query}`} class="parts">
				{found.length === 0 && <p class="muted">Nothing matches.</p>}
				<LongList items={found} few={100}>
					{(p) => (
						<li key={p.id} class={p.id === at ? "on" : undefined}>
							<button
								type="button"
								class="part"
								aria-current={p.id === at}
								onClick={() => goToPart(id, p.id)}
							>
								<i class={`dot ${p.meaning}`} />
								<span class="part-text">
									{name(ws, p.id)}
									<small>
										{[
											statusOption(ws, ws.nodes[p.id]!)
												?.label,
											homes(p.id) && `in ${homes(p.id)}`,
										]
											.filter(Boolean)
											.join(" · ")}
									</small>
									{p.blocked && <small>{why(p.id)}</small>}
								</span>
								{p.blocked && (
									<span class="blk-tag">
										<Icon name="blocked" />
										Blocked
									</span>
								)}
							</button>
							{p.id === at && (
								<button
									type="button"
									class="btn o sm"
									onClick={() =>
										select({ kind: "node", id: p.id })
									}
								>
									Open its details
								</button>
							)}
						</li>
					)}
				</LongList>
			</div>
		</aside>
	);
}
