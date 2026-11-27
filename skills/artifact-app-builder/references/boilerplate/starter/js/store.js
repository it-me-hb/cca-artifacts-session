// store.js — the only module that reads or writes storage.
// UI modules call the action functions at the bottom and listen on the bus; they never see `db`.
//
// CRITICAL quirks this file handles (see references/patterns/write-queue.md and db-subscriptions.md):
// 1. ONE write in flight per document. A second change to the same doc waits and is merged into one write.
// 2. Every change is applied to S first (optimistic), then queued. A failure is classified:
//      denied    -> revert, and switch off only the feature that was refused
//      busy      -> resource_exhausted is a RATE LIMIT: keep the change and offer Retry. Never revert it.
//      full      -> quota_exceeded: storage is full, revert
//      off       -> storage was switched off for this view: stop saving, revert
//      transient -> one silent retry after a short random delay, then keep the change and offer Retry
// 3. While a path is busy, remote values for it are stashed, not applied, so a snapshot cannot
//    overwrite what the viewer just did. The stash is applied once the path settles (reconcile).
// 4. A first snapshot can be `fromCache` (partial). Only a definitive snapshot may remove rows or
//    decide "the list is empty". A settle timeout covers hosts that never send a definitive one.
// 5. update() rejects when the doc does not exist, so a per-person doc needs set-vs-update, and the
//    page must not guess before it has seen a definitive snapshot ("still loading" refusal).
// 6. "May write shared docs" and "may write my own docs" are different questions. A view-level
//    visitor can still write data/users/<their id>/…, so the gates below are separate.

import { S, CFG, emit, rid, toast, lsGet, lsSet } from "./state.js";
import { loadCap } from "./caps.js";
import { cleanItem, itemDoc, cleanText, cleanVotes, votesDoc, cleanPrefs, prefsDoc, sampleDocs, PERSONAS } from "./model.js";

let db = null;
let canWrite = null;          // user.can("data.write"): true | false | null (unknown). It reports the ROOT rule only.

/* ======================================================================
   The write queue. Generic: copy it unchanged.
   entry = { op: "set"|"update"|"delete", body, kind, prev, ... }
   `kind` picks the revert and the feature scope; `prev` is the value to fall back to.
   ====================================================================== */
const want = new Map();       // path -> next entry to send
const inflight = new Set();   // paths with a write on the wire
const failed = new Map();     // path -> entry kept for Retry
const stash = new Map();      // path -> remote value skipped while the path was busy (null = deleted)
const remote = new Map();     // path -> last remote value applied (what a revert goes back to)
const timers = new Map();     // path -> debounce timer
const waiting = [];
let active = 0;
const MAX_ACTIVE = 6;

const busy = (path) => inflight.has(path) || want.has(path) || failed.has(path);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
function deepMerge(a, b) {
  const out = Object.assign({}, a);
  for (const k of Object.keys(b)) out[k] = isObj(b[k]) && isObj(out[k]) ? deepMerge(out[k], b[k]) : b[k];
  return out;
}

// delay: pass CFG.textDelay when saving while the viewer types, so a burst becomes one write per pause.
function push(path, entry, delay) {
  if (!db || S.savingOff) return;
  const base = want.get(path) || failed.get(path);
  failed.delete(path);
  if (base && entry.op === "update" && (base.op === "set" || base.op === "update")) {
    want.set(path, Object.assign({}, base, { body: deepMerge(base.body, entry.body), retried: false }));
  } else {
    want.set(path, entry);
  }
  if (delay) {
    if (!timers.has(path)) timers.set(path, setTimeout(() => { timers.delete(path); pump(path); }, delay));
  } else {
    if (timers.has(path)) { clearTimeout(timers.get(path)); timers.delete(path); }
    pump(path);
  }
  setStatus();
}

function pump(path) {
  if (inflight.has(path) || !want.has(path)) return;
  if (active >= MAX_ACTIVE) { if (!waiting.includes(path)) waiting.push(path); return; }
  const entry = want.get(path);
  want.delete(path); inflight.add(path); active++;
  let p;
  try {
    const ref = db.doc(path);
    p = entry.op === "delete" ? ref.delete() : entry.op === "update" ? ref.update(entry.body) : ref.set(entry.body);
  } catch (e) {
    p = Promise.reject({ code: "invalid_argument", message: String((e && e.message) || e) });
  }
  Promise.resolve(p).then(() => done(path, null, entry), (e) => done(path, e || {}, entry));
}

function done(path, err, entry) {
  inflight.delete(path); active--;
  if (err) {
    const next = want.get(path);
    if (next) {
      // A newer change is already queued. If the failed write was the create, fold the change into it.
      if (entry.op === "set" && next.op === "update") want.set(path, Object.assign({}, entry, { body: deepMerge(entry.body, next.body), retried: false }));
    } else {
      onWriteError(path, err, entry);
    }
  } else {
    onWriteOk(path, entry);
  }
  if (want.has(path)) { if (!timers.has(path)) pump(path); }
  else if (!failed.has(path)) setTimeout(() => reconcile(path), CFG.reconcileMs);
  while (waiting.length && active < MAX_ACTIVE) pump(waiting.shift());
  setStatus();
}

export function classify(code) {
  switch (code) {
    case "invalid_argument": case "transform_error": case "not_granted": return "denied";
    case "resource_exhausted": return "busy";
    case "quota_exceeded": return "full";
    case "revoked": case "capability_removed": case "capability_disabled": return "off";
    default: return "transient";          // "unavailable" and anything unknown
  }
}

function onWriteError(path, err, entry) {
  const cls = classify(err && err.code);
  if (cls === "transient" && !entry.retried) {
    entry.retried = true;
    inflight.add(path);                    // hold the path so nothing overtakes the retry
    setTimeout(() => {
      inflight.delete(path);
      if (!want.has(path)) want.set(path, entry);
      pump(path); setStatus();
    }, CFG.retryMin + Math.random() * (CFG.retryMax - CFG.retryMin));
    return;
  }
  if (cls === "transient") { failed.set(path, entry); toast("That change is not saved yet.", { label: "Retry", run: retryAll }); return; }
  if (cls === "busy") { failed.set(path, entry); toast("Too many changes at once. Give it a moment, then retry.", { label: "Retry", run: retryAll }); return; }
  if (cls === "full") { revert(path, entry); toast("This page's storage is full. Delete some items to make room."); return; }
  if (cls === "off") {
    S.savingOff = true; revert(path, entry);
    toast("Saving was switched off for this page. Your last change was not saved.");
    emit("access"); return;
  }
  // denied: switch off only what was refused
  if (entry.kind === "votes") { S.features.votes = false; revert(path, entry); toast("Voting isn't available to you on this page."); emit("access"); return; }
  if (entry.kind === "prefs") { S.features.priv = false; emit("access"); return; }   // the choice stays in this browser
  const gone = entry.kind === "item" && (stash.get(path) === null || (!stash.has(path) && !remote.has(path)));
  revert(path, entry);
  if (gone) { toast("Someone else deleted that item."); return; }
  if (canWrite === true && err.code !== "not_granted") { toast("That change was not accepted."); return; }
  S.readOnly = true;
  toast("You can view this list but not change it.");
  emit("access");
}

function onWriteOk(path, entry) {
  if (entry.kind === "votes") myVotesExist = true;
}

function reconcile(path) {
  if (S.savingOff || busy(path) || !stash.has(path)) return;
  const v = stash.get(path);
  stash.delete(path);
  applyRemote(path, v);
}

export function retryAll() {
  for (const [path, entry] of Array.from(failed)) {
    failed.delete(path);
    entry.retried = false;
    if (!want.has(path)) want.set(path, entry);
    pump(path);
  }
  setStatus();
}

/* ---------- status chip: one word, in priority order ---------- */
let lastStatus = "";
function setStatus() {
  let st;
  if (S.mode === "boot") st = "boot";
  else if (S.mode === "local") st = "preview";
  else if (S.savingOff) st = "off";
  else if (failed.size) st = "failed";
  else if (inflight.size || want.size) st = "saving";
  else if (!S.online) st = "offline";
  else if (S.readOnly) st = "readonly";
  else st = "saved";
  if (st !== lastStatus) { lastStatus = st; emit("status", st); }
}
export function setOnline(v) { S.online = !!v; setStatus(); }

/* ======================================================================
   App-specific from here: what a path means, how to revert it, what to subscribe to.
   ====================================================================== */
let itemsDefinitive = false;
let votesDefinitive = false;
let myVotesExist = false;
const prefsPath = () => "data/users/" + S.uid + "/prefs";

// Put a remote (or fallen-back-to) value into S. v === null means "no such doc".
function applyRemote(path, v) {
  const seg = path.split("/");
  if (v === null) remote.delete(path); else remote.set(path, v);
  if (seg[0] === "items") {
    const cur = S.items.get(seg[1]);
    if (v === null) { if (cur) { S.items.delete(seg[1]); if (S.editing === seg[1]) S.editing = null; emit("items"); } }
    else if (!cur || JSON.stringify(cur) !== JSON.stringify(v)) { S.items.set(seg[1], v); emit("items"); }
  } else if (seg[0] === "votes") {
    if (v === null) S.votes.delete(seg[1]); else S.votes.set(seg[1], v);
    emit("votes");
  } else if (path === prefsPath()) {
    S.prefs = v || cleanPrefs(null);
    lsSet("prefs", S.prefs);
    emit("prefs");
  }
}

function revert(path, entry) {
  const back = stash.has(path) ? stash.get(path) : remote.has(path) ? remote.get(path) : (entry.prev === undefined ? null : entry.prev);
  stash.delete(path);
  applyRemote(path, back);
  if (entry.kind === "item-new" && back === null) emit("draft:restore", entry.body.text);   // give the text back to the input
}

function subError(e) {
  const cls = classify(e && e.code);
  if (cls === "off" || cls === "denied") { S.savingOff = true; toast("Live updates stopped for this page. Reload to reconnect."); emit("access"); }
  else if (cls === "busy") toast("Too many live views are open. Close a tab, then reload.");
  else toast("Lost the live connection. Reload to reconnect.");
  setStatus();
}

// A shared collection. The shape to copy for any collection the page shows as a list.
function subItems() {
  db.collection("items").onSnapshot((snap) => {
    const definitive = !(snap.metadata && snap.metadata.fromCache);
    const seen = new Set();
    let changed = false;
    for (const d of snap.docs) {
      const it = cleanItem(d.id, d.data());
      if (!it) continue;
      seen.add(it.id);
      const path = "items/" + it.id;
      if (busy(path)) {
        // Our own unconfirmed write echoes back with hasPendingWrites. It is not a saved state, so never stash it.
        if (!(d.metadata && d.metadata.hasPendingWrites)) stash.set(path, it);
        continue;
      }
      stash.delete(path); remote.set(path, it);
      const cur = S.items.get(it.id);
      if (!cur || JSON.stringify(cur) !== JSON.stringify(it)) { S.items.set(it.id, it); changed = true; }
    }
    if (definitive) {
      for (const id of Array.from(S.items.keys())) {
        if (seen.has(id)) continue;
        const path = "items/" + id;
        if (busy(path)) { stash.set(path, null); continue; }
        S.items.delete(id); remote.delete(path); stash.delete(path); changed = true;
        if (S.editing === id) S.editing = null;
      }
      if (!itemsDefinitive) { itemsDefinitive = true; S.itemsReady = true; changed = true; }
    }
    if (changed) emit("items");
  }, subError);
  // Never decide "empty" off a cached first answer, but do not wait forever for a definitive one either.
  setTimeout(() => { if (!S.itemsReady) { S.itemsReady = true; emit("items"); } }, CFG.settleMs);
}

// One doc per person under a {self} rule. A failure here switches off voting, not the page.
function subVotes() {
  db.collection("votes").onSnapshot((snap) => {
    const definitive = !(snap.metadata && snap.metadata.fromCache);
    const seen = new Set();
    for (const d of snap.docs) {
      const v = cleanVotes(d.id, d.data());
      if (!v) continue;
      seen.add(d.id);
      const path = "votes/" + d.id;
      if (d.id === S.uid) {
        myVotesExist = true;
        if (busy(path)) { if (!(d.metadata && d.metadata.hasPendingWrites)) stash.set(path, v); continue; }
      }
      stash.delete(path); remote.set(path, v); S.votes.set(d.id, v);
    }
    if (definitive) {
      for (const id of Array.from(S.votes.keys())) {
        if (seen.has(id) || (id === S.uid && busy("votes/" + id))) continue;
        S.votes.delete(id); remote.delete("votes/" + id);
      }
      votesDefinitive = true;
    }
    emit("votes");
  }, (e) => { S.features.votes = false; emit("access"); if (classify(e && e.code) === "off") subError(e); });
}

// The viewer's private subtree. data/users/<id> is a COLLECTION; data/users/<id>/prefs is a doc.
function subPrivate() {
  db.collection("data/users/" + S.uid).onSnapshot((snap) => {
    for (const d of snap.docs) {
      if (d.id !== "prefs") continue;
      const path = prefsPath();
      const p = cleanPrefs(d.data());
      if (busy(path)) { if (!(d.metadata && d.metadata.hasPendingWrites)) stash.set(path, p); }
      else { stash.delete(path); if (JSON.stringify(p) !== JSON.stringify(S.prefs)) applyRemote(path, p); else remote.set(path, p); }
    }
  }, () => { S.features.priv = false; emit("access"); });
}

/* ---------- gates: ask these before showing or enabling a control ---------- */
export function canShare() { return !S.readOnly && !S.savingOff && (S.mode === "local" || !!db); }
export function canVote() { return canShare() && !!S.uid && S.features.votes; }

/* ---------- actions ---------- */
export function addItem(raw) {
  const text = cleanText(raw);
  if (!text || !canShare()) return null;
  if (S.items.size >= CFG.maxItems) { toast("This list is full. Clear some finished items first."); return null; }
  let top = 0;
  for (const it of S.items.values()) top = Math.max(top, it.order);
  const it = { id: rid("i"), text, done: false, order: top + 1000, by: S.uid || "", at: Date.now() };
  S.items.set(it.id, it); emit("items");
  push("items/" + it.id, { op: "set", body: itemDoc(it), kind: "item-new" });
  return it.id;
}

export function patchItem(id, delta, delay) {
  const prev = S.items.get(id);
  if (!prev || !canShare()) return;
  const body = {};
  if (typeof delta.done === "boolean" && delta.done !== prev.done) body.done = delta.done;
  if (typeof delta.text === "string") { const t = cleanText(delta.text); if (t && t !== prev.text) body.text = t; }
  if (!Object.keys(body).length) return;
  S.items.set(id, Object.assign({}, prev, body)); emit("items");
  push("items/" + id, { op: "update", body, kind: "item", prev }, delay);
}

export function deleteItem(id) {
  const prev = S.items.get(id);
  if (!prev || !canShare()) return;
  S.items.delete(id);
  if (S.editing === id) S.editing = null;
  emit("items");
  push("items/" + id, { op: "delete", kind: "item-del", prev });
}

// Undo for a delete: put the same doc back under the same id.
export function restoreItem(it) {
  if (!it || S.items.has(it.id) || !canShare()) return;
  S.items.set(it.id, it); emit("items");
  push("items/" + it.id, { op: "set", body: itemDoc(it), kind: "item-restore" });
}

export function clearDone() {
  let n = 0;
  for (const it of Array.from(S.items.values())) if (it.done) { deleteItem(it.id); n++; }
  return n;
}

export function toggleVote(itemId) {
  if (!canVote()) return;
  if (db && !myVotesExist && !votesDefinitive) { toast("Votes are still loading. Try again in a moment."); return; }
  const prev = S.votes.get(S.uid) || { picks: {} };
  const next = clone(prev);
  const on = !next.picks[itemId];
  if (on) next.picks[itemId] = true; else delete next.picks[itemId];
  S.votes.set(S.uid, next); emit("votes");
  const path = "votes/" + S.uid;
  if (myVotesExist) push(path, { op: "update", body: { picks: { [itemId]: on } }, kind: "votes", prev });
  else push(path, { op: "set", body: votesDoc(next), kind: "votes", prev });
}

export function setHideDone(v) {
  const prev = S.prefs;
  S.prefs = { hideDone: !!v };
  lsSet("prefs", S.prefs);                 // a convenience copy; the private doc is what follows the viewer around
  emit("prefs");
  if (db && S.uid && S.features.priv) push(prefsPath(), { op: "set", body: prefsDoc(S.prefs), kind: "prefs", prev });
}

/* ---------- start-up ---------- */
// No storage in this view (a local file, a preview, a signed-out visitor): show sample content, keep changes in memory.
function startLocal() {
  S.mode = "local";
  if (!S.uid) { S.uid = "local-you"; S.meName = "You"; }
  S.names.set(S.uid, S.meName || "You");
  for (const key of Object.keys(PERSONAS)) S.names.set("p-" + key, PERSONAS[key]);
  for (const d of sampleDocs(Date.now(), (key) => "p-" + key)) {
    if (d.collection === "items") { const it = cleanItem(d.id, d.data); if (it) S.items.set(it.id, it); }
    else if (d.collection === "votes") { const v = cleanVotes(d.id, d.data); if (v) S.votes.set(d.id, v); }
  }
  S.itemsReady = true;
  emit("items"); emit("votes"); emit("prefs"); emit("access");
  setStatus();
}

export async function initStore() {
  S.prefs = cleanPrefs(lsGet("prefs", null));
  const [d, user] = await Promise.all([loadCap("db"), loadCap("user")]);
  if (user) {
    try { S.uid = (await user.id()) || null; } catch (e) { S.uid = null; }
    try { const me = await user.me(); if (me && typeof me.name === "string") S.meName = me.name.slice(0, 80); } catch (e) { /* no profile */ }
    try { canWrite = await user.can("data.write"); } catch (e) { canWrite = null; }
    if (S.uid && S.meName) S.names.set(S.uid, S.meName);
  }
  if (!d) { startLocal(); emit("ready"); return; }
  db = d; S.mode = "live";
  if (canWrite === false) S.readOnly = true;
  if (!S.uid) { S.features.votes = false; S.features.priv = false; }
  setStatus(); emit("access"); emit("prefs");
  subItems(); subVotes();
  if (S.uid) subPrivate();
  emit("ready");
}
