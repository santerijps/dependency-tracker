import { useEffect, useRef } from "preact/hooks";
import { getState } from "../state/store";

/** Closes an open menu with Esc or a press outside it. Esc puts the focus back on its button. */
export function useDismiss(
	open: boolean,
	root: { current: HTMLElement | null },
	button: string,
	close: () => void,
): void {
	const latest = useRef(close);
	latest.current = close;
	useEffect(() => {
		if (!open) return;
		const onDown = (e: PointerEvent) => {
			if (!root.current?.contains(e.target as Node)) latest.current();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || getState().dialog) return;
			// Only this menu closes; the map keeps its selection.
			e.stopPropagation();
			latest.current();
			root.current?.querySelector<HTMLElement>(button)?.focus();
		};
		addEventListener("pointerdown", onDown, true);
		addEventListener("keydown", onKey, true);
		return () => {
			removeEventListener("pointerdown", onDown, true);
			removeEventListener("keydown", onKey, true);
		};
	}, [open, root, button]);
}
