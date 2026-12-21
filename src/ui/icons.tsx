/** Stroke icons, 24×24, drawn in currentColor. Static markup only. */
const PATHS = {
	plus: '<path d="M12 5v14M5 12h14"/>',
	minus: '<path d="M5 12h14"/>',
	fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
	panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
	down: '<path d="m6 9 6 6 6-6"/>',
	right: '<path d="m9 6 6 6-6 6"/>',
	x: '<path d="M6 6l12 12M18 6 6 18"/>',
	blocked: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
	ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
	warn: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>',
	unknown:
		'<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01"/>',
	arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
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
	unknown: "unknown",
} as const;
