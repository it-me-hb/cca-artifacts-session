// presence.js — the only module that talks to `room`. Nothing here is saved and nothing here is authority.
//
// CRITICAL quirks (see references/patterns/presence.md):
// 1. room.peers() is synchronous; room.onPeers() delivers { peers, joined, left, updated }. Subscribe first,
//    then read peers() once, or the page shows "alone" until somebody moves.
// 2. A peer's `by` is null, so each page announces its own person id inside its presence.
// 3. Presence is small (4 KiB) and best effort. A failed send is ignored. Never store anything through it.
// 4. A connection drop shorter than 2 s is a blip. Only a longer one reaches the status chip.
// 5. Everything a peer sends goes through cleanPeer(), exactly like a stored doc.
import { S, on, emit } from "./state.js";
import { loadCap } from "./caps.js";
import { cleanPeer } from "./model.js";

let room = null;
let lastSent = "";

function announce() {
  if (!room) return;
  const patch = { uid: S.uid || null, editing: S.editing || null };   // a top-level null removes the field
  const key = JSON.stringify(patch);
  if (key === lastSent) return;                                       // never resend an unchanged value
  lastSent = key;
  try { const p = room.presence(patch); if (p && p.catch) p.catch(() => {}); } catch (e) { /* best effort */ }
}

function take(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    let p = null;
    try { p = cleanPeer(raw); } catch (e) { p = null; }
    if (p) out.push(p);
    if (out.length >= 60) break;
  }
  S.peers = out;
  emit("peers");
}

// One row per person (a person with two tabs open is still one person). This viewer comes first.
export function peopleHere() {
  const rows = new Map();
  for (const p of S.peers) {
    const me = p.isMe || (!!S.uid && p.uid === S.uid);
    const key = p.kind === "agent" ? "agent:" + p.peer : (p.uid || "peer:" + p.peer);
    const row = rows.get(key);
    if (!row) rows.set(key, { key, uid: p.uid, agent: p.kind === "agent", me, editing: me ? "" : p.editing });
    else { row.me = row.me || me; if (!row.me && p.editing) row.editing = p.editing; }
  }
  return [...rows.values()].sort((a, b) => (b.me - a.me) || (a.agent - b.agent));
}

// Who else is editing this item right now? Used for a hint only; it never blocks an edit.
export function editorOf(itemId) {
  for (const r of peopleHere()) if (!r.me && r.editing === itemId) return r;
  return null;
}

let connTimer = 0;
export async function initPresence() {
  room = await loadCap("room");
  if (!room) return;
  announce();
  on("ready", announce);        // the person id arrives with the store
  on("editing", announce);
  try {
    room.onPeers((change) => take(change && change.peers));
    take(room.peers());
  } catch (e) { /* no peers: the page works alone */ }
  try {
    room.onConnection((ok) => {
      clearTimeout(connTimer);
      if (ok) emit("conn", true); else connTimer = setTimeout(() => emit("conn", false), 2000);
    });
  } catch (e) { /* older hosts: no connection events */ }
}
