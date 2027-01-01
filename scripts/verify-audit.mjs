/**
 * Runs in the page and lists the layout faults it can see, in words. It must not
 * use anything from outside the function: Playwright sends only its source.
 */
export function audit() {
	const SLACK = 1.5;
	const faults = new Set();
	const dialog = document.querySelector("dialog[open]");
	const root = dialog ?? document.body;
	const style = (el) => getComputedStyle(el);

	const label = (el) => {
		const cls =
			typeof el.className === "string"
				? el.className.trim().split(/\s+/).slice(0, 2).join(".")
				: "";
		const text = (
			el.getAttribute("aria-label") ??
			el.textContent ??
			""
		).trim();
		return `<${el.tagName.toLowerCase()}${cls && `.${cls}`}> “${text.slice(0, 40)}”`;
	};
	const visible = (el) =>
		el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
	/** The part of a box that no scrolling or clipping ancestor cuts off. */
	const shownPart = (el) => {
		const r = el.getBoundingClientRect();
		const box = {
			left: Math.max(0, r.left),
			top: Math.max(0, r.top),
			right: Math.min(innerWidth, r.right),
			bottom: Math.min(innerHeight, r.bottom),
		};
		for (let p = el.parentElement; p; p = p.parentElement) {
			if (style(p).overflow === "visible") continue;
			const c = p.getBoundingClientRect();
			box.left = Math.max(box.left, c.left);
			box.top = Math.max(box.top, c.top);
			box.right = Math.min(box.right, c.right);
			box.bottom = Math.min(box.bottom, c.bottom);
		}
		return box;
	};
	const scale = (el) =>
		el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;

	if (document.documentElement.scrollWidth > innerWidth)
		faults.add("the page scrolls sideways");

	const all = [...root.querySelectorAll("*")].filter(
		(el) => el instanceof HTMLElement && !el.closest(".sr") && visible(el),
	);

	for (const el of all) {
		const s = style(el);
		// Text that is cut off without an ellipsis, or a box that scrolls sideways.
		const over = el.scrollWidth - el.clientWidth;
		if (over > SLACK && s.display !== "inline" && el.clientWidth > 0) {
			const typed = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
			const flow =
				el.closest(".react-flow") && !el.closest(".react-flow__node");
			if (
				/auto|scroll/.test(s.overflowX) &&
				!typed &&
				!flow &&
				!el.matches(".tl, .lv-list")
			)
				faults.add(`${label(el)} scrolls sideways by ${over}px`);
			else if (
				/hidden|clip/.test(s.overflowX) &&
				s.textOverflow !== "ellipsis" &&
				s.webkitLineClamp === "none" &&
				!typed &&
				!flow
			)
				faults.add(`${label(el)} is cut off by ${over}px, no ellipsis`);
		}
	}

	// Text that spills out of the box it belongs to.
	const BOX =
		".react-flow__node, .btn, .pill, .tag, .count, .strip-btn, .only, .only-chip, .foot, .filters, .filter-row, .input, .menu, .mi, .peek, .panel, .toast, .hint, .top, .state, .rule, .path, dialog, td";
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const el = n.parentElement;
		if (
			!n.data.trim() ||
			!el ||
			el.closest(".sr, svg, option") ||
			!visible(el)
		)
			continue;
		const box = el.closest(BOX);
		if (!box) continue;
		let clipped = false;
		for (let p = el; p && p !== box.parentElement; p = p.parentElement)
			if (style(p).overflow !== "visible") clipped = true;
		if (clipped) continue;
		const range = document.createRange();
		range.selectNodeContents(n);
		const b = box.getBoundingClientRect();
		const slack = SLACK * Math.max(1, scale(box));
		for (const r of range.getClientRects())
			if (
				r.left < b.left - slack ||
				r.right > b.right + slack ||
				r.top < b.top - slack - 2 ||
				r.bottom > b.bottom + slack + 2
			)
				faults.add(
					`text “${n.data.trim().slice(0, 40)}” spills out of ${label(box)}`,
				);
	}

	const controls = all.filter(
		(el) =>
			el.matches("button, a[href], input, select, textarea, summary") &&
			!el.closest(
				".react-flow__node, .count, .swatch, .react-flow__edgelabel-renderer",
			),
	);
	for (const el of controls) {
		const r = el.getBoundingClientRect();
		// A checkbox is as big a target as the label around it.
		const target = (el.closest("label, td") ?? el).getBoundingClientRect();
		if (target.width < 23.5 || target.height < 23.5)
			faults.add(
				`${label(el)} is a small target: ${Math.round(target.width)}×${Math.round(target.height)}`,
			);
		// Something else lies on top of it, and not just for now or until one scrolls.
		const p = shownPart(el);
		if (p.right - p.left < r.width / 2 || p.bottom - p.top < r.height / 2)
			continue;
		const at = document.elementFromPoint(
			(p.left + p.right) / 2,
			(p.top + p.bottom) / 2,
		);
		if (
			at &&
			!el.contains(at) &&
			!at.contains(el) &&
			!at.closest(".menu, .filter-pop, .peek, .toast, .hint, .type-foot")
		)
			faults.add(`${label(el)} is covered by ${label(at)}`);
	}

	// Neighbours in a row that don't share a middle line.
	for (const row of all) {
		const s = style(row);
		if (s.display !== "flex" || s.flexDirection !== "row") continue;
		const kids = [...row.children].filter(
			(k) => k.matches(".btn, .input, .pill, h2, h3") && visible(k),
		);
		for (let i = 1; i < kids.length; i++) {
			const a = kids[i - 1].getBoundingClientRect();
			const b = kids[i].getBoundingClientRect();
			const sameLine = a.top < b.bottom && b.top < a.bottom;
			const off = Math.abs(a.top + a.bottom - b.top - b.bottom) / 2;
			const k = scale(row);
			if (
				sameLine &&
				off > SLACK * k &&
				Math.max(a.height, b.height) < 60 * k
			)
				faults.add(
					`${label(kids[i])} is ${Math.round(off)}px off the line of ${label(kids[i - 1])}`,
				);
		}
	}

	// A button's text must stand out from the button.
	const paint = document.createElement("canvas").getContext("2d", {
		willReadFrequently: true,
	});
	const light = (color) => {
		paint.clearRect(0, 0, 1, 1);
		paint.fillStyle = color;
		paint.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
		const part = (v) =>
			v <= 10 ? v / 3295 : ((v / 255 + 0.055) / 1.055) ** 2.4;
		return a < 250
			? undefined
			: 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
	};
	for (const el of document.querySelectorAll(".btn:not(:disabled), .pill")) {
		if (!visible(el) || el.closest(".dim")) continue;
		const style = getComputedStyle(el);
		const [x, y] = [light(style.color), light(style.backgroundColor)];
		if (x === undefined || y === undefined) continue;
		const contrast = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
		if (contrast < 4)
			faults.add(
				`${label(el)} is hard to read, contrast ${contrast.toFixed(1)}`,
			);
	}

	// Cards must never overlap each other, or a line's count.
	const cards = dialog
		? []
		: [...document.querySelectorAll(".react-flow__node-card")];
	const boxes = [
		...cards,
		...(dialog ? [] : document.querySelectorAll(".count")),
	]
		.filter(visible)
		.map((el) => [el, el.getBoundingClientRect()]);
	for (const [i, [a, p]] of boxes.entries())
		for (const [b, q] of boxes.slice(i + 1))
			if (
				Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 &&
				Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2
			)
				faults.add(`${label(a)} overlaps ${label(b)}`);

	// What a card says must fit in the height that was worked out for it.
	for (const el of document.querySelectorAll(".card")) {
		if (el.closest(".far")) continue;
		const over = el.scrollHeight - el.clientHeight;
		if (over > SLACK) faults.add(`${label(el)} is ${over}px too low`);
	}

	// Lines start and end at a card.
	if (!dialog)
		for (const el of document.querySelectorAll(
			".react-flow__edge-path.link",
		)) {
			const toScreen = el.getScreenCTM();
			for (const at of [0, el.getTotalLength()]) {
				const p = el.getPointAtLength(at).matrixTransform(toScreen);
				if (p.x < 0 || p.y < 110 || p.x > innerWidth - 400) continue;
				if (p.y > innerHeight - 50) continue;
				const touches = boxes.some(
					([b, r]) =>
						b.matches(".react-flow__node-card") &&
						p.x >= r.left &&
						p.x <= r.right &&
						p.y >= r.top - 2 &&
						p.y <= r.bottom + 2,
				);
				if (!touches)
					faults.add(
						`a line ends at ${Math.round(p.x)},${Math.round(p.y)}, where there is no card`,
					);
			}
		}
	return [...faults];
}
