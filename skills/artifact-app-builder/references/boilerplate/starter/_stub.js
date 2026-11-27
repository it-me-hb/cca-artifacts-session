// _stub.js — a fake claude.ai host for local testing only. NEVER publish it (scripts/mkfiles.py leaves it out).
// test_app.py builds test.html, which loads this file before js/main.js.
//
// It imitates the runtime contract closely enough to test the page's logic:
//   - access rules from capabilities.json, including {self} and the private data/users/<id>/ subtree
//   - update() rejecting when the doc does not exist; set() replacing; nested objects merging
//   - a cached, partial first snapshot (?fromcache) followed by the definitive one
//   - metadata {fromCache, hasPendingWrites} on the snapshot AND on each doc in it
//   - a synchronous room.peers(), onPeers({peers, joined, left, updated}), `by: null` on peers
//   - user.profiles() returning a Record keyed by id, name "" when it cannot be resolved
//   - sample() streaming with scripted errors, and downloads.save() with a scripted failure
// It proves the page's logic. It does not prove the real host: see references/patterns/host-verification.md.
//
// URL switches: ?uid= ?level=view|interact|admin|owner ?ch=<sync channel> ?latency= ?fromcache ?join ?empty
//               ?prefs (a returning viewer) ?nodb ?noroom ?nouser ?nosample ?nodownloads ?cannull
//
// WHEN YOU COPY THE STARTER: only seed() below knows your data. Everything else is generic.
import { sampleDocs, PERSONAS } from "./js/model.js";

const q = new URLSearchParams(location.search);
const UID = q.get("uid") || "u_ana";
const LEVELS = ["view", "interact", "admin", "owner"];
const LEVEL = LEVELS.includes(q.get("level")) ? q.get("level") : "interact";
const rank = (l) => LEVELS.indexOf(l);
const CH = q.get("ch") || "bc";
let latency = Number(q.get("latency") || 25);
const FROMCACHE = q.has("fromcache");
const PEER = "peer_" + Math.random().toString(36).slice(2, 10);
const PROFILES = { u_ana: "Ana Ruiz", u_ben: "Ben Okafor", u_chi: "Chiara Longo", u_dev: "Dev Patel", u_mir: "Mirela Popa" };

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const err = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let DECL = { db: { rules: [] }, room: {} };
try { DECL = await (await fetch("capabilities.json", { cache: "no-store" })).json(); } catch (e) {}
const RULES = ((DECL.db && DECL.db.rules) || []).map((r) => ({ seg: r.path.split("/"), read: r.read, write: r.write }));
const TOPICS = (DECL.room && DECL.room.topics) || {};

const SEG_RE = /^[A-Za-z0-9_.~:@+-]{1,128}$/;
function checkPath(path, wantDoc) {
  const seg = String(path).split("/");
  if (!seg.every((s) => SEG_RE.test(s))) throw err("invalid_argument", "bad path segment: " + path);
  if ((seg.length % 2 === 0) !== wantDoc) throw err("invalid_argument", (wantDoc ? "not a doc path: " : "not a collection path: ") + path);
  return seg;
}
function allowed(path, op) {
  const seg = path.split("/");
  if (seg[0] === "data" && seg[1] === "users") return !!UID && seg[2] === UID;
  let need = op === "read" ? "view" : "interact", best = -1;
  for (const r of RULES) {
    if (r[op] === undefined || r.seg.length > seg.length || r.seg.length <= best) continue;
    if (!r.seg.every((s, i) => (s === "{self}" ? seg[i] === UID : s === seg[i]))) continue;
    best = r.seg.length; need = r[op];
  }
  return rank(LEVEL) >= rank(need);
}

// ---------- "server" state ----------
const docs = new Map();            // path -> body
const listeners = new Set();       // {kind, path, query, next, error, last, first}
const counts = { set: 0, update: 0, delete: 0, get: 0 };
const log = [];
let fails = [];                    // [{code, prefix, left, op}]
const bc = new BroadcastChannel("app-stub-" + CH);

function merge(into, patch) {
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v) && into[k] && typeof into[k] === "object" && !Array.isArray(into[k])) merge(into[k], v);
    else into[k] = clone(v);
  }
  return into;
}
const meta = (pending, cached) => ({ fromCache: !!cached, hasPendingWrites: !!pending });
function docSnap(path, pending, cached, forceMissing) {
  const ok = !forceMissing && docs.has(path) && allowed(path, "read");
  const body = ok ? clone(docs.get(path)) : undefined;
  return { id: path.split("/").pop(), exists: ok, data: () => clone(body), metadata: meta(pending, cached) };
}
function runQuery(colPath, query) {
  const depth = colPath.split("/").length + 1;
  let rows = [];
  for (const [p, body] of docs) {
    if (!p.startsWith(colPath + "/") || p.split("/").length !== depth || !allowed(p, "read")) continue;
    rows.push({ id: p.split("/").pop(), body });
  }
  for (const w of query.where) {
    rows = rows.filter((r) => {
      const v = r.body[w.f];
      if (v === undefined) return false;
      return w.op === "<" ? v < w.v : w.op === "<=" ? v <= w.v : w.op === ">" ? v > w.v : w.op === ">=" ? v >= w.v : w.op === "==" ? v === w.v : w.op === "!=" ? v !== w.v : false;
    });
  }
  if (query.order) {
    const { f, dir } = query.order;
    rows = rows.filter((r) => r.body[f] !== undefined);
    rows.sort((a, b) => (a.body[f] < b.body[f] ? -1 : a.body[f] > b.body[f] ? 1 : a.id < b.id ? -1 : 1) * (dir === "desc" ? -1 : 1));
  } else rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  if (query.limit) rows = rows.slice(0, query.limit);
  return rows;
}
function colSnap(l, pending, cached, cap) {
  let rows = runQuery(l.path, l.query);
  if (cap !== undefined) rows = rows.slice(0, cap);
  const now = new Map(rows.map((r) => [r.id, JSON.stringify(r.body)]));
  const changes = [];
  const mk = (id, body) => ({ id, exists: true, data: () => clone(body), metadata: meta(pending, cached) });
  for (const r of rows) {
    if (!l.last.has(r.id)) changes.push({ type: "added", doc: mk(r.id, r.body) });
    else if (l.last.get(r.id) !== now.get(r.id)) changes.push({ type: "modified", doc: mk(r.id, r.body) });
  }
  for (const [id, json] of l.last) if (!now.has(id)) changes.push({ type: "removed", doc: mk(id, JSON.parse(json)) });
  l.last = now;
  const list = rows.map((r) => mk(r.id, r.body));
  return { docs: list, size: list.length, empty: !list.length, docChanges: () => changes, metadata: meta(pending, cached), _n: changes.length };
}
function fire(l, pending) {
  if (l.dead) return;
  if (l.kind === "doc") { l.next(docSnap(l.path, pending, false)); return; }
  const s = colSnap(l, pending, false);
  if (s._n || l.first) { l.first = false; l.next(s); }
}
function notify(path, pending) {
  const parent = path.split("/").slice(0, -1).join("/");
  setTimeout(() => {
    for (const l of [...listeners]) {
      if ((l.kind === "doc" && l.path === path) || (l.kind === "col" && l.path === parent)) { try { fire(l, pending); } catch (e) { console.error(e); } }
    }
  }, 0);
}
function subscribe(l) {
  l.last = new Map(); l.first = true; listeners.add(l);
  if (FROMCACHE) {
    // a partial, cached first answer: the doc looks absent / the collection shows one row
    setTimeout(() => { if (l.dead) return; if (l.kind === "doc") l.next(docSnap(l.path, false, true, true)); else { l.next(colSnap(l, false, true, 1)); } }, 8);
    setTimeout(() => { l.first = true; fire(l, false); }, 450);
  } else setTimeout(() => fire(l, false), 8);
  return () => { l.dead = true; listeners.delete(l); };
}
async function write(op, path, body) {
  counts[op]++; log.push({ op, path, body: clone(body), at: Date.now() });
  if (op !== "delete") {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw err("invalid_argument", "body must be an object");
    if (JSON.stringify(body).length > 256 * 1024) throw err("invalid_argument", "doc too large");
  }
  const f = fails.find((x) => path.startsWith(x.prefix) && (!x.op || x.op === op) && x.left > 0);
  if (f) { f.left--; await wait(latency); throw err(f.code, "injected " + f.code); }
  if (!allowed(path, "write")) { await wait(latency); throw err("invalid_argument", "no such document (or no access)"); }
  if (op === "update" && !docs.has(path)) { await wait(latency); throw err("invalid_argument", "no such document (or no access)"); }
  await wait(latency);                         // the write lands AFTER the delay, so "in flight" is observable
  if (op === "delete") docs.delete(path);
  else if (op === "update") docs.set(path, merge(clone(docs.get(path)), body));
  else docs.set(path, clone(body));
  notify(path, false);
  bc.postMessage({ t: "write", op, path, body: docs.has(path) ? clone(docs.get(path)) : null });
}

function makeQuery(path, query) {
  const self = {
    path,
    where: (f, op, v) => makeQuery(path, { ...query, where: [...query.where, { f, op, v }] }),
    orderBy: (f, dir) => makeQuery(path, { ...query, order: { f, dir: dir === "desc" ? "desc" : "asc" } }),
    limit: (n) => makeQuery(path, { ...query, limit: Math.max(1, Number(n) || 1) }),
    get: async () => { counts.get++; await wait(latency); return colSnap({ path, query, last: new Map() }, false, false); },
    onSnapshot: (next, error) => subscribe({ kind: "col", path, query, next, error: error || (() => {}) }),
  };
  return self;
}
function docRef(path) {
  checkPath(path, true);
  return {
    id: path.split("/").pop(), path,
    get: async () => { counts.get++; await wait(latency); return docSnap(path, false, false); },
    set: (body) => write("set", path, body),
    update: (body) => write("update", path, body),
    delete: () => write("delete", path),
    onSnapshot: (next, error) => subscribe({ kind: "doc", path, query: null, next, error: error || (() => {}) }),
    collection: (name) => colRef(path + "/" + name),
  };
}
function colRef(path) {
  checkPath(path, false);
  const base = makeQuery(path, { where: [], order: null, limit: 0 });
  return Object.assign(base, { doc: (id) => docRef(path + "/" + id) });
}
const db = Object.freeze({ doc: docRef, collection: colRef });

// ---------- room ----------
const peers = new Map();           // peer -> {peer, kind, uid?, presence, mine, updatedAt}
peers.set(PEER, { peer: PEER, kind: "viewer", presence: {}, mine: true, updatedAt: Date.now() });
const peerFns = new Set(); const topicFns = new Map(); const connFns = new Set();
let connected = true;
const peerList = () => [...peers.values()].map((p) => Object.freeze({
  peer: p.peer, by: null, kind: p.kind, isMe: !!p.mine || !!p.isMe, sameTab: !!p.mine, presence: Object.freeze(clone(p.presence)), updatedAt: p.updatedAt,
}));
function peersChanged(joined, left, updated) {
  setTimeout(() => { const ev = { peers: peerList(), joined: joined || [], left: left || [], updated: updated || [] }; for (const fn of [...peerFns]) { try { fn(ev); } catch (e) { console.error(e); } } }, 0);
}
const room = Object.freeze({
  presence: async (patch) => {
    const me = peers.get(PEER); const next = clone(me.presence);
    for (const k of Object.keys(patch || {})) { if (patch[k] === null) delete next[k]; else next[k] = clone(patch[k]); }
    if (new TextEncoder().encode(JSON.stringify(next)).length > 4096) throw err("invalid_argument", "presence over 4 KiB");
    me.presence = next; me.updatedAt = Date.now();
    bc.postMessage({ t: "presence", peer: PEER, uid: UID, presence: next });
    peersChanged([], [], [PEER]);
  },
  peers: () => peerList(),         // synchronous, like the host
  onPeers: (fn) => { peerFns.add(fn); setTimeout(() => { try { fn({ peers: peerList(), joined: peerList().map((p) => p.peer), left: [], updated: [] }); } catch (e) {} }, 5); return () => peerFns.delete(fn); },
  emit: async (topic, data) => { if (rank(LEVEL) < rank(TOPICS[topic] || "admin")) throw err("not_granted"); bc.postMessage({ t: "emit", topic, data, peer: PEER }); },
  on: (topic, fn) => { if (!topicFns.has(topic)) topicFns.set(topic, new Set()); topicFns.get(topic).add(fn); return () => topicFns.get(topic).delete(fn); },
  connected: () => connected,
  onConnection: (fn) => { connFns.add(fn); return () => connFns.delete(fn); },
});

// ---------- user ----------
const profileOf = (id) => ({ id, name: PROFILES[id] || "", avatarUrl: null, color: null });
const user = Object.freeze({
  me: async () => ({ ...profileOf(UID), name: PROFILES[UID] || "Test Viewer", isOwner: LEVEL === "owner", canEdit: rank(LEVEL) >= rank("admin") }),
  id: async () => UID,
  isOwner: () => LEVEL === "owner",
  canEdit: () => rank(LEVEL) >= rank("admin"),
  can: (what) => (q.has("cannull") ? null : what === "data.write" ? rank(LEVEL) >= rank("interact") : false),
  profiles: async (ids) => { await wait(5); const out = {}; for (const id of ids || []) out[id] = profileOf(id); return out; },   // a Record keyed by id
  search: async (text) => { await wait(5); const n = String(text || "").toLowerCase(); return Object.keys(PROFILES).filter((id) => PROFILES[id].toLowerCase().includes(n)).map(profileOf); },
});

// ---------- sample ----------
const sampleCalls = []; let sampleScript = null; let sampleText = "This is a scripted reply from the test stub.";
let sampleChunkMs = 30;
async function sample(input, opts) {
  opts = opts || {};
  sampleCalls.push({ input, hasCache: "cache" in opts, cache: opts.cache, modelTier: opts.modelTier, hasTools: !!opts.tools });
  const script = sampleScript; sampleScript = null;
  const aborted = () => opts.signal && opts.signal.aborted;
  await wait(sampleChunkMs);
  if (aborted()) throw err("cancelled");
  if (script && !script.partial) throw err(script.code);
  const full = script ? script.partial : sampleText;
  const words = full.split(" "); let text = "";
  for (let i = 0; i < words.length; i++) {
    const delta = (i ? " " : "") + words[i]; text += delta;
    if (opts.onText) opts.onText({ text, delta });
    await wait(sampleChunkMs);
    if (aborted()) throw err("cancelled", "cancelled", { text });
  }
  if (script) throw err(script.code, script.code, { text });
  return { text, truncated: false };
}
sample.json = async () => { throw err("bad_request", "not used by this app"); };
sample.limits = async () => ({ images: false });

// ---------- downloads ----------
const dl = { mode: "ok", calls: [] };
const downloads = Object.freeze({
  save: async (req) => { dl.calls.push({ filename: req.filename, data: typeof req.data === "string" ? req.data : "[binary]" }); await wait(10); if (dl.mode !== "ok") throw err(dl.mode); return { status: "saved" }; },
});

// ---------- cross-page sync ----------
bc.onmessage = (ev) => {
  const m = ev.data || {};
  if (m.t === "hello") { bc.postMessage({ t: "dump", to: m.from, docs: [...docs] }); const me = peers.get(PEER); bc.postMessage({ t: "presence", peer: PEER, uid: UID, presence: me.presence }); }
  else if (m.t === "dump" && m.to === PEER && window.__stub_wantdump) { window.__stub_wantdump(m.docs); }
  else if (m.t === "write") { if (m.body === null) docs.delete(m.path); else docs.set(m.path, m.body); notify(m.path, false); }
  else if (m.t === "presence") { const isNew = !peers.has(m.peer); peers.set(m.peer, { peer: m.peer, kind: "viewer", presence: m.presence, isMe: m.uid === UID, updatedAt: Date.now() }); peersChanged(isNew ? [m.peer] : [], [], isNew ? [] : [m.peer]); }
  else if (m.t === "leave") { if (peers.delete(m.peer)) peersChanged([], [m.peer]); }
  else if (m.t === "emit") { for (const fn of topicFns.get(m.topic) || []) { try { fn({ data: m.data, peer: m.peer, by: null }); } catch (e) {} } }
};
addEventListener("pagehide", () => bc.postMessage({ t: "leave", peer: PEER }));

function seed() {
  for (const d of sampleDocs(Date.now(), (key) => "u_" + key)) docs.set(d.collection + "/" + d.id, clone(d.data));
  // ?prefs: this viewer has been here before, so their private doc already exists.
  if (q.has("prefs")) docs.set("data/users/" + UID + "/prefs", { hideDone: true });
}
if (q.has("join")) {
  const got = await new Promise((res) => { window.__stub_wantdump = res; bc.postMessage({ t: "hello", from: PEER }); setTimeout(() => res(null), 1000); });
  window.__stub_wantdump = null;
  if (got) for (const [p, b] of got) docs.set(p, b); else if (!q.has("empty")) seed();
} else if (!q.has("empty")) seed();

// ---------- test hooks ----------
window.__stub = {
  uid: UID, level: LEVEL, peer: PEER, counts, log, downloads: dl, sampleCalls, personas: PERSONAS,
  raw: (path) => clone(docs.get(path)),
  paths: (prefix) => [...docs.keys()].filter((p) => p.startsWith(prefix || "")).sort(),
  setLatency: (ms) => { latency = ms; },
  failNext: (code, prefix, times, op) => { fails.push({ code, prefix: prefix || "", left: times || 1, op: op || "" }); },
  clearFails: () => { fails = []; },
  remoteSet: (path, body) => { docs.set(path, clone(body)); notify(path, false); },
  remoteMerge: (path, body) => { docs.set(path, merge(clone(docs.get(path) || {}), body)); notify(path, false); },
  remoteDelete: (path) => { docs.delete(path); notify(path, false); },
  failSubs: (code) => { for (const l of [...listeners]) { try { l.error(err(code)); } catch (e) {} } },
  addPeer: (peer, presence, kind) => { peers.set(peer, { peer, kind: kind || "viewer", presence: presence || {}, updatedAt: Date.now() }); peersChanged([peer]); },
  updatePeer: (peer, patch) => { const p = peers.get(peer); if (!p) return; for (const k of Object.keys(patch)) { if (patch[k] === null) delete p.presence[k]; else p.presence[k] = patch[k]; } p.updatedAt = Date.now(); peersChanged([], [], [peer]); },
  removePeer: (peer) => { if (peers.delete(peer)) peersChanged([], [peer]); },
  setConnected: (v) => { connected = !!v; for (const fn of [...connFns]) { try { fn(connected); } catch (e) {} } },
  sampleFail: (code, partial) => { sampleScript = { code, partial: partial || "" }; },
  setSampleText: (t) => { sampleText = t; },
  setSampleChunkMs: (ms) => { sampleChunkMs = ms; },
  allowed,
};

const NS = {
  db: q.has("nodb") ? null : db,
  room: q.has("noroom") ? null : room,
  user: q.has("nouser") ? null : user,
  sample: q.has("nosample") ? null : sample,
  downloads: q.has("nodownloads") ? null : downloads,
};
window.claude = Object.freeze({ use: (name) => wait(5).then(() => (name in NS ? NS[name] : null)) });
window.__stub_ready = true;
