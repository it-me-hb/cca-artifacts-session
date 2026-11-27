// main.js — boot order. Each module owns its own DOM; this file owns none.
// The first statement sets window.__app_boot: index.html shows #bootfail if it is still unset after 4 s.
window.__app_boot = true;

import { initStudy } from "./study.js";
import { initMaker } from "./maker.js";
import { loadDecks } from "./decks.js";

initStudy();
initMaker();       // not awaited: the page works while Claude's capability loads
loadDecks();
