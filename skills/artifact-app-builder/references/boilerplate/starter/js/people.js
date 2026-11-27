// people.js — turns person ids into display names. The only module that calls user.profiles().
//
// CRITICAL quirks (see references/patterns/people.md):
// 1. user.profiles(ids) returns a Record keyed by id, not an array. `name` is "" when it cannot be resolved,
//    so nameOf() always has a fallback and the page never prints an id.
// 2. Ask in one batch for everything on screen, and only when the set of ids changes. The token guard
//    drops a slow answer that a newer request has overtaken.
// 3. Names are other people's text. They reach the page through textContent only.
import { S, on, emit } from "./state.js";
import { caps, loadCap } from "./caps.js";
import { UID_RE } from "./model.js";

export function nameOf(uid) { return (uid && S.names.get(uid)) || "Someone"; }

export function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const a = Array.from(parts[0])[0] || "";
  const b = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] || "" : "";
  return (a + b).toUpperCase();
}

let lastKey = "";
let token = 0;
let timer = 0;

function idsOnScreen() {
  const ids = new Set();
  const add = (u) => { if (typeof u === "string" && UID_RE.test(u) && !S.names.has(u)) ids.add(u); };
  for (const it of S.items.values()) add(it.by);
  for (const u of S.votes.keys()) add(u);
  for (const p of S.peers) add(p.uid);
  return [...ids].sort().slice(0, 100);
}

async function resolve() {
  const user = caps.user;
  if (!user || typeof user.profiles !== "function") return;
  const ids = idsOnScreen();
  const key = ids.join("|");
  if (key === lastKey || !ids.length) return;
  lastKey = key;
  const mine = ++token;
  let ps = null;
  try { ps = await user.profiles(ids); } catch (e) { ps = null; }
  if (mine !== token || !ps || typeof ps !== "object") return;
  let changed = false;
  for (const id of ids) {
    const p = ps[id];
    const name = p && typeof p.name === "string" ? p.name.trim().slice(0, 80) : "";
    if (name && S.names.get(id) !== name) { S.names.set(id, name); changed = true; }
  }
  if (changed) emit("names");
}

function schedule() { clearTimeout(timer); timer = setTimeout(resolve, 60); }

export function initPeople() {
  loadCap("user").then(schedule);
  on("items", schedule);
  on("votes", schedule);
  on("peers", schedule);
}
