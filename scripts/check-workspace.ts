/**
 * Checks a workspace JSON file before it is imported into the app.
 * Exits with 1 when it has errors; warnings alone pass.
 * The build also bundles this into one file that Node can run without the repo.
 */
import { readFile } from "node:fs/promises";
import { checkWorkspaceFile, reportText } from "../src/model/check";

const path = process.argv[2];
if (!path) {
	console.error("Give the path of a workspace JSON file.");
	process.exit(2);
}
let text: string;
try {
	text = await readFile(path, "utf8");
} catch {
	console.error(`Couldn’t read ${path}.`);
	process.exit(2);
}
const check = checkWorkspaceFile(text);
console.log(reportText(check));
process.exitCode = check.problems.some((p) => p.level === "error") ? 1 : 0;
