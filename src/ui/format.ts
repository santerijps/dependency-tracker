import type { Completion } from "../model/status";
import type {
	LinkState,
	PropertyDef,
	PropertyValue,
	StatusMeaning,
} from "../model/types";

/** CSS class for a status pill. "Not started" is neutral: only blocking is red. */
export function meaningClass(meaning: StatusMeaning | undefined): string {
	if (meaning === "done") return "met";
	if (meaning === "partial") return "warn";
	return "";
}

export function stateClass(state: LinkState): string {
	if (state === "met") return "met";
	if (state === "blocked") return "block";
	if (state === "warning") return "warn";
	return "unk";
}

export const STATE_LABEL: Record<LinkState, string> = {
	met: "Ready",
	warning: "Warning",
	blocked: "Blocked",
	unknown: "Not tracked",
};

/** "2027-03-31" as a local date, never shifted by time zone. */
export function parseDate(value: string): Date | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	return m
		? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
		: undefined;
}

export function formatValue(
	prop: PropertyDef,
	value: PropertyValue | undefined,
): string {
	if (value === undefined || value === null || value === "") return "";
	switch (prop.kind) {
		case "enum":
			return (
				prop.options?.find((o) => o.id === value)?.label ??
				String(value)
			);
		case "multiEnum":
			return Array.isArray(value)
				? value
						.map(
							(v) =>
								prop.options?.find((o) => o.id === v)?.label ??
								String(v),
						)
						.join(", ")
				: "";
		case "boolean":
			return value ? "Yes" : "No";
		case "date": {
			const d = typeof value === "string" ? parseDate(value) : undefined;
			return d
				? d.toLocaleDateString(undefined, {
						year: "numeric",
						month: "short",
						day: "numeric",
					})
				: String(value);
		}
		case "url":
			return typeof value === "string"
				? value.replace(/^https?:\/\//, "")
				: "";
		case "jsonSchema":
			return "JSON schema";
		default:
			return typeof value === "object"
				? JSON.stringify(value)
				: String(value);
	}
}

/** The key that goes with letters for shortcuts, as it is written on the keyboard. */
export const MOD =
	typeof navigator !== "undefined" &&
	/Mac|iPhone|iPad/.test(navigator.platform)
		? "⌘"
		: "Ctrl";

export function pct(n: number): string {
	return `${Math.round(n)}%`;
}

/** "3 done (60%)": how much of what is in a node is done. 100% only when all of it is. */
export function doneText({ done, total }: Completion): string {
	return `${done} done (${Math.floor((100 * done) / total)}%)`;
}

/** "2 started (40%)": what is in progress; undefined when nothing is. */
export function startedText(c: Completion | undefined): string | undefined {
	if (!c?.started) return undefined;
	return `${c.started} started (${pct((100 * c.started) / c.total)})`;
}

/** "1 node" / "3 nodes". */
export function plural(n: number, one: string, many = `${one}s`): string {
	return `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
}
