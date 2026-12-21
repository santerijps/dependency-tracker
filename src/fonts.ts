import sans from "../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2" with { type: "file" };
import mono from "../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2" with { type: "file" };

/**
 * Loads the fonts as separate files. In CSS the bundler would inline them,
 * making the stylesheet ~200 KB that blocks the first paint.
 */
export function loadFonts(): void {
	if (!("fonts" in document)) return;
	for (const [family, url] of [
		["Geist", sans],
		["Geist Mono", mono],
	] as const) {
		const face = new FontFace(family, `url(${url}) format("woff2")`, {
			weight: "100 900",
			display: "swap",
		});
		document.fonts.add(face);
		void face.load().catch(() => {
			// The system fallback in --font is fine.
		});
	}
}
