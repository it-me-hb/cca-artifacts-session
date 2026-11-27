// model.js — pure data functions. No DOM and no app imports, so Node can test it.
//
// Everything read from project/deck.json, from localStorage or from Claude's answer goes through a
// cleaner first. A cleaner returns a fresh object with known fields only, or null. It never throws.

export const MAX_FRONT = 200;
export const MAX_BACK = 1000;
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

// Verbatim mode, for learning a text word for word (a speech, a script, lines).
// No model call: the text is cut into n parts in order and kept exactly as written.
// Front = the cue (the words just before the part); back = the part itself.
export function splitSentences(src) {
  const flat = String(src || "").replace(/\r/g, "");
  const paras = flat.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out = [];
  for (const p of paras) {
    const parts = p.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) || [p];
    for (const s of parts) { const t = s.trim(); if (t) out.push(t); }
  }
  return out;
}

export function verbatimCards(src, n) {
  const sents = splitSentences(src);
  if (!sents.length) return [];
  const want = Math.max(1, Math.min(MAX_CARDS, Math.floor(n) || 10));
  const k = Math.min(want, sents.length);
  const chunks = [];
  for (let i = 0; i < k; i++) {
    const a = Math.floor((i * sents.length) / k), b = Math.floor(((i + 1) * sents.length) / k);
    let chunk = sents.slice(a, b).join(" ");
    while (chunk.length > MAX_BACK) {                 // a very long part splits at a word boundary
      const cut = chunk.lastIndexOf(" ", MAX_BACK) > 0 ? chunk.lastIndexOf(" ", MAX_BACK) : MAX_BACK;
      chunks.push(chunk.slice(0, cut)); chunk = chunk.slice(cut).trim();
    }
    if (chunk) chunks.push(chunk);
  }
  const lastWords = (t, w) => { const ws = t.split(" "); return (ws.length > w ? "…" : "") + ws.slice(-w).join(" "); };
  return chunks.slice(0, MAX_CARDS).map((c, i) => cleanCard({
    front: i === 0 ? "How does it start? (part 1 of " + chunks.length + ")" : "What comes after “" + lastWords(chunks[i - 1], 8) + "”? (part " + (i + 1) + " of " + chunks.length + ")",
    back: c,
  })).filter(Boolean);
}

// Text from an uploaded file. Plain-text kinds only; HTML loses its tags.
export const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|srt|vtt|html?|rtf)$/i;
export function fileText(name, raw) {
  let t = String(raw || "");
  if (/\.html?$/i.test(name)) t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/h\d>|<\/li>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  if (/\.(srt|vtt)$/i.test(name)) t = t.split(/\n/).filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !/-->/.test(l) && !/^WEBVTT/.test(l)).join("\n");
  return t.replace(/\n{3,}/g, "\n\n").trim();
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
