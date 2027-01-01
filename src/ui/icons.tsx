/** Stroke icons, 24×24, drawn in currentColor. Static markup only. */
const PATHS = {
	grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="2.6"/>',
	swap: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	minus: '<path d="M5 12h14"/>',
	fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
	collapse:
		'<path d="m7 3 5 5 5-5"/><path d="m7 21 5-5 5 5"/><path d="M4 12h16"/>',
	panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
	down: '<path d="m6 9 6 6 6-6"/>',
	left: '<path d="m15 6-6 6 6 6"/>',
	right: '<path d="m9 6 6 6-6 6"/>',
	x: '<path d="M6 6l12 12M18 6 6 18"/>',
	blocked: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
	ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
	warn: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>',
	unknown:
		'<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01"/>',
	arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
	link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
	undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
	redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
	trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
	pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
	copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
	download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
	upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
	ws: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 9h17"/>',
	child: '<path d="M6 4v10a2 2 0 0 0 2 2h10M14 12l4 4-4 4"/>',
	api: '<path d="M8 6 3 12l5 6M16 6l5 6-5 6M13.5 4l-3 16"/>',
	file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
	search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
	keyboard:
		'<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
	expand: '<path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5"/>',
	types: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><path d="M16.5 13v7M13 16.5h7"/>',
	info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
	eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
	up: '<path d="m6 15 6-6 6 6"/>',
	external:
		'<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
	name,
	class: className,
}: {
	name: IconName;
	class?: string;
}) {
	return (
		<svg
			class={className ? `icon ${className}` : "icon"}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
			dangerouslySetInnerHTML={{ __html: PATHS[name] }}
		/>
	);
}

export const STATE_ICON = {
	met: "ok",
	warning: "warn",
	blocked: "blocked",
	unknown: "minus",
} as const;
