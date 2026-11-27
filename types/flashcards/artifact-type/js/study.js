// study.js — the study view. Owns the deck picker, the card, the score and the end screen.
//
// Rules: render from S only; card text reaches the page through textContent only.
// Keys: Space/Enter flip (the card is a real button), → got it, ← again.
import { S, CFG, $, el, clear, on, emit, toast, say } from "./state.js";
import { current, startRun, shuffleRun, pickDeck, removeMade, restoreMade } from "./decks.js";
import { deckJson, scoreLine } from "./model.js";

let drag = null;            // { x, id, dx } while a pointer is down on the card
let dragged = false;        // the last pointer gesture moved: swallow its click

function card() { const d = current(); return d && S.pos < S.order.length ? d.cards[S.order[S.pos]] : null; }

export function flip() { if (!card()) return; S.flipped = !S.flipped; render(); }

export function mark(ok) {
  const c = card();
  if (!c) return;
  const i = S.order[S.pos];
  if (ok) { S.got.add(i); S.missed.delete(i); } else { S.missed.add(i); S.got.delete(i); }
  S.pos += 1; S.flipped = false;
  render();
  const next = card();
  say((ok ? "Got it. " : "Again. ") + (next ? "Next card: " + next.front : "Deck finished."));
  if (!next) { const b = $("retry-missed").hidden ? $("restart") : $("retry-missed"); b.focus(); }
}

/* ---------- render ---------- */
function renderPicker() {
  const sel = $("deck-select");
  const want = S.decks.map((d) => d.id + ":" + d.title).join("|");
  if (sel.dataset.sig !== want) {
    clear(sel);
    for (const d of S.decks) sel.appendChild(el("option", { value: d.id, text: d.made ? d.title + " (made by you)" : d.title }));
    sel.dataset.sig = want;
  }
  sel.value = S.deckId;
  $("deck-pick").hidden = S.decks.length < 2;
}

export function render() {
  const d = current();
  renderPicker();
  $("title").textContent = d ? d.title : "Flashcards";
  $("topic").textContent = d ? d.topic : "";
  $("topic").hidden = !(d && d.topic);
  $("loading").hidden = S.loaded;

  const total = S.order.length;
  const empty = S.loaded && (!d || !d.cards.length);
  $("empty").hidden = !empty;
  $("empty").textContent = S.loadError && d && !d.made ? S.loadError + " Ask Claude to add cards to project/deck.json." : "This deck has no cards yet.";
  const done = S.loaded && !empty && S.pos >= total;
  $("study").hidden = !S.loaded || empty || done;
  $("done").hidden = !done;

  const c = card();
  if (c) {
    $("front-text").textContent = c.front;
    $("back-text").textContent = c.back;
    $("card").dataset.flipped = S.flipped ? "1" : "0";
    $("card").setAttribute("aria-label", S.flipped ? "Answer: " + c.back + ". Press to see the question." : "Question: " + c.front + ". Press to see the answer.");
    $("progress").textContent = "Card " + (S.pos + 1) + " of " + total;
    $("bar-fill").style.width = Math.round((S.pos / Math.max(total, 1)) * 100) + "%";
    $("tally").textContent = S.got.size + " got it · " + S.missed.size + " again";
  }

  if (done) {
    $("done-score").textContent = scoreLine(S.got.size, total);
    $("done-msg").textContent = !S.missed.size ? "Every card, first time. Nice." : S.missed.size === 1 ? "One card to go back over." : S.missed.size + " cards to go back over.";
    const list = $("missed-list");
    clear(list);
    for (const i of S.order) if (S.missed.has(i)) list.appendChild(el("li", {}, [el("b", { text: d.cards[i].front }), el("span", { text: d.cards[i].back })]));
    $("missed-h").hidden = !S.missed.size;
    $("retry-missed").hidden = !S.missed.size;
    $("bar-fill").style.width = "100%";
  }

  const made = !!(d && d.made);
  $("copy-deck").hidden = !made;
  $("delete-deck").hidden = !made;
}

/* ---------- swipe ---------- */
function onDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  drag = { x: e.clientX, id: e.pointerId, dx: 0 };
  dragged = false;
}
function onMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  drag.dx = e.clientX - drag.x;
  if (Math.abs(drag.dx) > 6) {
    dragged = true;
    try { $("card").setPointerCapture(drag.id); } catch (err) { /* already released */ }
    $("card").style.transform = "translateX(" + drag.dx + "px) rotate(" + (drag.dx / 30) + "deg)";
    $("card").dataset.lean = drag.dx > CFG.swipePx ? "got" : drag.dx < -CFG.swipePx ? "again" : "";
  }
}
function onUp(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = drag.dx;
  drag = null;
  $("card").style.transform = "";
  $("card").dataset.lean = "";
  if (dx > CFG.swipePx) mark(true);
  else if (dx < -CFG.swipePx) mark(false);
}

/* ---------- deck tools ---------- */
async function copyDeck() {
  const d = current();
  if (!d) return;
  const txt = JSON.stringify(deckJson(d), null, 2);
  try { await navigator.clipboard.writeText(txt); toast("Copied. Paste it to Claude to make this the deck."); }
  catch (e) { toast("Your browser blocked copying."); }
}

function deleteDeck() {
  const d = current();
  const gone = d && d.made ? removeMade(d.id) : null;
  if (gone) toast("Deck removed.", { label: "Undo", run: () => restoreMade(gone) });
}

function onKey(e) {
  const t = e.target;
  if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.tagName === "SELECT")) return;
  if ($("study").hidden || !card()) return;
  if (e.key === "ArrowRight") { e.preventDefault(); mark(true); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); mark(false); }
}

export function initStudy() {
  const cardBtn = $("card");
  cardBtn.addEventListener("click", () => { if (dragged) { dragged = false; return; } flip(); });
  cardBtn.addEventListener("pointerdown", onDown);
  cardBtn.addEventListener("pointermove", onMove);
  cardBtn.addEventListener("pointerup", onUp);
  cardBtn.addEventListener("pointercancel", onUp);
  $("again").addEventListener("click", () => mark(false));
  $("got").addEventListener("click", () => mark(true));
  $("retry-missed").addEventListener("click", () => { startRun([...S.order].filter((i) => S.missed.has(i))); $("card").focus(); });
  $("restart").addEventListener("click", () => { startRun(); $("card").focus(); });
  $("shuffle").addEventListener("click", () => { shuffleRun(); $("card").focus(); say("Shuffled."); });
  $("shuffle-top").addEventListener("click", () => { shuffleRun(); say("Shuffled."); });
  $("deck-select").addEventListener("change", (e) => pickDeck(e.target.value));
  $("copy-deck").addEventListener("click", copyDeck);
  $("delete-deck").addEventListener("click", deleteDeck);
  document.addEventListener("keydown", onKey);
  for (const evt of ["decks", "run"]) on(evt, render);
  render();
}
