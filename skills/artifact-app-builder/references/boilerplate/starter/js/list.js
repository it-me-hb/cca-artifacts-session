// list.js — the list view. Owns #list, the add form and the bar above the list.
//
// CRITICAL rules for any view module (see references/patterns/rendering.md):
// 1. Render from S only, and never write to storage from render(). Writes happen in event handlers,
//    through the store's action functions.
// 2. Rows are keyed and reused. Rebuilding the list on every snapshot would drop keyboard focus, lose a
//    half-typed edit and make screen readers re-read everything.
// 3. If the focused row goes away (deleted, hidden, removed by someone else), focus moves to its
//    neighbour. Focus never falls back to <body>.
// 4. Every control has a stable id derived from the doc id, so tests and assistive tech can find it.
// 5. Ask the store's gates (canShare, canVote) before enabling a control. Never check a role by hand.
import { S, $, el, on, emit, toast, say } from "./state.js";
import { sortItems, tally, cleanText } from "./model.js";
import { addItem, patchItem, deleteItem, restoreItem, clearDone, toggleVote, setHideDone, canShare, canVote } from "./store.js";
import { nameOf } from "./people.js";
import { editorOf } from "./presence.js";
import { confirmDlg } from "./dialogs.js";

const rows = new Map();          // item id -> { li, box, text, edit, meta, vote, count, del }

function makeRow(id) {
  const r = {};
  r.box = el("input", { type: "checkbox", id: "it-" + id + "-done", class: "row-box", on: { change: () => patchItem(id, { done: r.box.checked }) } });
  r.text = el("button", { type: "button", id: "it-" + id + "-text", class: "row-text", on: { click: () => startEdit(id) } });
  r.edit = el("input", { type: "text", id: "it-" + id + "-edit", class: "row-edit", maxlength: "200", hidden: true, "aria-label": "Edit item", on: {
    keydown: (e) => {
      if (e.key === "Enter") { e.preventDefault(); endEdit(id, true, true); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endEdit(id, false, true); }
    },
    blur: () => { if (S.editing === id) endEdit(id, true, false); },
  } });
  r.meta = el("span", { id: "it-" + id + "-meta", class: "row-meta" });
  r.count = el("span", { class: "vote-n" });
  r.vote = el("button", { type: "button", id: "it-" + id + "-vote", class: "vote", "aria-pressed": "false", on: { click: () => toggleVote(id) } },
    [el("span", { class: "vote-star", "aria-hidden": "true", text: "★" }), r.count]);
  r.del = el("button", { type: "button", id: "it-" + id + "-del", class: "row-del", text: "×", on: { click: () => removeItem(id) } });
  r.li = el("li", { id: "it-" + id, class: "row" }, [r.box, el("div", { class: "row-main" }, [r.text, r.edit, r.meta]), r.vote, r.del]);
  return r;
}

function syncRow(r, it, votes, share, vote) {
  const editing = S.editing === it.id;
  r.li.dataset.done = it.done ? "1" : "0";
  if (r.box.checked !== it.done) r.box.checked = it.done;
  r.box.disabled = !share;
  r.box.setAttribute("aria-label", "Done: " + it.text);
  if (r.text.textContent !== it.text) r.text.textContent = it.text;      // textContent: item text is other people's input
  r.text.disabled = !share;
  r.text.hidden = editing;
  r.edit.hidden = !editing;
  const other = editorOf(it.id);
  const meta = (it.by ? "Added by " + nameOf(it.by) : "") + (other ? (it.by ? " · " : "") + (other.agent ? "An assistant" : nameOf(other.uid)) + " is editing" : "");
  if (r.meta.textContent !== meta) r.meta.textContent = meta;
  const mine = !!(S.uid && S.votes.get(S.uid) && S.votes.get(S.uid).picks[it.id]);
  r.vote.setAttribute("aria-pressed", mine ? "true" : "false");
  r.vote.setAttribute("aria-label", (mine ? "Remove your vote: " : "Vote: ") + it.text + ". " + votes + (votes === 1 ? " vote" : " votes"));
  r.vote.disabled = !vote;
  r.vote.hidden = !S.features.votes && !votes;
  r.count.textContent = String(votes);
  r.del.hidden = !share;
  r.del.setAttribute("aria-label", "Delete: " + it.text);
}

function visible() {
  return sortItems([...S.items.values()]).filter((it) => !(S.prefs.hideDone && it.done) || S.editing === it.id);
}

function render() {
  const list = $("list");
  const share = canShare(), vote = canVote();
  const counts = tally(S.votes);
  const items = visible();

  // Remember which row had focus, so it can move to a neighbour if that row goes away.
  const act = document.activeElement;
  const hadRow = act && act.closest ? act.closest("#list > li") : null;
  const hadIndex = hadRow ? Array.prototype.indexOf.call(list.children, hadRow) : -1;

  const keep = new Set();
  items.forEach((it, i) => {
    let r = rows.get(it.id);
    if (!r) { r = makeRow(it.id); rows.set(it.id, r); }
    syncRow(r, it, counts.get(it.id) || 0, share, vote);
    keep.add(it.id);
    if (list.children[i] !== r.li) list.insertBefore(r.li, list.children[i] || null);   // moving a node blurs it, so move only when needed
  });
  for (const [id, r] of rows) if (!keep.has(id)) { r.li.remove(); rows.delete(id); }

  if (hadRow && !hadRow.isConnected) {
    const next = list.children[Math.min(hadIndex, list.children.length - 1)];
    const target = next ? next.querySelector("input:not([disabled]):not([hidden]), button:not([disabled]):not([hidden])") : null;
    (target || $("add-input")).focus();
  }

  const all = [...S.items.values()];
  const doneN = all.filter((it) => it.done).length;
  $("loading").hidden = S.itemsReady;
  $("empty").hidden = !S.itemsReady || items.length > 0;
  $("empty").textContent = all.length ? "Everything here is done. Untick “Hide done” to see it." : (share ? "Nothing on the list yet. Add the first item above." : "Nothing on the list yet.");
  $("count").textContent = S.itemsReady ? (all.length - doneN) + " open · " + doneN + " done" : "";
  $("clear-done").hidden = !share || !doneN;
  $("hide-done").checked = !!S.prefs.hideDone;
  $("add-input").disabled = !share;
  $("add-btn").disabled = !share;
  $("readonly-note").hidden = share || S.mode === "boot";
  $("readonly-note").textContent = S.savingOff ? "Saving is switched off for this page, so the list can't be changed right now." : "You can view this list but not change it.";
}

/* ---------- inline edit ---------- */
function startEdit(id) {
  const it = S.items.get(id), r = rows.get(id);
  if (!it || !r || !canShare()) return;
  if (S.editing && S.editing !== id) endEdit(S.editing, true, false);
  S.editing = id; emit("editing");
  r.edit.value = it.text;
  render();
  r.edit.focus(); r.edit.select();
}

function endEdit(id, commit, refocus) {
  const r = rows.get(id);
  if (S.editing !== id) return;
  S.editing = null; emit("editing");
  if (commit && r) { const t = cleanText(r.edit.value); if (t) patchItem(id, { text: t }); }
  render();
  if (refocus && r && r.li.isConnected) r.text.focus();
}

/* ---------- actions ---------- */
function removeItem(id) {
  const it = S.items.get(id);
  if (!it) return;
  deleteItem(id);
  toast("Item deleted.", { label: "Undo", run: () => restoreItem(it) });
}

async function onClearDone() {
  const n = [...S.items.values()].filter((it) => it.done).length;
  if (!n) return;
  const ok = await confirmDlg({ title: "Clear finished items?", text: (n === 1 ? "1 finished item" : n + " finished items") + " will be deleted for everyone. This can't be undone.", yes: "Delete" });
  if (!ok) return;
  const gone = clearDone();
  say(gone === 1 ? "1 item deleted." : gone + " items deleted.");
  $("add-input").focus();
}

export function initList() {
  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("add-input");
    if (addItem(input.value)) input.value = "";
    input.focus();
  });
  $("hide-done").addEventListener("change", (e) => setHideDone(e.target.checked));
  $("clear-done").addEventListener("click", onClearDone);
  // A refused "add" gives the text back, so nothing the viewer typed is lost.
  on("draft:restore", (text) => { const input = $("add-input"); if (!input.value) input.value = text || ""; });
  for (const evt of ["items", "votes", "prefs", "access", "names", "peers", "ready"]) on(evt, render);
  render();
}
