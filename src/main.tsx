import { render } from "preact";
import { init } from "./state/store";
import { App } from "./ui/App";

const root = document.getElementById("app");
if (root) render(<App />, root);
void init();
