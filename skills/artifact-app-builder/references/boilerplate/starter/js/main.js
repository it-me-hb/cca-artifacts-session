// main.js — boot order and global keys. Each module owns its own DOM; this file owns none.
//
// CRITICAL quirks:
// 1. The first statement sets window.__app_boot. index.html shows #bootfail if it is still unset after 4 s,
//    which is how a module that failed to load (a missing file in the publish list) becomes visible.
// 2. Views start before the store, so they are already listening when the first events arrive.
// 3. initStore() goes last and nothing awaits it: the page is usable while capabilities load.
window.__app_boot = true;

import { on } from "./state.js";
import { initDialogs, dlgOpen, closeDlg } from "./dialogs.js";
import { initStore, setOnline } from "./store.js";
import { initPeople } from "./people.js";
import { initPresence } from "./presence.js";
import { initHeader } from "./header.js";
import { initList } from "./list.js";
import { initExporter } from "./exporter.js";

function onKey(e) {
  if (e.key === "Escape" && dlgOpen()) { e.preventDefault(); closeDlg(); }
}

function boot() {
  initDialogs();
  initHeader();
  initList();
  initExporter();
  document.addEventListener("keydown", onKey);
  on("conn", (ok) => setOnline(ok));
  window.addEventListener("online", () => setOnline(true));
  window.addEventListener("offline", () => setOnline(false));
  initPeople();
  initPresence();
  initStore();
}

boot();
