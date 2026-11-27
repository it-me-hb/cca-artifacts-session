// model.js — pure data functions. No DOM and no app imports, so Node can import it (mkseed.mjs does).
//
// CRITICAL rules this file exists to enforce:
// 1. Everything read from storage or from the room goes through a cleaner before it reaches S.
//    Stored docs are written by other viewers' browsers, so treat them like form input.
// 2. A cleaner returns a fresh object with known fields only, or null. It never throws.
// 3. A *Doc() builder is the only thing that shapes what gets written. The seed script runs
//    sample docs through the cleaners too, so a seed the page would reject fails at build time.
// 4. A merge update cannot remove a key, so an un-vote writes false and cleanVotes() drops it.

export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;            // doc ids this page makes
export const UID_RE = /^[A-Za-z0-9_.~:@+-]{1,128}$/;     // person ids: opaque, made by the platform
export const MAX_TEXT = 200;
export const MAX_PICKS = 500;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const ts = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? Math.floor(v) : 0);
const uid = (v) => (typeof v === "string" && UID_RE.test(v) ? v : "");

/* ---------- items: items/<id> (shared) ---------- */
export function cleanText(v) { return str(v, MAX_TEXT * 2).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT); }

export function cleanItem(id, d) {
  if (!ID_RE.test(String(id)) || !isObj(d)) return null;
  const text = cleanText(d.text);
  if (!text) return null;
  return {
    id: String(id), text, done: d.done === true,
    order: typeof d.order === "number" && isFinite(d.order) ? d.order : 0,
    by: uid(d.by), at: ts(d.at),
  };
}
export function itemDoc(it) {
  return { text: it.text, done: !!it.done, order: it.order || 0, by: it.by || "", at: it.at || 0 };
}
export function sortItems(list) {
  return list.slice().sort((a, b) => (a.order - b.order) || (a.at - b.at) || (a.id < b.id ? -1 : 1));
}

/* ---------- votes: votes/<uid> (one doc per person, writable only by that person) ---------- */
export function cleanVotes(id, d) {
  if (!UID_RE.test(String(id)) || !isObj(d)) return null;
  const picks = {};
  const src = isObj(d.picks) ? d.picks : {};
  let n = 0;
  for (const k of Object.keys(src)) {
    if (n >= MAX_PICKS) break;
    if (ID_RE.test(k) && src[k] === true) { picks[k] = true; n++; }
  }
  return { picks };
}
export function votesDoc(v) { return { picks: Object.assign({}, v.picks) }; }

export function tally(votes) {            // Map<uid,{picks}> -> Map<itemId, count>
  const out = new Map();
  for (const v of votes.values()) for (const k of Object.keys(v.picks)) out.set(k, (out.get(k) || 0) + 1);
  return out;
}

/* ---------- prefs: data/users/<uid>/prefs (private to the viewer) ---------- */
export function cleanPrefs(d) { return { hideDone: isObj(d) && d.hideDone === true }; }
export function prefsDoc(p) { return { hideDone: !!p.hideDone }; }

/* ---------- presence ---------- */
export function cleanPeer(p) {
  if (!isObj(p) || typeof p.peer !== "string" || !p.peer) return null;
  const pr = isObj(p.presence) ? p.presence : {};
  return {
    peer: p.peer.slice(0, 80),
    isMe: p.isMe === true, sameTab: p.sameTab === true,
    kind: p.kind === "agent" ? "agent" : "viewer",
    uid: uid(pr.uid),                     // `by` is null for peers, so each page announces its own uid
    editing: typeof pr.editing === "string" && ID_RE.test(pr.editing) ? pr.editing : "",
  };
}

/* ---------- sample content: the local preview, the test stub and the seed all use this ---------- */
export const PERSONAS = { ana: "Ana Ruiz", ben: "Ben Okafor", chi: "Chiara Longo", dev: "Dev Patel", mir: "Mirela Popa" };

// now: Date.now(). byFor(key): maps a persona key to a person id ("" in a seed, so no fake ids are stored).
// Timestamps are relative to `now`, so sample content never looks stale.
export function sampleDocs(now, byFor) {
  const H = 3600e3;
  const rows = [
    ["i-venue", "Book the venue for the offsite", true, "ana", 50],
    ["i-agenda", "Draft the agenda and share it for comments", false, "ben", 47],
    ["i-travel", "Collect travel details from everyone", false, "chi", 30],
    ["i-dinner", "Pick a dinner spot near the venue", false, "dev", 26],
    ["i-slides", "Pull last quarter's numbers into the opening slides", false, "ana", 20],
    ["i-badges", "Order name badges", true, "mir", 9],
    ["i-retro", "Plan a 30 minute retro for the last afternoon", false, "ben", 3],
  ];
  const out = rows.map((r, i) => ({
    collection: "items", id: r[0],
    data: { text: r[1], done: r[2], order: (i + 1) * 1000, by: byFor(r[3]) || "", at: Math.floor(now - r[4] * H) },
  }));
  const votes = { ana: ["i-agenda", "i-dinner"], ben: ["i-agenda"], chi: ["i-agenda", "i-retro"], dev: ["i-dinner"] };
  for (const key of Object.keys(votes)) {
    const id = byFor(key);
    if (!id) continue;                    // a seed has no real person ids, so it carries no votes
    const picks = {};
    for (const k of votes[key]) picks[k] = true;
    out.push({ collection: "votes", id, data: { picks } });
  }
  return out;
}
