// Drives every user flow of the built app in a real browser. See VERIFY.md.
//
//   bun run verify-ui                 every flow in every view
//   bun run verify-ui links rules     only the flows whose name has one of these words
//
// Each flow starts in an empty browser. A flow fails when an expectation doesn't
// hold, the page logs an error, or `audit` finds a layout fault in a screenshot.
// The screenshots land in verify-output/: look at them, a script can't see "ugly".
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { extname, join, resolve } from "node:path";
import { audit } from "./verify-audit.mjs";
import { stressWorkspace } from "./verify-stress.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, "verify-output");
const PETSTORE = join(ROOT, "test/fixtures/petstore.yaml");

const VIEWS = {
	desktop: { viewport: { width: 1440, height: 900 }, colorScheme: "light" },
	"tablet-landscape": {
		viewport: { width: 1024, height: 768 },
		colorScheme: "light",
		hasTouch: true,
	},
	"tablet-portrait-dark": {
		viewport: { width: 820, height: 1180 },
		colorScheme: "dark",
		hasTouch: true,
	},
};

const MIME = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".svg": "image/svg+xml",
	".woff2": "font/woff2",
};

function expect(ok, what) {
	if (!ok) throw new Error(`Expected ${what}`);
}

/** What a flow gets: the page, and shortcuts for what most flows do. */
class Tester {
	constructor(page, view, flow) {
		Object.assign(this, { page, view, flow, faults: [], shots: 0 });
		this.touch = !!VIEWS[view].hasTouch;
	}

	/** Waits until nothing has moved or changed for a while. */
	async settle() {
		await this.page.evaluate(async () => {
			const look = () =>
				[
					...document.querySelectorAll(
						".react-flow__viewport, .react-flow__node, .peek, .panel, dialog",
					),
				]
					.map((el) => {
						const r = el.getBoundingClientRect();
						return [
							r.x,
							r.y,
							r.width,
							r.height,
							el.textContent.length,
						];
					})
					.join();
			await document.fonts.ready;
			const until = performance.now() + 3000;
			let last = look();
			let since = performance.now();
			while (performance.now() < until) {
				await new Promise((next) => setTimeout(next, 40));
				const now = look();
				if (now !== last) since = performance.now();
				else if (performance.now() - since > 260) return;
				last = now;
			}
		});
	}

	/** Takes a screenshot and looks for layout faults in what it shows. */
	async shot(name) {
		await this.settle();
		const n = String(++this.shots).padStart(2, "0");
		await this.page.screenshot({
			path: join(OUT, this.view, `${this.flow}-${n}-${name}.png`),
		});
		for (const fault of await this.page.evaluate(audit))
			this.faults.push(`${n}-${name}: ${fault}`);
	}

	button(name, exact = true) {
		return this.page.getByRole("button", { name, exact });
	}

	node(name) {
		return this.page.locator(
			`.react-flow__node:has(:is(.card-name, .cell-name, .bar-head > b):text-is(${JSON.stringify(name)}))`,
		);
	}

	get panel() {
		return this.page.locator("aside.panel");
	}

	get dialog() {
		return this.page.locator("dialog[open]");
	}

	/** Selects a node by its name, not by whatever is in the middle of its card. */
	async select(name) {
		await this.node(name)
			.locator(".card-name, .cell-name, .bar-head > b")
			.click();
		await this.settle();
	}

	/** Checks that a node is in view: on the canvas, and not under the side panel. */
	async inView(name) {
		await this.settle();
		const node = await this.node(name).boundingBox();
		const canvas = await this.page.locator(".canvas").boundingBox();
		const panel = await this.panel.boundingBox().catch(() => null);
		const right = panel ? panel.x : canvas.x + canvas.width;
		expect(
			node &&
				node.x >= canvas.x &&
				node.y >= canvas.y &&
				node.x + node.width <= right + 1 &&
				node.y + node.height <= canvas.y + canvas.height,
			`“${name}” to be in view`,
		);
	}

	async expand(name) {
		// Opening a node can push others off the canvas or under the controls.
		await this.button("Fit to screen").click();
		await this.settle();
		await this.node(name).locator(".exp").click();
		await this.settle();
	}

	/** Search finds a node wherever it is, and reveals it. */
	async goTo(name) {
		await this.page.keyboard.press("Control+k");
		await this.dialog.getByRole("combobox").fill(name);
		await this.page.keyboard.press("Enter");
		await this.settle();
	}

	async menu(item) {
		await this.page.locator(".btn.ws").click();
		if (item)
			await this.page
				.locator(".menu")
				.getByRole("button", { name: item, exact: true })
				.click();
	}

	async sample() {
		await this.button("Open sample a small web shop").click();
		await this.node("Web shop").waitFor();
		await this.settle();
	}

	async importJson(file, name = "workspace.json") {
		await this.page.setInputFiles("#import-file", {
			name,
			mimeType: "application/json",
			buffer: Buffer.from(
				typeof file === "string" ? file : JSON.stringify(file),
			),
		});
		await this.settle();
	}

	async sees(text, where = this.page) {
		await where
			.getByText(text)
			.first()
			.waitFor({ timeout: 3000 })
			.catch(() => {
				throw new Error(`Expected to see ${text}`);
			});
	}

	async gone(locator, what) {
		await locator
			.first()
			.waitFor({ state: "detached", timeout: 3000 })
			.catch(() => {
				throw new Error(`Expected ${what} to be gone`);
			});
	}

	async count(locator, n, what) {
		const until = Date.now() + 3000;
		while ((await locator.count()) !== n && Date.now() < until)
			await this.page.waitForTimeout(50);
		const found = await locator.count();
		expect(found === n, `${n} ${what}, found ${found}`);
	}
}

/** One entry for each flow in VERIFY.md, under the same name. */
const FLOWS = {
	async "first-run"(t) {
		await t.sees("Start your graph");
		await t.shot("empty");
		await t.button("Add a node or press N").click();
		await t.page.keyboard.type("First node");
		await t.count(t.node("First node"), 1, "new node");
		await t.inView("First node");
		await t.gone(t.page.locator(".empty"), "the empty state");
		await t.shot("first-node");
	},

	async nodes(t) {
		await t.sample();
		await t.button("Node", false).first().click();
		await t.page.keyboard.type("Billing");
		await t.page.getByLabel("Description").fill("Invoices and receipts");
		await t.button("Add child").click();
		await t.page.keyboard.type("Invoice");
		await t.shot("child");
		await t.count(t.node("Invoice"), 1, "child in its opened parent");
		await t.page
			.getByLabel("Part of")
			.selectOption({ label: "Mobile app" });
		await t.settle();
		await t.select("Mobile app");
		await t.sees("Children (1)", t.panel);
		await t.button("Delete node").click();
		await t.shot("delete-with-children");
		await t.sees("1 node inside it", t.dialog);
		await t.dialog.getByRole("button", { name: "Delete" }).click();
		await t.count(t.node("Mobile app"), 0, "deleted node");
		await t.shot("deleted-toast");
		await t.page.locator(".toast").getByText("Undo").click();
		await t.count(t.node("Mobile app"), 1, "node after undo");
	},

	async graph(t) {
		await t.sample();
		await t.shot("closed");
		await t.expand("Web shop");
		await t.shot("one-open");
		await t.expand("Checkout");
		await t.expand("Product search");
		await t.expand("Payments API");
		await t.button("Fit to screen").click();
		await t.shot("all-open");
		await t.count(t.node("Guest checkout"), 1, "nested child");
		await t.inView("Web shop");
		await t.inView("Identity service");
		await t.button("Zoom in").click();
		await t.button("Zoom out").click();
		await t.button("Collapse all").click();
		await t.count(t.node("Checkout"), 0, "child after collapsing");
		await t.shot("collapsed-toast");
		await t.page.locator(".toast").getByText("Undo").click();
		await t.count(t.node("Guest checkout"), 1, "child after undo");
	},

	async peek(t) {
		await t.sample();
		if (!t.touch) {
			await t.node("Web shop").locator(".card-name").hover();
			await t.page.locator(".peek").waitFor();
			await t.shot("hover");
			await t.page.mouse.move(5, 400);
			await t.gone(t.page.locator(".peek"), "the hover peek");
		}
		await t.button("All properties of Payments API").click();
		await t.sees("99.9", t.page.locator(".peek"));
		await t.shot("pinned");
		await t.page.locator(".peek").getByLabel("Close").click();
		await t.gone(t.page.locator(".peek"), "the pinned peek");
	},

	async links(t) {
		await t.sample();
		await t.button("Link", false).first().click();
		await t.sees("Click the node that needs something");
		await t.shot("link-mode");
		await t.select("Mobile app");
		await t.select("Inventory service");
		await t.page.getByLabel("Needs").fill("stock counts");
		await t.shot("new-link");
		await t.count(
			t.button("Link: Mobile app requires Inventory service", false),
			1,
			"new link",
		);
		await t.button("Link", false).first().click();
		await t.select("Mobile app");
		await t.page.keyboard.press("Escape");
		await t.gone(t.page.locator(".hint"), "link mode after Esc");
		await t.page.keyboard.press("Escape");
		await t.button("Fit to screen").click();
		await t.settle();
		// Dragging from a node's handle does the same.
		const from = await t
			.node("Mobile app")
			.locator(".react-flow__handle.source")
			.boundingBox();
		const to = await t.node("Identity service").boundingBox();
		await t.page.mouse.move(
			from.x + 6, // the dot beside the handle, which has no size itself
			from.y,
		);
		await t.page.mouse.down();
		await t.page.mouse.move(to.x + 30, to.y + 30, { steps: 8 });
		await t.page.mouse.move(to.x + 2, to.y + to.height / 2, { steps: 4 });
		await t.page.mouse.up();
		await t.count(
			t.button("Link: Mobile app requires Identity service", false),
			1,
			"dragged link",
		);
		await t.button("Delete link").click();
		await t.count(
			t.button("Link: Mobile app requires Identity service", false),
			0,
			"deleted link",
		);
	},

	async paths(t) {
		await t.sample();
		await t
			.button("Rolled-up link: Web shop requires Payments API", false)
			.click();
		await t.sees("Pay with card", t.panel);
		await t.shot("path-panel");
		await t.button("Reveal path").click();
		await t.count(t.node("Pay with card"), 1, "revealed node");
		await t.inView("Pay with card");
		await t.inView("Payments API");
		await t.count(t.node("Search box"), 0, "node that wasn't needed");
		await t.shot("revealed");
		await t.button("Zoom to path").click();
		await t.goTo("Mobile app");
		await t.panel.locator(".list-btn").first().click();
		await t.sees("Rough link.", t.panel);
		await t.button("Refine…").click();
		await t.shot("refine");
		await t.page
			.getByLabel("Dependency (what is needed)")
			.selectOption({ label: "Payments API › Refund payment" });
		await t.sees("Refund payment", t.panel);
	},

	async types(t) {
		await t.page.keyboard.press("t");
		await t.shot("no-types");
		await t.dialog.getByRole("button", { name: "New type" }).last().click();
		await t.page.waitForTimeout(100);
		await t.page.keyboard.type("Service");
		const kinds = [
			"text",
			"longText",
			"number",
			"boolean",
			"enum",
			"multiEnum",
			"date",
			"url",
			"jsonSchema",
		];
		for (const kind of kinds) {
			await t.button("Add property").click();
			await t.page.waitForTimeout(80);
			await t.page.keyboard.type(`A ${kind}`);
			await t.page.getByLabel(`A ${kind} kind`).selectOption(kind);
			await t.page.getByLabel(`Show A ${kind} on the card`).check();
		}
		await t.shot("every-kind");
		await t.page.getByLabel("A enum is the status").click();
		await t.button("Add option").click();
		await t.page.waitForTimeout(80);
		await t.page.keyboard.type("Done");
		await t.shot("status-options");
		await t.page.getByLabel("Add to new nodes").check();
		await t.shot("default-type");
		await t.dialog.locator(".mf .btn.p").click();
		await t.page.keyboard.press("n");
		await t.page.keyboard.type("Typed node");
		await t.page.getByLabel("A text").fill("Some words");
		await t.page.getByLabel("A number").fill("twelve");
		await t.sees("Not saved yet.", t.panel);
		await t.shot("invalid-value");
		await t.page.getByLabel("A number").fill("12");
		await t.page.getByLabel("A boolean").check();
		await t.page.getByLabel("A enum").selectOption({ label: "Done" });
		await t.page.getByLabel("A date").fill("2027-01-31");
		await t.page.getByLabel("A url").fill("https://example.com/a/b");
		await t.page.getByLabel("A jsonSchema").fill('{"type":"object"}');
		await t.panel.locator("fieldset input").first().check();
		await t.shot("every-value");
		await t.count(t.panel.locator(".err-t"), 0, "errors in the form");
	},

	async "several-types"(t) {
		await t.sample();
		await t.select("Payments API");
		await t.page.locator("#node-type").selectOption({ label: "Story" });
		await t.sees("gives the status", t.panel);
		await t.shot("two-types");
		await t.button("Put Story first").click();
		await t.shot("other-type-first");
		await t.button("Remove type Story").click();
		await t.count(t.panel.locator(".node-types li"), 1, "type left");
	},

	async status(t) {
		await t.sample();
		await t.sees("2 blocked", t.page.locator(".summary"));
		await t.select("Identity service");
		await t.panel.getByLabel("Status").selectOption({ index: 0 });
		await t.sees("3 blocked", t.page.locator(".summary"));
		await t.shot("blocks-dependents");
		await t.goTo("Checkout");
		await t.sees("Can’t be Done while", t.panel);
		await t.shot("done-greyed-out");
	},

	async rules(t) {
		await t.sample();
		await t.goTo("Product search");
		await t.panel.getByText("stock levels per product").click();
		await t.sees("decides now", t.panel);
		await t.shot("sample-rules");
		await t.button("Add rule").click();
		const rule = t.panel.locator(".rule-list > .rule").nth(2);
		await rule
			.getByLabel("Property of the target")
			.selectOption({ label: "target.Owner" });
		await rule.getByLabel("Owner value").fill("Stock team");
		await rule.getByRole("button", { name: "Group" }).click();
		await rule
			.locator(".nested")
			.getByLabel("Property of the target")
			.selectOption({ label: "target.Status" });
		await rule
			.locator(".nested")
			.getByLabel("Comparison")
			.selectOption({ label: "is one of" });
		await rule.scrollIntoViewIfNeeded();
		await t.shot("nested-group");
		await t.button("Delete rule 3").click();
		await t.button("Move rule 2 up").click();
		await t.count(t.panel.locator(".rule-list > .rule"), 3, "rules");
	},

	async undo(t) {
		await t.sample();
		await t.select("Mobile app");
		await t.page.locator("#node-name").fill("Phone app");
		await t.count(t.node("Phone app"), 1, "renamed node");
		await t.button("Undo").click();
		await t.count(t.node("Mobile app"), 1, "name after undo");
		await t.button("Redo").click();
		await t.count(t.node("Phone app"), 1, "name after redo");
	},

	async search(t) {
		await t.sample();
		await t.page.keyboard.press("/");
		await t.shot("empty");
		await t.dialog.getByRole("combobox").fill("pay");
		await t.shot("results");
		await t.dialog.getByRole("combobox").fill("no such thing");
		await t.sees("No node matches");
		await t.shot("no-results");
		await t.dialog.getByRole("combobox").fill("guest");
		await t.page.keyboard.press("Enter");
		await t.count(t.node("Guest checkout"), 1, "found hidden node");
		await t.inView("Guest checkout");
		await t.shot("found");
	},

	async workspaces(t) {
		await t.sample();
		await t.menu();
		await t.shot("menu");
		await t.page.keyboard.press("Escape");
		await t.menu("Rename");
		await t.shot("rename");
		await t.dialog.getByLabel("Name").fill("Renamed shop");
		await t.dialog.getByRole("button", { name: "Rename" }).click();
		await t.sees("Renamed shop", t.page.locator(".ws-name"));
		await t.menu("Duplicate");
		await t.sees("Renamed shop (copy)", t.page.locator(".ws-name"));
		await t.menu("New workspace");
		await t.dialog.getByLabel("Name").fill("Blank");
		await t.dialog.getByRole("button", { name: "Create" }).click();
		await t.sees("Start your graph");
		await t.menu("Delete workspace…");
		await t.shot("delete");
		await t.dialog
			.getByRole("button", { name: "Delete workspace" })
			.click();
		await t.sees("My workspace", t.page.locator(".ws-name"));
		await t.menu();
		await t.count(t.page.locator(".menu .mi[aria-current]"), 3, "left");
		await t.page
			.locator(".menu")
			.getByText("Renamed shop", { exact: true })
			.click();
		await t.count(t.node("Web shop"), 1, "node of the other workspace");
	},

	async "blocked-storage"(t) {
		await t.page.addInitScript(() => {
			IDBFactory.prototype.open = () => {
				throw new Error("blocked");
			};
		});
		await t.page.reload();
		await t.sees("Changes aren’t being saved.");
		await t.shot("banner");
		const download = t.page.waitForEvent("download");
		await t.page.locator(".banner").getByText("Export JSON").click();
		await download;
	},

	async persistence(t) {
		await t.sample();
		await t.expand("Web shop");
		await t.select("Mobile app");
		await t.page.locator("#node-name").fill("Kept after reload");
		await t.page.waitForTimeout(600);
		await t.page.reload();
		await t.count(t.node("Kept after reload"), 1, "saved edit");
		await t.count(t.node("Checkout"), 1, "child still open");
	},

	async "import-export"(t) {
		await t.sample();
		const download = t.page.waitForEvent("download");
		await t.menu("Export as JSON");
		const file = readFileSync(await (await download).path(), "utf8");
		await t.importJson(file);
		await t.sees("Sample: web shop (imported)", t.page.locator(".ws-name"));
		await t.count(t.node("Payments API"), 1, "imported node");
		const broken = JSON.parse(file);
		Object.values(broken.workspace.nodes)[0].parentId = "nowhere";
		Object.values(broken.workspace.links)[0].to = "nobody";
		await t.importJson(broken);
		await t.sees("Import anyway", t.dialog);
		await t.shot("report");
		await t.button("Import anyway").click();
		await t.gone(t.page.locator("dialog"), "the report");
		await t.importJson("{ not json");
		await t.sees("This file can’t be imported");
		await t.shot("unreadable");
		await t.dialog.locator(".mf").getByText("Close").click();
		await t.menu("Copy instructions for AI");
		await t.sees("Paste it to your AI agent");
		const copied = await t.page.evaluate(() =>
			navigator.clipboard.readText(),
		);
		expect(copied.includes("Dependency Tracker"), "the guide to be copied");
	},

	async openapi(t) {
		await t.menu("Import OpenAPI spec…");
		await t.shot("dialog");
		await t.dialog.getByRole("tab", { name: "Paste" }).click();
		await t.dialog.locator("textarea").fill("swagger: '2.0'");
		await t.settle();
		await t.shot("wrong-version");
		await t.dialog.locator("textarea").fill(readFileSync(PETSTORE, "utf8"));
		await t.settle();
		await t.shot("preview");
		await t.dialog.locator(".mf .btn.p").click();
		await t.count(t.node("Swagger Petstore"), 1, "API node");
		await t.shot("imported");
		await t.button("Import OpenAPI here").click();
		await t.dialog.locator("input[type=file]").setInputFiles(PETSTORE);
		await t.sees("Unchanged", t.dialog);
		await t.shot("merge");
	},

	async endpoint(t) {
		await t.menu("Import OpenAPI spec…");
		await t.dialog.locator("input[type=file]").setInputFiles(PETSTORE);
		await t.dialog.locator(".mf .btn.p:enabled").click();
		await t.settle();
		await t.goTo("/pets");
		await t.sees("Request", t.panel);
		await t.shot("spec-tab");
		await t.button("Open full view").click();
		await t.dialog.locator(".spec-err summary").first().click();
		await t.shot("full-view");
		await t.button("Edit schemas").click();
		await t.shot("edit-tab");
	},

	async chrome(t) {
		await t.sample();
		await t.select("Payments API");
		await t.button("Hide side panel").click();
		await t.gone(t.panel, "the side panel");
		await t.button("Show side panel").click();
		await t.panel.waitFor();
		await t.button("Hide toolbar and controls").click();
		await t.shot("bare");
		await t.button("Show toolbar").click();
		await t.page.locator("header.top").waitFor();
		await t.button("Keyboard shortcuts").click();
		await t.shot("shortcuts");
	},

	async keyboard(t) {
		await t.sample();
		const focused = () =>
			t.page.evaluate(() => document.activeElement?.dataset?.id);
		await t.node("Web shop").focus();
		await t.page.keyboard.press("ArrowRight");
		expect((await focused()) !== "web", "an arrow key to move focus");
		await t.node("Web shop").focus();
		await t.page.keyboard.press("Enter");
		await t.sees("Web shop", t.panel);
		await t.node("Web shop").focus();
		await t.page.keyboard.press("Enter");
		await t.count(t.node("Checkout"), 1, "child opened with Enter");
		await t.shot("focus-ring");
		await t.page.keyboard.press("c");
		await t.count(t.node("Checkout"), 0, "child after C");
		await t.page.keyboard.press("Escape");
		await t.gone(t.panel, "the panel after Esc");
		await t.page.keyboard.press("n");
		await t.page.keyboard.type("nlft?/");
		await t.count(t.node("nlft?/"), 1, "node named with shortcut keys");
		await t.page.keyboard.press("Tab");
		await t.page.locator(".zoom").first().waitFor();
	},

	async "awkward-content"(t) {
		await t.importJson(stressWorkspace());
		await t.shot("report");
		await t.button("Import anyway").click();
		await t.page.locator(".card").first().waitFor();
		await t.shot("closed");
		await t.page.locator(".card .exp").first().click();
		await t.settle();
		for (let i = 0; i < 3; i++) {
			const next = t.page.locator(".bar-head .exp[aria-expanded=false]");
			if (await next.count()) await next.first().click();
			await t.settle();
		}
		await t.button("Fit to screen").click();
		await t.shot("open");
		await t.goTo("Overlong");
		await t.shot("node-panel");
		await t.panel.locator(".list-btn").first().click();
		await t.shot("link-panel");
		await t.page.locator(".node-types, .btn.ws").first().waitFor();
		await t.page.locator(".info").first().click();
		await t.shot("peek");
		await t.page.locator(".peek").getByLabel("Close").click();
		await t.menu();
		await t.shot("menu");
		await t.page.keyboard.press("Escape");
		await t.button("Types", false).first().click();
		await t.shot("types");
		await t.page.keyboard.press("Escape");
		await t.gone(t.page.locator("dialog"), "the type editor after Esc");
		await t.page.keyboard.press("Control+k");
		await t.dialog.getByRole("combobox").fill("long");
		await t.shot("search");
	},
};

function serve() {
	const server = createServer((req, res) => {
		const path = new URL(req.url, "http://x").pathname;
		const file = join(DIST, path === "/" ? "index.html" : path);
		if (!file.startsWith(DIST) || !existsSync(file))
			return res.writeHead(404).end();
		res.writeHead(200, {
			"content-type": MIME[extname(file)] ?? "application/octet-stream",
		});
		res.end(readFileSync(file));
	});
	return new Promise((done) =>
		server.listen(0, "127.0.0.1", () => done(server)),
	);
}

async function run(browser, url, view, flow) {
	const context = await browser.newContext({
		...VIEWS[view],
		permissions: ["clipboard-read", "clipboard-write"],
	});
	const page = await context.newPage();
	page.setDefaultTimeout(4000);
	const t = new Tester(page, view, flow);
	page.on("pageerror", (e) => t.faults.push(`page error: ${e.message}`));
	page.on("console", (m) => {
		if (m.type() === "error") t.faults.push(`console: ${m.text()}`);
	});
	try {
		await page.goto(url);
		await page.locator(".top").waitFor();
		await FLOWS[flow](t);
	} catch (e) {
		t.faults.push(e.message.split("\n").slice(0, 4).join("\n    "));
		await page
			.screenshot({ path: join(OUT, view, `${flow}-FAILED.png`) })
			.catch(() => undefined);
	}
	await context.close();
	return [...new Set(t.faults)];
}

const words = process.argv.slice(2);
const flows = Object.keys(FLOWS).filter(
	(f) => !words.length || words.some((w) => f.includes(w)),
);
if (!flows.length) {
	console.error(`No such flow. There are: ${Object.keys(FLOWS).join(", ")}`);
	process.exit(2);
}
rmSync(OUT, { recursive: true, force: true });
for (const view of Object.keys(VIEWS))
	mkdirSync(join(OUT, view), { recursive: true });

const server = await serve();
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const jobs = Object.keys(VIEWS).flatMap((v) => flows.map((f) => [v, f]));
const total = jobs.length;
let failed = 0;
await Promise.all(
	Array.from(
		{ length: Math.max(4, availableParallelism() * 3) },
		async () => {
			for (let job = jobs.shift(); job; job = jobs.shift()) {
				const faults = await run(browser, url, ...job);
				console.log(`${faults.length ? "✗" : "✓"} ${job.join(" / ")}`);
				for (const f of faults) console.log(`    ${f}`);
				if (faults.length) failed++;
			}
		},
	),
);
await browser.close();
server.close();
console.log(`\n${total - failed} of ${total} passed. Now look at ${OUT}`);
process.exit(failed ? 1 : 0);
