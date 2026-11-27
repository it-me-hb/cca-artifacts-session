// state.js — app state, event bus and small helpers. Imports nothing, so every module may import it.
//
// RENAME WHEN YOU COPY: APP (log prefix + localStorage prefix) and the fields of S.
// KEEP: the bus, el(), toast(), rid(). Every other starter module depends on them.

export const APP = "flashcards";

export const CFG = {
  swipePx: 90,         // how far a drag must travel to count as a swipe
  coolDownMs: 45000,   // after rate_limited, wait this long before Make cards works again
  maxMade: 20,         // decks a viewer can keep from Make cards
};

export const S = {
  decks: [],               // [{ id, title, topic, cards: [{front, back}], made: bool }]
  deckId: "main",
  loaded: false,           // project/deck.json has been read (or failed)
  loadError: "",
  order: [],               // card indexes for this run, in play order
  pos: 0,                  // index into order
  flipped: false,
  got: new Set(),          // card indexes marked "got it" this run
  missed: new Set(),       // card indexes marked "again" this run
  canMake: false,          // Claude is available to make cards
};

/* ---------- bus ---------- */
const subs = new Map();
export function on(evt, fn) {
  if (!subs.has(evt)) subs.set(evt, new Set());
  subs.get(evt).add(fn);
  return () => subs.get(evt).delete(fn);
}
export function emit(evt, a, b) {
  const set = subs.get(evt);
  if (!set) return;
  for (const fn of Array.from(set)) {
    try { fn(a, b); } catch (e) { console.warn("[" + APP + "] listener for " + evt + " failed", e); }
  }
}

/* ---------- DOM ---------- */
export const $ = (id) => document.getElementById(id);

// el("button", {class:"x", id:"y", text:"Hi", on:{click}, data:{k:v}, ...attrs}, children)
// There is deliberately no "html" prop: viewer text only ever reaches the page through textContent.
export function el(tag, props, kids) {
  const n = document.createElement(tag);
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = String(v);
      else if (k === "on") { for (const e of Object.keys(v)) n.addEventListener(e, v[e]); }
      else if (k === "hidden") n.hidden = !!v;
      else if (k === "data") { for (const d of Object.keys(v)) n.dataset[d] = v[d]; }
      else if (v === true) n.setAttribute(k, "");
      else n.setAttribute(k, String(v));
    }
  }
  if (kids !== undefined && kids !== null) {
    for (const c of (Array.isArray(kids) ? kids : [kids])) {
      if (c === null || c === undefined || c === false) continue;   // replaceChildren(null) would print "null"
      n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
  }
  return n;
}
export function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

/* ---------- small helpers ---------- */
const ALPHA = "abcdefghijklmnopqrstuvwxyz0123456789";
export function rid(prefix) {
  let s = "";
  const a = new Uint8Array(10);
  (globalThis.crypto || { getRandomValues: (x) => { for (let i = 0; i < x.length; i++) x[i] = Math.random() * 256; } }).getRandomValues(a);
  for (const b of a) s += ALPHA[b % 36];
  return (prefix || "x") + Date.now().toString(36) + s;
}
export function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }

// Per-viewer conveniences only. Storage can throw or come back empty, so the page must work without it.
const LS = APP + ":";
export function lsGet(k, d) {
  try { const v = localStorage.getItem(LS + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
}
export function lsSet(k, v) {
  try { if (v === undefined || v === null) localStorage.removeItem(LS + k); else localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) { /* blocked */ }
}

/* ---------- toasts ---------- */
let toastSeq = 0;
export function toast(msg, action) {
  const host = $("toasts");
  if (!host) return;
  for (const t of host.children) if (t.dataset.msg === msg) return;   // never stack the same message
  const id = "toast-" + (++toastSeq);
  const row = el("div", { class: "toast", id, role: "status", data: { msg } }, [el("span", { text: msg })]);
  let timer = 0;
  const close = () => { clearTimeout(timer); row.remove(); };
  if (action && action.label) {
    row.appendChild(el("button", { type: "button", class: "toast-act", id: id + "-act", text: action.label, on: { click: () => { close(); action.run(); } } }));
  }
  row.appendChild(el("button", { type: "button", class: "toast-x", id: id + "-x", "aria-label": "Dismiss", text: "×", on: { click: close } }));
  host.appendChild(row);
  timer = setTimeout(close, action ? 9000 : 5000);
}

// Screen-reader announcement for changes that have no visible toast.
export function say(msg) { const n = $("live"); if (n) { n.textContent = ""; setTimeout(() => { n.textContent = msg; }, 30); } }
