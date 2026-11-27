// model.js — pure data functions. No DOM and no app imports, so Node can test it.
//
// Everything read from project/deck.json, from localStorage or from Claude's answer goes through a
// cleaner first. A cleaner returns a fresh object with known fields only, or null. It never throws.

export const MAX_FRONT = 200;
export const MAX_BACK = 400;
export const MAX_CARDS = 200;
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function cleanCard(c) {
  if (!isObj(c)) return null;
  const front = text(c.front, MAX_FRONT), back = text(c.back, MAX_BACK);
  return front && back ? { front, back } : null;
}

export function cleanCards(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const c of list) {
    if (out.length >= MAX_CARDS) break;
    const k = cleanCard(c);
    if (k) out.push(k);
  }
  return out;
}

// project/deck.json: { "title": "...", "topic": "...", "cards": [{ "front": "...", "back": "..." }] }
export function cleanDeck(d, id) {
  if (!isObj(d)) return null;
  return {
    id: ID_RE.test(String(id || "")) ? String(id) : "main",
    title: text(d.title, 80) || "Flashcards",
    topic: text(d.topic, 160),
    cards: cleanCards(d.cards),
    made: d.made === true,
  };
}

export function deckJson(deck) {
  return { title: deck.title, topic: deck.topic, cards: deck.cards.map((c) => ({ front: c.front, back: c.back })) };
}

export function shuffled(n, rnd) {
  const a = Array.from({ length: n }, (_, i) => i);
  const r = rnd || Math.random;
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

// Claude's answer is untrusted text. Take the first JSON array in it; failing that, "front | back" lines.
export function parseCards(answer) {
  const s = typeof answer === "string" ? answer : "";
  const a = s.indexOf("["), b = s.lastIndexOf("]");
  if (a >= 0 && b > a) {
    try { const got = cleanCards(JSON.parse(s.slice(a, b + 1))); if (got.length) return got; } catch (e) { /* fall through */ }
  }
  const out = [];
  for (const line of s.split(/\n+/)) {
    const m = line.match(/^\s*(?:[-*\d.)\s]*)(.+?)\s*(?:\||::|\s[-–—]\s)\s*(.+)$/);
    if (m) { const c = cleanCard({ front: m[1], back: m[2] }); if (c) out.push(c); }
    if (out.length >= MAX_CARDS) break;
  }
  return out;
}

export function titleFrom(src) {
  const first = text(String(src || "").split(/\n/).find((l) => l.trim()) || "", 200);
  if (!first) return "Cards from your text";
  return first.length > 40 ? first.slice(0, 40).replace(/\s+\S*$/, "") + "…" : first;
}

export function scoreLine(got, total) {
  if (!total) return "";
  const pct = Math.round((got / total) * 100);
  return got + " of " + total + " (" + pct + "%)";
}
