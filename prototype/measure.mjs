// Measures the prototype and takes screenshots: node prototype/measure.mjs <built folder> <output folder>
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const [dir, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const MIME = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
};
const server = createServer((req, res) => {
	try {
		const path = req.url === "/" ? "/index.html" : req.url;
		res.setHeader("content-type", MIME[extname(path)] ?? "text/plain");
		res.end(readFileSync(join(dir, path)));
	} catch {
		res.statusCode = 404;
		res.end();
	}
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("ERROR", e.message));
page.on(
	"console",
	(m) =>
		m.type() === "error" && console.log("console:", m.text().slice(0, 300)),
);
await page.goto(url);
await page.waitForSelector(".card");

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const count = () => page.getAttribute("#time", "data-n");
/** Does something and waits until the map has been drawn again. */
async function redraw(fn) {
	const before = await count();
	await fn();
	await page.waitForFunction(
		(n) => document.querySelector("#time").dataset.n !== n,
		before,
	);
	await page.waitForTimeout(60);
}
const time = async () =>
	Number((await page.textContent("#time")).match(/\d+/)?.[0]);
async function levels(name) {
	await page.click("#menu-levels");
	await page.fill("#find-levels", name);
	await redraw(() => page.click(".pop .link-btn"));
	await page.keyboard.press("Escape");
	return time();
}
async function lines(name) {
	await page.click("#menu-lines");
	const choice = page.getByLabel(name, { exact: true });
	if (!(await choice.isChecked())) await redraw(() => choice.click());
	await page.keyboard.press("Escape");
}

for (const kind of ["wrap", "mockup"]) {
	console.log(
		`\n${kind}: level, nodes, lines, blocked, width x height, zoom to fit, median line in screens`,
	);
	for (const i of [3, 4, 5, 6, 7]) {
		const s = await page.evaluate(
			([l, k]) => globalThis.protoStats(l, k),
			[i, kind],
		);
		const fit = Math.min(1440 / s.width, 790 / s.height);
		console.log(
			i + 1,
			s.nodes,
			s.lines,
			s.blocked,
			`${Math.round(s.width)}x${Math.round(s.height)}`,
			fit.toFixed(2),
			((s.median * fit) / 1440).toFixed(2),
		);
	}
}
for (const [cpu, label] of [
	[1, "this machine"],
	[4, "4x slower"],
]) {
	const client = await page.context().newCDPSession(page);
	await client.send("Emulation.setCPUThrottlingRate", { rate: cpu });
	for (const mode of ["Automatic", "All"]) {
		await lines(mode);
		const ms = [];
		for (let n = 0; n < 5; n++) {
			await levels("System");
			ms.push(await levels("Module"));
		}
		console.log(
			`System to Module, ${mode} lines, ${label}: median ${median(ms)} ms (${ms.join(", ")}); ${await page.textContent("#lines-drawn")}`,
		);
	}
	await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
}
const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });
for (const [name, kind] of [
	["wrap", 0],
	["mockup", 1],
]) {
	if (kind) await redraw(() => page.click("#layout"));
	await lines("Automatic");
	await levels("System");
	await shot(`${name}-system`);
	await levels("Service");
	await shot(`${name}-service`);
	await levels("Module");
	await shot(`${name}-module`);
	await lines("All");
	await shot(`${name}-module-all`);
	await lines("Automatic");
	const card = page.locator(".card.inside").nth(20);
	await card.evaluate((e) =>
		e
			.closest(".react-flow__node")
			.dispatchEvent(new MouseEvent("click", { bubbles: true })),
	);
	await page.waitForSelector(".picked");
	await page.waitForTimeout(150);
	await shot(`${name}-module-selected`);
	await page.evaluate(() =>
		document.querySelector(".react-flow__pane").click(),
	);
}
await redraw(() => page.click("#layout"));
await page.click("#menu-levels");
await page.fill("#find-levels", "Feature");
await page.click(".pop .link-btn");
await page.keyboard.press("Escape");
await page.waitForSelector("#anyway");
await shot("ask");
await redraw(() => page.click("#anyway"));
console.log(
	"Feature and above, anyway:",
	await time(),
	"ms;",
	await page.textContent("#lines-drawn"),
);
await shot("wrap-feature");
await browser.close();
server.close();
