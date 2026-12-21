import { render } from "preact";
import { loadFonts } from "./fonts";
import { init } from "./state/store";
import { App } from "./ui/App";

loadFonts();
const root = document.getElementById("app");
if (root) render(<App />, root);
void init();
