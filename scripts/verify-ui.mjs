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
import { bigWorkspace } from "./big-workspace.mjs";
import { audit } from "./verify-audit.mjs";
import { stressWorkspace } from "./verify-stress.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, "verify-output");
const PETSTORE = join(ROOT, "test/fixtures/petstore.yaml");
/** Workspaces of version 2, from before levels and relationships. */
const OLD = join(ROOT, "test/fixtures/v1-results.json");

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
			`.react-flow__node:has(.card-name:text-is(${JSON.stringify(name)}))`,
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
		await this.node(name).locator(".card-name").click();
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

	/** Opens what is in a node, or closes it. */
	async open(name) {
		await this.fit();
		await this.node(name).locator(".exp").click();
		await this.settle();
	}

	async fit() {
		await this.button("Fit to screen").click();
		await this.settle();
	}

	/** Opens one of the filter menus. */
	async filter(label) {
		await this.page
			.locator(".filter-btn")
			.filter({ has: this.page.getByText(label, { exact: true }) })
			.click();
		return this.page.locator(".filter-pop");
	}

	/** Chooses in a filter menu, and closes it. */
	async choose(label, name, action) {
		const menu = await this.filter(label);
		if (action)
			await menu
				.getByRole("button", {
					name: `${action}: ${name}`,
					exact: true,
				})
				.click();
		else
			await menu
				.locator("label", {
					has: this.page.getByText(name, { exact: true }),
				})
				.click();
		await this.page.keyboard.press("Escape");
		await this.settle();
	}

	/** A line on the map, by what its links say. */
	line(text) {
		return this.page.locator(
			`.react-flow__edge[aria-label*=${JSON.stringify(text)}]`,
		);
	}

	/** Clicks a line, where a click on the middle of its box would miss it. */
	async clickLine(text) {
		const at = await this.page
			.locator(`.react-flow__edge[aria-label^=${JSON.stringify(text)}]`)
			.first()
			.locator(".link")
			.evaluate((el) => {
				const p = el
					.getPointAtLength(el.getTotalLength() * 0.5)
					.matrixTransform(el.getScreenCTM());
				return [p.x, p.y];
			});
		await this.page.mouse.click(...at);
		await this.settle();
	}

	async model(tab) {
		await this.button("Model", false).first().click();
		await this.dialog.getByRole("tab", { name: tab }).click();
	}

	async done() {
		await this.dialog.locator(".mf .btn.p").click();
		await this.gone(this.page.locator("dialog"), "the dialog");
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
		await t.button("Add inside").click();
		await t.page.keyboard.type("Invoice");
		await t.shot("inside");
		await t.count(t.node("Invoice"), 1, "node inside the opened one");
		await t.inView("Invoice");
		// A second home, found by searching.
		await t.button("Put in another too").click();
		await t.panel.locator(".picker input").fill("mobile");
		await t.shot("pick-a-home");
		await t.page.keyboard.press("Enter");
		await t.count(t.panel.locator(".home-btn"), 2, "homes");
		await t.shot("two-homes");
		await t.goTo("Mobile app");
		await t.sees("Made of (2)", t.panel);
		// A node can't go inside itself: the picker says why.
		await t.button("Put in a node").click();
		await t.panel.locator(".picker input").fill("invoice");
		await t.sees("would be inside itself", t.panel);
		await t.shot("no-circle");
		await t.page.keyboard.press("Escape");
		await t.button("Delete node").click();
		await t.count(t.node("Mobile app"), 0, "node with nothing of its own");
		await t.page.locator(".toast").getByText("Undo").click();
		await t.goTo("Web shop");
		await t.button("Delete node").click();
		await t.sees("Stays:", t.dialog);
		await t.shot("delete-with-contents");
		await t.dialog.getByRole("button", { name: "Delete" }).click();
		await t.count(t.node("Web shop"), 0, "deleted node");
		await t.shot("deleted-toast");
		await t.page.locator(".toast").getByText("Undo").click();
		await t.goTo("Pay with card");
		await t.count(t.panel.locator(".home-btn"), 2, "homes after undo");
		await t.button("Take out of Mobile app").click();
		await t.count(t.panel.locator(".home-btn"), 1, "home left");
	},

	async map(t) {
		await t.sample();
		await t.shot("start");
		await t.open("Web shop");
		await t.shot("one-open");
		await t.inView("Web shop");
		await t.open("Checkout");
		await t.count(t.node("Guest checkout"), 1, "opened node");
		await t.count(t.node("Filters"), 0, "node that is still hidden");
		await t.shot("two-open");
		await t.open("Web shop");
		await t.count(t.node("Checkout"), 0, "node after closing");
		await t.page.locator(".strip-btn").first().click();
		await t.count(t.node("Checkout"), 1, "node of the shown level");
		await t.shot("level-shown");
		await t.button("Zoom in").click();
		await t.button("Zoom out").click();
		await t.button("Top level", false).click();
		await t.count(t.node("Checkout"), 0, "node back at the top level");
		await t.shot("top-level-toast");
		await t.page.locator(".toast").getByText("Undo").click();
		await t.count(t.node("Checkout"), 1, "node after undo");
	},

	async filters(t) {
		await t.sample();
		await t.filter("Levels");
		await t.shot("levels");
		await t.page.keyboard.press("Escape");
		await t.choose("Levels", "Story", "Down to here");
		await t.count(t.page.locator(".react-flow__node-card"), 15, "cards");
		await t.shot("everything");
		await t.filter("Types");
		await t.page.getByLabel("Find a type").fill("end");
		await t.count(t.page.locator(".filter-row"), 1, "type found");
		await t.shot("types-search");
		await t.page.getByLabel("Find a type").fill("zzz");
		await t.sees("Nothing found.");
		await t.page.keyboard.press("Escape");
		await t.choose("Types", "Story", "Only");
		await t.count(t.node("Web shop"), 0, "node of a hidden type");
		await t.count(t.node("Filters"), 1, "node of the only type");
		await t.shot("only-stories");
		await t.button("Clear filters").click();
		await t.count(t.node("Web shop"), 1, "node after clearing");
		await t.filter("Relationships");
		await t.shot("relationships");
		await t.page.keyboard.press("Escape");
		await t.choose("Relationships", "depends on");
		await t.count(t.line("depends on"), 0, "hidden lines");
		await t.choose("Relationships", "depends on");
		await t.filter("Lines");
		await t.shot("lines");
		await t.page.keyboard.press("Escape");
		await t.choose("Lines", "Of the selected node");
		await t.count(t.page.locator(".react-flow__edge"), 0, "lines");
		await t.select("Checkout");
		await t.count(t.page.locator(".react-flow__edge"), 3, "own lines");
		await t.shot("lines-of-selected");
		await t.choose("Types", "Feature");
		await t.choose("Types", "Story");
		await t.choose("Types", "Endpoint");
		await t.choose("Levels", "3. Story");
		await t.shot("moved-lines");
	},

	async views(t) {
		await t.sample();
		await t.filter("View");
		await t.shot("menu");
		await t.button("Apps and features").click();
		await t.count(t.node("Checkout"), 1, "node of the view");
		await t.count(t.node("Payments API"), 0, "node of a hidden type");
		await t.shot("view");
		await t.choose("Types", "Service");
		await t.filter("View");
		await t.button("Save this view…").click();
		await t.page.keyboard.type("My view");
		await t.shot("save");
		await t.dialog.getByRole("button", { name: "Save" }).click();
		await t.sees("My view", t.page.locator(".filters"));
		await t.filter("View");
		await t.button("Rename My view").click();
		await t.dialog.getByLabel("Name").fill("Renamed view");
		await t.dialog.getByRole("button", { name: "Rename" }).click();
		await t.filter("View");
		await t.button("Update Products only").click();
		await t.button("Delete Renamed view").click();
		await t.count(t.page.locator(".filter-row.view"), 2, "views left");
		await t.shot("updated");
	},

	async "show-only"(t) {
		await t.sample();
		await t.select("Payments API");
		await t.page.keyboard.press("o");
		await t.sees("Showing only", t.page.locator(".only"));
		await t.count(t.node("Web shop"), 0, "node that isn't linked to it");
		await t.count(t.node("Identity service"), 1, "linked node");
		await t.count(t.node("Pay with card"), 1, "linked node from below");
		await t.shot("one");
		await t.node("Identity service").locator(".card-name").dblclick();
		await t.sees("Identity service", t.page.locator(".only"));
		await t.shot("next");
		await t.button("Previous").click();
		await t.select("Mobile app");
		await t.button("Show this too").click();
		await t.count(t.page.locator(".only-chip"), 2, "chosen nodes");
		await t.shot("two");
		await t.button("Remove Mobile app").click();
		await t.count(t.page.locator(".only-chip"), 1, "chosen node");
		await t.button("Back to the map").click();
		await t.gone(t.page.locator(".only"), "the bar");
		await t.count(t.node("Web shop"), 1, "node of the map");
		// From the search, and back with Esc.
		await t.page.keyboard.press("/");
		await t.dialog.getByRole("combobox").fill("filters");
		await t.page.keyboard.press("Shift+Enter");
		await t.sees("Filters", t.page.locator(".only"));
		await t.count(t.node("Stock badge"), 1, "related node");
		await t.shot("from-search");
		await t.page.keyboard.press("Escape");
		await t.page.keyboard.press("Escape");
		await t.gone(t.page.locator(".only"), "the bar after Esc");
	},

	async peek(t) {
		await t.sample();
		if (!t.touch) {
			await t.node("Web shop").locator(".card-name").hover();
			await t.page.locator(".peek").waitFor();
			await t.shot("hover");
			await t.page.mouse.move(5, 300);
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
		await t.sees("Click the first node");
		await t.shot("link-mode");
		await t.select("Mobile app");
		await t.select("Inventory service");
		await t.page.getByLabel("Note").fill("stock counts");
		await t.shot("new-link");
		await t.count(
			t.line("Mobile app depends on Inventory service"),
			1,
			"new link",
		);
		await t.button("Turn around").click();
		await t.count(
			t.line("Inventory service depends on Mobile app"),
			1,
			"turned link",
		);
		await t.page.getByLabel("Relationship").selectOption("relates-to");
		await t.count(
			t.line("Inventory service relates to Mobile app"),
			1,
			"link of another relationship",
		);
		await t.shot("relates");
		// The relationship is chosen by its number, or in the list.
		const kind = t.page.getByLabel("Relationship of the new link");
		await t.page.keyboard.press("Escape");
		await t.page.keyboard.press("l");
		expect(
			(await kind.inputValue()) === "relates-to",
			"the relationship used last",
		);
		await t.page.keyboard.press("2");
		await t.select("Payments API");
		await t.page.keyboard.press("1");
		await t.shot("link-as");
		await t.select("Identity service");
		await t.sees("Link · hides when closed", t.panel);
		await t.button("Delete link").click();
		await t.page.keyboard.press("l");
		await kind.selectOption("relates-to");
		await t.page.keyboard.press("Escape");
		await t.gone(t.page.locator(".hint"), "link mode after Esc");
		await t.page.keyboard.press("Escape");
		await t.fit();
		// Dragging from a node's dot does the same, with the relationship used last.
		const from = await t
			.node("Mobile app")
			.locator(".react-flow__handle.source")
			.boundingBox();
		const to = await t.node("Identity service").boundingBox();
		await t.page.mouse.move(from.x, from.y);
		await t.page.mouse.down();
		await t.page.mouse.move(to.x + 30, to.y + 30, { steps: 8 });
		await t.page.mouse.move(to.x + 2, to.y + to.height / 2, { steps: 4 });
		await t.page.mouse.up();
		await t.count(
			t.line("Mobile app relates to Identity service"),
			1,
			"dragged link",
		);
		await t.button("Delete link").click();
		await t.count(
			t.line("Mobile app relates to Identity service"),
			0,
			"deleted link",
		);
	},

	async "link-panel"(t) {
		await t.sample();
		// From something inside Web shop, so the line is moved up.
		await t.clickLine("Pay with card depends on Payments API");
		await t.sees("Payments API is In progress.", t.panel);
		await t.shot("moved-up");
		await t.button("Show both ends").click();
		await t.count(t.node("Pay with card"), 1, "revealed node");
		await t.inView("Pay with card");
		await t.inView("Payments API");
		await t.count(t.node("Search box"), 0, "node that wasn't needed");
		await t.shot("revealed");
		await t.button("Zoom to it").click();
		await t.button("Show only these two").click();
		await t.count(t.page.locator(".only-chip"), 2, "chosen ends");
		await t.button("Back to the map").click();
		await t.goTo("Mobile app");
		await t.panel
			.locator("section", { hasText: "Dependencies" })
			.locator(".list-btn")
			.click();
		await t.sees("Rough link.", t.panel);
		await t.button("Refine…").click();
		await t.shot("refine");
		await t.page
			.getByLabel("To, or something inside it")
			.selectOption({ label: "Payments API › Refund payment" });
		await t.sees("Refund payment", t.panel);
		// Several links in one line.
		await t.button("Top level", false).click();
		await t.settle();
		await t.page.locator(".count").first().click();
		await t.sees("2 links in this line", t.panel);
		await t.shot("several");
	},

	async levels(t) {
		await t.sample();
		await t.model("Levels");
		await t.shot("levels");
		await t.button("Add level").click();
		await t.page.keyboard.type("Company");
		const names = () =>
			t.dialog
				.locator(".lv-name")
				.evaluateAll((all) => all.map((el) => el.value).join());
		await t.button("Move Company up").click();
		expect(
			(await names()) === "Product,Feature,Company,Story",
			"the level to move up",
		);
		await t.dialog.locator(".lv-grip").nth(2).focus();
		await t.page.keyboard.press("ArrowUp");
		await t.page.waitForTimeout(80);
		expect(
			(await names()) === "Product,Company,Feature,Story",
			"the level to move with the keyboard",
		);
		const grip = await t.dialog.locator(".lv-grip").nth(1).boundingBox();
		const top = await t.dialog.locator(".lv").nth(0).boundingBox();
		await t.page.mouse.move(grip.x + 10, grip.y + 10);
		await t.page.mouse.down();
		await t.page.mouse.move(grip.x + 10, top.y + 12, { steps: 5 });
		await t.shot("dragging");
		await t.page.mouse.up();
		expect(
			(await names()) === "Company,Product,Feature,Story",
			"the level to move by dragging",
		);
		await t.page
			.getByLabel("Add a type to Company")
			.selectOption({ label: "App (now Product)" });
		await t.button("Take Service off Product").click();
		await t.sees("No level", t.dialog);
		await t.shot("changed");
		await t.button("Delete Feature").click();
		await t.done();
		await t.sees("Company", t.page.locator(".canvas"));
		await t.shot("map");
	},

	async relationships(t) {
		await t.sample();
		await t.model("Relationships");
		await t.dialog.getByRole("button", { name: "depends on" }).click();
		await t.shot("built-in");
		await t.button("New relationship").click();
		await t.page.keyboard.type("deploys after");
		await t.page.getByLabel("Read backwards").fill("deploys before");
		await t.page.getByLabel("Can block").check();
		await t.page.getByLabel("Never in a circle").check();
		await t.page
			.getByLabel("From", { exact: true })
			.selectOption({ label: "Service" });
		await t.page
			.getByLabel("To", { exact: true })
			.selectOption({ label: "Service" });
		await t.button("Add rule").click();
		await t.page
			.getByLabel("What to check")
			.selectOption({ label: "Prod" });
		await t.page.getByLabel("Prod value").selectOption("deployed");
		await t.page.getByLabel("When no rule matches").selectOption("blocked");
		await t.page.getByTitle("pink").click();
		await t.shot("own");
		await t.done();
		// Payments API may only go out after the inventory service is in prod.
		await t.button("Link", false).first().click();
		await t.select("Payments API");
		await t.select("Inventory service");
		await t.page
			.getByLabel("Relationship")
			.selectOption({ label: "deploys after" });
		await t.sees("No rule of “deploys after” matched", t.panel);
		await t.sees("3 blocked", t.page.locator(".foot"));
		await t.shot("blocks");
		await t.goTo("Inventory service");
		await t.panel.getByLabel("Prod").selectOption("deployed");
		await t.sees("2 blocked", t.page.locator(".foot"));
		// Back again, from the selected node, would close a circle.
		await t.button("Link", false).first().click();
		await t.select("Payments API");
		await t.sees("may not go in a circle", t.page.locator(".toast"));
		await t.shot("no-circle");
		await t.goTo("Mobile app");
		await t.panel
			.locator("section", { hasText: "Dependencies" })
			.locator(".list-btn")
			.click();
		await t.sees("can’t be used here", t.panel);
		await t.panel.getByText("can’t be used here").click();
		await t.shot("not-for-these");
		await t.page.keyboard.press("Escape");
		await t.model("Relationships");
		await t.dialog.getByRole("button", { name: "deploys after" }).click();
		await t.dialog
			.getByRole("button", { name: "Delete", exact: true })
			.click();
		await t.shot("delete");
		await t.dialog
			.getByRole("alertdialog")
			.getByRole("button", { name: "Delete" })
			.click();
		await t.count(
			t.dialog.getByRole("button", { name: "deploys after" }),
			0,
			"relationship",
		);
	},

	async types(t) {
		await t.model("Types");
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
		for (const [i, text] of [
			"Not started",
			"In progress",
			"Done",
		].entries()) {
			const field = t.page.getByLabel(`Option ${i + 1}`, { exact: true });
			expect((await field.inputValue()) === text, `option “${text}”`);
			const as = t.page.getByLabel(`${text} counts as`);
			expect(
				(await as.locator("option:checked").textContent()) === text,
				`“${text}” to count as that`,
			);
		}
		await t.button("Add option").click();
		await t.page.keyboard.type("Closed");
		await t.shot("status-options");
		await t.page.getByLabel("Add to new nodes").check();
		await t.shot("default-type");
		await t.done();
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
		await t.sees("2 blocked", t.page.locator(".foot"));
		// What is in progress is started, not partly done.
		await t.sees("0 done (0%)", t.node("Web shop"));
		await t.sees("1 started (20%)", t.node("Web shop"));
		await t.select("Identity service");
		await t.panel.getByLabel("Status").selectOption({ index: 0 });
		await t.sees("3 blocked", t.page.locator(".foot"));
		await t.shot("blocks-dependents");
		await t.goTo("Checkout");
		// Neither of its stories is started.
		await t.sees("Follows the statuses of what is in it", t.panel);
		await t.sees("Planned", t.panel.locator(".facts"));
		await t.count(
			t.panel.locator("select:disabled", { hasText: "Planned" }),
			1,
			"status that can't be changed",
		);
		await t.shot("follows-children");
		await t.goTo("Guest checkout");
		await t.panel.getByLabel("Status").selectOption({ label: "Done" });
		await t.goTo("Checkout");
		await t.sees("1 done (50%)", t.panel);
		await t.sees("In progress", t.panel.locator(".facts"));
		await t.shot("half-done");
		await t.goTo("Pay with card");
		await t.panel.getByLabel("Status").selectOption({ label: "Done" });
		await t.goTo("Checkout");
		await t.sees("Done", t.panel.locator(".facts"));
		await t.sees("Done", t.node("Checkout").locator(".card-status"));
		await t.sees("In progress", t.node("Web shop").locator(".card-status"));
		await t.shot("all-done");
		// A choice remains between options that say the same.
		await t.goTo("Payments API");
		await t.button("Add inside").click();
		await t.panel.getByLabel("Name").fill("Refunds");
		await t.panel.locator("#node-type").selectOption({ label: "Story" });
		await t.panel.getByLabel("Status").selectOption({ label: "Doing" });
		await t.goTo("Payments API");
		const status = t.panel.getByLabel("Status");
		await status.selectOption({ label: "In review" });
		await t.sees("In review", t.panel.locator(".facts"));
		await t.count(
			status.locator("option:disabled", { hasText: "Done" }),
			1,
			"option that doesn't fit",
		);
		await t.shot("choice-that-fits");
		// Without children that have a status, its own is back.
		await t.goTo("Refunds");
		await t.button("Delete node").click();
		await t.goTo("Payments API");
		await t.count(
			t.panel.locator("select option:disabled", { hasText: "Done" }),
			0,
			"option that can't be chosen",
		);
		await status.selectOption({ label: "Done" });
		await t.sees("Done", t.panel.locator(".facts"));
	},

	async progress(t) {
		await t.sample();
		const row = (name) => t.panel.locator(".parts li", { hasText: name });
		// From the figures on a card.
		await t.node("Web shop").locator(".figures").click();
		await t.sees("0 of 5 done", t.panel);
		await t.count(t.panel.locator(".parts li"), 5, "nodes that count");
		await t.sees("Waits for Payments API", row("Pay with card"));
		await t.shot("list");
		await t.button("Blocked 1").click();
		await t.count(t.panel.locator(".parts li"), 1, "blocked nodes");
		// The list stays while its nodes are visited.
		await row("Pay with card").locator(".part").click();
		await t.inView("Pay with card");
		await t.sees("0 of 5 done", t.panel);
		await t.shot("visiting");
		await t.button("All 5").click();
		await t.page.getByLabel("Find in the list").fill("search");
		await t.count(
			t.panel.locator(".parts li"),
			3,
			"nodes in Product search",
		);
		await t.shot("found");
		await t.page.getByLabel("Find in the list").fill("nothing like it");
		await t.sees("Nothing matches", t.panel);
		await t.page.getByLabel("Find in the list").fill("");
		await row("Guest checkout").locator(".part").click();
		await t.settle();
		await t.button("Open its details").click();
		await t.panel.getByLabel("Status").selectOption({ label: "Done" });
		// And from the side panel.
		await t.goTo("Checkout");
		await t.panel.locator(".progress-btn").click();
		await t.sees("1 of 2 done", t.panel);
		await t.shot("half-done");
		await t.button("Back to Checkout").click();
		await t.panel.getByLabel("Name").waitFor();
		// In link mode, all of the card chooses the node.
		await t.page.keyboard.press("Escape");
		await t.page.keyboard.press("l");
		await t.node("Checkout").locator(".figures").click();
		await t.sees("Checkout", t.page.locator(".hint"));
		await t.page.keyboard.press("Escape");
	},

	async rules(t) {
		await t.sample();
		await t.goTo("Product search");
		await t.panel.getByText("stock levels per product").click();
		await t.sees("decides now", t.panel);
		await t.shot("sample-rules");
		await t.button("Add rule").click();
		const rule = t.panel.locator(".rule-list > .rule").nth(2);
		await rule.getByLabel("What to check").selectOption({ label: "Owner" });
		await rule.getByLabel("Owner value").fill("Stock team");
		await rule.getByRole("button", { name: "Group" }).click();
		const nested = rule.locator(".nested");
		await nested
			.getByLabel("What to check")
			.selectOption({ label: "Status" });
		await nested
			.getByLabel("Comparison")
			.selectOption({ label: "is one of" });
		await nested
			.getByRole("button", { name: "Condition", exact: true })
			.click();
		await nested
			.getByLabel("What to check")
			.last()
			.selectOption({ label: "Progress" });
		await nested.getByLabel("In progress").last().check();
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
		await t.sees("No node or command matches");
		await t.shot("no-results");
		await t.dialog.getByRole("combobox").fill("guest");
		await t.page.keyboard.press("Enter");
		await t.count(t.node("Guest checkout"), 1, "found hidden node");
		await t.inView("Guest checkout");
		await t.shot("found");
	},

	async commands(t) {
		const find = t.page.locator(".pal input");
		/** Answers each question of a command: by typing, and Enter. */
		const run = async (...answers) => {
			await t.page.keyboard.press("Control+Shift+P");
			for (const a of answers) {
				await find.fill(a);
				await t.page.keyboard.press("Enter");
			}
			await t.gone(t.page.locator(".pal"), "the palette");
			await t.settle();
		};
		// In an empty workspace: levels, types and nodes without the mouse.
		await t.page.keyboard.press("Control+Shift+P");
		await t.shot("nothing-yet");
		await t.page.keyboard.press("Escape");
		await run("new level", "Product");
		await run("new level", "Part");
		await run("new type", "App");
		await t.sees("Type name", t.dialog);
		await t.page.keyboard.press("Control+k");
		await find.fill("new type");
		await t.page.keyboard.press("Enter");
		await find.fill("Module");
		await t.page.keyboard.press("Enter");
		await t.done();
		await run("put type on", "app", "product");
		await run("put type on", "module", "part");
		await run("add a property to type", "module", "Owner", "text");
		await run("new node of type", "app");
		await t.page.keyboard.type("Shop");
		await run(">node inside");
		await t.page.keyboard.type("Basket");
		await run("add a type to node", "module");
		await run("set owner", "Shop team");
		expect(
			(await t.panel.getByLabel("Owner").inputValue()) === "Shop team",
			"the value",
		);
		await run("rename node", "Cart");
		await t.count(t.node("Cart"), 1, "renamed node");
		await run("new relationship", "replaces");
		await t.sees("Read backwards", t.dialog);
		await t.done();
		await run("new node");
		await t.page.keyboard.type("Old cart");
		await run("link replaces", "cart");
		await t.sees("Old cart replaces Cart", t.panel);
		await run("turn link");
		await t.sees("Cart replaces Old cart", t.panel);
		await run("edit note", "since May");
		expect(
			(await t.page.getByLabel("Note").inputValue()) === "since May",
			"the note",
		);
		await run("change relationship of link", "relates");
		await t.sees("Cart relates to Old cart", t.panel);
		await run("delete link");
		await run("rename level", "part", "Component");
		await run("move level", "component", "top");
		await run("delete relationship", "replaces");
		await run("delete type", "module");
		await t.sees("Deleted the type", t.page.locator(".toast"));
		await run("undo");
		await t.sees("Component", t.page.locator(".canvas"));
		await t.shot("made-by-commands");

		// The list, and how it asks.
		await run("open sample");
		await t.node("Web shop").waitFor();
		await t.page.keyboard.press("Control+Shift+P");
		await t.shot("all");
		await find.fill(">link dep");
		await t.shot("found");
		await t.page.keyboard.press("Enter");
		await find.fill("mobile");
		await t.page.keyboard.press("Enter");
		await t.sees("Mobile app depends on …", t.dialog);
		await find.fill("p");
		await t.shot("other-end");
		await find.fill("");
		await t.page.keyboard.press("Backspace");
		expect((await find.inputValue()) === "mobile", "the answer before");
		await t.button("Back").click();
		await t.page.keyboard.press("Escape");
		await t.select("Payments API");
		await t.page.keyboard.press("Control+Shift+P");
		await t.shot("selected-node");
		await find.fill(">put node");
		await t.page.keyboard.press("Enter");
		await find.fill("pay with");
		await t.shot("before-choosing");
		await t.page.keyboard.press("Escape");
		await t.page.keyboard.press(">");
		await find.fill(">set sla");
		await t.page.keyboard.press("Enter");
		await find.fill("lots");
		await t.sees("Must be a number.", t.dialog);
		await t.shot("invalid");
		await t.page.keyboard.press("Enter");
		await t.sees("Must be a number.", t.dialog);
		await t.page.keyboard.press("Escape");
		// Ticking keeps the list open, and the map follows.
		await t.page.keyboard.press(">");
		await find.fill(">hide types");
		await t.page.keyboard.press("Enter");
		await t.dialog.getByRole("option", { name: "Service" }).click();
		await t.shot("ticks");
		await t.page.keyboard.press("Escape");
		await t.count(t.node("Payments API"), 0, "node of a hidden type");
		await run("clear filters");
		await t.count(t.node("Payments API"), 1, "node after clearing");
		await run("down to", "story");
		await t.count(t.node("Filters"), 1, "node of a lower level");
		await run("hide toolbar");
		await t.count(t.page.locator(".top"), 0, "toolbar");
		await run("show toolbar");
		await run("set status", "done");
		await t.count(
			t.page.locator(".foot").getByText("blocked"),
			0,
			"blocked nodes once Payments is done",
		);
	},

	async workspaces(t) {
		await t.sample();
		await t.select("Web shop");
		await t.menu();
		await t.shot("menu");
		await t.page.keyboard.press("Escape");
		await t.gone(t.page.locator(".ws-menu .menu"), "the menu after Esc");
		await t.sees("Web shop", t.panel);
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
		await t.open("Web shop");
		await t.select("Mobile app");
		await t.page.locator("#node-name").fill("Kept after reload");
		await t.page.waitForTimeout(600);
		await t.page.reload();
		await t.count(t.node("Kept after reload"), 1, "saved edit");
		await t.count(t.node("Checkout"), 1, "node still shown");
		await t.select("Checkout");
		await t.page.keyboard.press("o");
		await t.page.reload();
		await t.sees("Checkout", t.page.locator(".only"));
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
		Object.values(broken.workspace.types)[0].levelId = "nowhere";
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

	async upgrade(t) {
		const old = JSON.parse(readFileSync(OLD, "utf8"));
		await t.importJson(old.sample.file);
		await t.sees("from the previous version", t.dialog);
		await t.shot("suggested-levels");
		await t.done();
		await t.count(t.node("Web shop"), 1, "node");
		await t.sees("2 blocked", t.page.locator(".foot"));
		await t.shot("map");
		// One that was saved in this browser keeps a copy of how it was.
		await t.page.waitForTimeout(500);
		await t.page.evaluate(async (ws) => {
			const db = await new Promise((done) => {
				const open = indexedDB.open("dependency-tracker");
				open.onsuccess = () => done(open.result);
			});
			const store = db
				.transaction("workspaces", "readwrite")
				.objectStore("workspaces");
			const all = await new Promise((done) => {
				const get = store.getAll();
				get.onsuccess = () => done(get.result);
			});
			for (const w of all) store.put({ ...ws, id: w.id });
			await new Promise((done) => (store.transaction.oncomplete = done));
		}, old.sample.file.workspace);
		await t.page.reload();
		await t.sees("from the previous version", t.dialog);
		await t.done();
		await t.count(t.node("Web shop"), 1, "node after the upgrade");
		await t.menu();
		await t.shot("menu");
		const download = t.page.waitForEvent("download");
		await t.button("Export old copy").click();
		const copy = JSON.parse(
			readFileSync(await (await download).path(), "utf8"),
		);
		expect(copy.version === 2, "the copy to be as it was");
		await t.menu("Delete old copy…");
		await t.shot("delete-copy");
		await t.dialog.getByRole("button", { name: "Delete old copy" }).click();
		await t.sees("Deleted the old copy");
		await t.menu();
		await t.count(t.button("Export old copy"), 0, "copy left");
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
		await t.settle();
		// On a narrow screen another card is beside it.
		expect(
			["payments", "inventory"].includes(await focused()),
			"an arrow key to move focus",
		);
		await t.node("Web shop").focus();
		await t.page.keyboard.press("Enter");
		await t.sees("Web shop", t.panel);
		await t.node("Web shop").focus();
		await t.page.keyboard.press("Enter");
		await t.count(t.node("Checkout"), 1, "node opened with Enter");
		await t.page.keyboard.press("ArrowDown");
		await t.settle();
		expect((await focused()) === "checkout", "down to go inside");
		await t.page.keyboard.press("ArrowUp");
		await t.settle();
		expect((await focused()) === "web", "up to go to the home");
		await t.shot("focus-ring");
		await t.page.keyboard.press("c");
		await t.count(t.node("Checkout"), 0, "node after C");
		await t.page.keyboard.press("Escape");
		await t.gone(t.panel, "the panel after Esc");
		await t.page.keyboard.press("n");
		await t.page.keyboard.type("nlft?/");
		await t.count(t.node("nlft?/"), 1, "node named with shortcut keys");
		await t.page.keyboard.press("Tab");
		// Lines can be reached and opened too.
		await t.page.keyboard.press("Escape");
		await t.line("Payments API depends on Identity service").focus();
		await t.shot("focused-line");
		await t.page.keyboard.press("Enter");
		await t.sees("Identity service is Done", t.panel);
		await t.page.keyboard.press("t");
		await t.dialog.waitFor();
	},

	async crowded(t) {
		await t.importJson(bigWorkspace());
		await t.button("Import anyway").click();
		await t.sees("of 2,000", t.page.locator(".foot"));
		await t.shot("start");
		await t.open("Payments portfolio 1");
		await t.shot("open");
		await t.choose("Levels", "Service", "Down to here");
		await t.shot("many");
		await t.select("Payments portfolio 1");
		await t.shot("selected");
		await t.panel.locator(".progress-btn").click();
		await t.shot("progress");
		await t.select("Payments portfolio 1");
		await t.page.keyboard.press("o");
		await t.shot("only");
		await t.button("Back to the map").click();
		await t.filter("Levels");
		await t.button("Show all levels").click();
		await t.sees("2,000 nodes at once");
		expect(
			(await t.page.locator(".card").count()) === 0,
			"no nodes to be drawn before the answer",
		);
		await t.page.keyboard.press("Escape");
		await t.sees("0 of 2,000", t.page.locator(".foot"));
		await t.shot("asks");
		// The click lasts until all are drawn: seconds on a busy machine, as the app warns.
		await t.button("Show them anyway").click({ timeout: 15000 });
		await t.page.locator(".card").first().waitFor({ timeout: 10000 });
		await t.shot("everything");
		for (const menu of ["Types", "Relationships"]) {
			await t.filter(menu);
			await t.shot(menu.toLowerCase());
			await t.page.keyboard.press("Escape");
		}
		await t.model("Levels");
		await t.shot("model-levels");
		await t.dialog.getByRole("tab", { name: "Types" }).click();
		await t.shot("model-types");
		await t.dialog.getByRole("tab", { name: "Relationships" }).click();
		await t.shot("model-relationships");
	},

	async "awkward-content"(t) {
		await t.importJson(stressWorkspace());
		await t.shot("report");
		await t.button("Import anyway").click();
		await t.page.locator(".card").first().waitFor();
		await t.shot("start");
		const levels = await t.filter("Levels");
		await t.shot("levels-menu");
		await levels.getByText("Show all levels").click();
		await t.page.keyboard.press("Escape");
		await t.shot("all");
		await t.filter("View");
		await t.shot("views-menu");
		await t.page.keyboard.press("Escape");
		await t.filter("Relationships");
		await t.shot("relationships-menu");
		await t.page.keyboard.press("Escape");
		await t.goTo("Overlong");
		await t.shot("node-panel");
		await t.panel.locator(".progress-btn").click();
		await t.shot("progress");
		await t.goTo("Overlong");
		await t.panel
			.locator("section", { hasText: "Dependencies" })
			.locator(".list-btn")
			.first()
			.click();
		await t.shot("link-panel");
		await t.goTo("X");
		await t.panel
			.locator("section", { hasText: "Dependencies" })
			.locator(".list-btn")
			.first()
			.click();
		await t.sees("wait for each other", t.panel);
		await t.shot("circle");
		await t.goTo("Overlong");
		await t.page.locator(".selected .info").click();
		await t.shot("peek");
		await t.page.locator(".peek").getByLabel("Close").click();
		await t.page.keyboard.press("o");
		await t.shot("show-only");
		await t.button("Back to the map").click();
		await t.menu();
		await t.shot("menu");
		await t.page.keyboard.press("Escape");
		for (const tab of ["Levels", "Types", "Relationships"]) {
			await t.model(tab);
			if (tab === "Relationships")
				await t.dialog
					.getByRole("button", { name: "has to be" })
					.click();
			await t.shot(tab.toLowerCase());
			await t.page.keyboard.press("Escape");
			await t.gone(t.page.locator("dialog"), "the dialog after Esc");
		}
		await t.page.keyboard.press("Control+k");
		await t.dialog.getByRole("combobox").fill("long");
		await t.shot("search");
		await t.page.keyboard.press("Escape");
		await t.goTo("Overlong");
		await t.page.keyboard.press("Control+Shift+P");
		await t.shot("commands");
		await t.dialog.getByRole("combobox").fill(">link: dep");
		await t.page.keyboard.press("Enter");
		await t.shot("command-step");
		await t.page.keyboard.press("Escape");
		await t.page.keyboard.press("l");
		await t.shot("link-mode");
		await t.page.keyboard.press("Escape");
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
