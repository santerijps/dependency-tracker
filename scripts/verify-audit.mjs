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
				!el.matches(".tl")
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
		".react-flow__node, .btn, .pill, .tag, .edge-label, .input, .menu, .mi, .peek, .panel, .toast, .hint, .top, .state, .rule, .path, dialog, td";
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
			!el.closest(".react-flow__node, .edge-label"),
	);
	for (const el of controls) {
		const r = el.getBoundingClientRect();
		// A checkbox is as big a target as the label around it.
		const target = (el.closest("label, td") ?? el).getBoundingClientRect();
		if (target.width < 23.5 || target.height < 23.5)
			faults.add(
				`${label(el)} is a small target: ${Math.round(target.width)}×${Math.round(target.height)}`,
			);
		// Something else lies on top of it.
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
			!at.closest(".menu, .peek, .toast, .hint")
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

	// Closed nodes must never overlap each other.
	const boxes = dialog
		? []
		: [
				...document.querySelectorAll(
					".react-flow__node:not(:has(.is-open))",
				),
			];
	for (const [i, a] of boxes.entries())
		for (const b of boxes.slice(i + 1)) {
			const p = a.getBoundingClientRect();
			const q = b.getBoundingClientRect();
			if (
				Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 &&
				Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2
			)
				faults.add(`${label(a)} overlaps ${label(b)}`);
		}

	// Link labels must cover neither a closed node's text nor each other.
	const labels = dialog ? [] : [...document.querySelectorAll(".edge-label")];
	for (const [i, a] of labels.entries())
		for (const b of [...labels.slice(i + 1), ...boxes]) {
			const p = a.getBoundingClientRect();
			const q = b.getBoundingClientRect();
			const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
			const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
			if (w > 12 * scale(a) && h > 6 * scale(a))
				faults.add(`${label(a)} covers part of ${label(b)}`);
		}
	return [...faults];
}
