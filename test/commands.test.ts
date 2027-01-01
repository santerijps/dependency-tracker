import { describe, expect, test } from "bun:test";
import { type Item, match } from "../src/ui/commands";

const item = (title: string, words?: string): Item => ({
	id: title,
	title,
	words,
	run: () => undefined,
});
const items = [
	item("Link: depends on…", "connect create"),
	item("Link: needed by…", "connect create"),
	item("New node", "add create"),
	item("Rename node…"),
	item("Renew nodes"),
];
const titles = (q: string) => match(items, q).map((i) => i.title);

describe("commands", () => {
	test("all words must fit, in any order and in part", () => {
		expect(titles("link dep")).toEqual(["Link: depends on…"]);
		expect(titles("DEP link")).toEqual(["Link: depends on…"]);
		expect(titles("link zzz")).toEqual([]);
	});

	test("starts of titles and words come before the middle of them", () => {
		expect(titles("new")).toEqual(["New node", "Renew nodes"]);
		expect(titles("node n")[0]).toBe("New node");
	});

	test("other words find it too, and nothing typed finds all", () => {
		expect(titles("connect")).toHaveLength(2);
		expect(titles(" ")).toHaveLength(items.length);
	});
});
