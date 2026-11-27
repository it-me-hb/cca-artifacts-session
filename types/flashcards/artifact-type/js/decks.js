// decks.js — where decks come from. Owns no DOM.
//
// 1. The type's content: project/deck.json, read once at boot. Claude writes that file; this page only reads it.
// 2. Decks the viewer made with "Make cards": kept in this browser only (localStorage), so they survive a
//    reload for this viewer but nobody else sees them. "Copy as deck.json" is how one becomes the real deck.
import { S, CFG, emit, rid, lsGet, lsSet } from "./state.js";
import { cleanDeck, deckJson, shuffled } from "./model.js";

const CONTENT = "project/deck.json";

export function current() { return S.decks.find((d) => d.id === S.deckId) || S.decks[0] || null; }

export function startRun(indexes) {
  const d = current();
  const n = d ? d.cards.length : 0;
  S.order = Array.isArray(indexes) ? indexes.filter((i) => i >= 0 && i < n) : Array.from({ length: n }, (_, i) => i);
  S.pos = 0; S.flipped = false; S.got = new Set(); S.missed = new Set();
  emit("run");
}

export function shuffleRun() {
  const d = current();
  if (!d) return;
  const base = S.order.length ? S.order.slice() : Array.from({ length: d.cards.length }, (_, i) => i);
  const mix = shuffled(base.length);
  startRun(mix.map((i) => base[i]));
}

export function pickDeck(id) {
  if (!S.decks.some((d) => d.id === id)) return;
  S.deckId = id;
  startRun();
}

function saveMade() {
  lsSet("made", S.decks.filter((d) => d.made).map((d) => Object.assign({ id: d.id, made: true }, deckJson(d))));
}

export function addMade(title, topic, cards) {
  const made = S.decks.filter((d) => d.made);
  if (made.length >= CFG.maxMade) {
    const oldest = made[0];
    S.decks = S.decks.filter((d) => d !== oldest);
  }
  const deck = cleanDeck({ title, topic, cards, made: true }, rid("m"));
  if (!deck || !deck.cards.length) return null;
  S.decks.push(deck);
  saveMade();
  S.deckId = deck.id;
  emit("decks");
  startRun();
  return deck;
}

export function removeMade(id) {
  const deck = S.decks.find((d) => d.id === id && d.made);
  if (!deck) return null;
  S.decks = S.decks.filter((d) => d !== deck);
  saveMade();
  if (S.deckId === id) S.deckId = "main";
  emit("decks");
  startRun();
  return deck;
}

export function restoreMade(deck) {
  if (!deck || S.decks.some((d) => d.id === deck.id)) return;
  S.decks.push(deck);
  saveMade();
  S.deckId = deck.id;
  emit("decks");
  startRun();
}

export async function loadDecks() {
  let main = null;
  try {
    const res = await fetch(CONTENT, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    main = cleanDeck(await res.json(), "main");
    if (!main) S.loadError = "This deck's file isn't in the right shape.";
  } catch (e) {
    S.loadError = "This deck couldn't be loaded.";
  }
  S.decks = [main || { id: "main", title: "Flashcards", topic: "", cards: [], made: false }];
  const kept = lsGet("made", []);
  if (Array.isArray(kept)) {
    for (const k of kept.slice(-CFG.maxMade)) {
      const d = k && typeof k.id === "string" ? cleanDeck(Object.assign({}, k, { made: true }), k.id) : null;
      if (d && d.cards.length && d.id !== "main") S.decks.push(d);
    }
  }
  S.deckId = "main";
  S.loaded = true;
  emit("decks");
  startRun();
}
