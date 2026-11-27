// exporter.js — gets a file out of the page.
//
// CRITICAL quirks (see references/patterns/exports.md):
// 1. <a download> and blob: links do nothing inside an artifact. The `downloads` capability is the only way
//    to hand the viewer a file, and it shows them a prompt first.
// 2. save() rejecting with code "declined" means the viewer said no. That is a normal outcome, not an error.
// 3. When downloads is not available, the same button copies the text instead. The button's label says
//    which one it will do, so the viewer is never surprised.
// 4. The clipboard can be blocked too. Fall back to a hidden textarea + execCommand, then say so plainly.
import { S, $, on, emit, say } from "./state.js";
import { caps, loadCap } from "./caps.js";
import { sortItems, tally } from "./model.js";
import { buildCsv, safeFilename } from "./csv.js";
import { nameOf } from "./people.js";

function build() {
  const counts = tally(S.votes);
  const rows = sortItems([...S.items.values()]).map((it) => [
    it.text, it.done ? "Done" : "Open", counts.get(it.id) || 0, it.by ? nameOf(it.by) : "", it.at ? new Date(it.at).toISOString() : "",
  ]);
  return { filename: safeFilename("shortlist"), text: buildCsv(["Item", "Status", "Votes", "Added by", "Added"], rows) };
}

function note(msg) { const n = $("export-msg"); if (n) n.textContent = msg; say(msg); }

async function copy(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); note("Copied as CSV."); return; }
    throw new Error("no clipboard");
  } catch (e) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.className = "sr";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      note(ok ? "Copied as CSV." : "Couldn't copy. Your browser blocked it.");
    } catch (e2) { note("Couldn't copy. Your browser blocked it."); }
  }
}

async function run() {
  const out = build();
  const dl = caps.downloads;
  if (!dl || !S.features.save) { await copy(out.text); return; }
  note("Saving…");
  try { await dl.save({ filename: out.filename, data: out.text }); note("Saved " + out.filename + "."); }
  catch (e) { note(e && e.code === "declined" ? "Save cancelled." : "Couldn't save. Use Copy instead."); }
}

function labels() {
  const has = !!S.features.save;
  $("export-btn").textContent = has ? "Save as CSV" : "Copy as CSV";
  $("copy-btn").hidden = !has;               // a separate Copy only when Save exists
}

export function initExporter() {
  $("export-btn").addEventListener("click", run);
  $("copy-btn").addEventListener("click", () => copy(build().text));
  on("features", labels);
  labels();
  loadCap("downloads").then((ns) => { S.features.save = !!(ns && typeof ns.save === "function"); emit("features"); });
}
