// maker.js — "Make cards from text": one Ask Claude call from a click.
//
// Rules (references/patterns/ask-claude.md):
// - Only from a click. The viewer is told what is sent before they press.
// - The pasted text is untrusted: it goes through prompt.js's fence.
// - Claude's answer is untrusted: parseCards() cleans it; nothing is rendered as markup.
// - Hidden when Claude isn't available to this viewer; 45 s cool-down after rate_limited.
import { S, CFG, $, on, toast, say } from "./state.js";
import { loadCap } from "./caps.js";
import { buildPrompt } from "./prompt.js";
import { parseCards, titleFrom } from "./model.js";
import { addMade } from "./decks.js";

const HIDE = ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"];
let sample = null, ctl = null, runId = 0, coolUntil = 0, coolTimer = 0;

function status(msg) { $("make-status").textContent = msg; }

function sync() {
  const busy = !!ctl;
  const cooling = Date.now() < coolUntil;
  $("make-open").hidden = !S.canMake;
  $("make-go").disabled = busy || cooling || !$("make-text").value.trim();
  $("make-stop").hidden = !busy;
  $("make-text").disabled = busy;
  $("make-count").disabled = busy;
  if (cooling) $("make-go").textContent = "Try again in " + Math.ceil((coolUntil - Date.now()) / 1000) + "s";
  else $("make-go").textContent = busy ? "Making cards…" : "Make cards";
}

function openPanel() {
  $("maker").hidden = false;
  $("make-open").setAttribute("aria-expanded", "true");
  $("make-text").focus();
  sync();
}
function closePanel() {
  if (ctl) ctl.abort();
  $("maker").hidden = true;
  $("make-open").setAttribute("aria-expanded", "false");
  $("make-open").focus();
}

function coolDown() {
  coolUntil = Date.now() + CFG.coolDownMs;
  clearInterval(coolTimer);
  coolTimer = setInterval(() => { sync(); if (Date.now() >= coolUntil) clearInterval(coolTimer); }, 1000);   // redraws only; never calls Claude
}

async function make() {
  const src = $("make-text").value.trim();
  if (!src || !sample || ctl) return;
  const n = Number($("make-count").value) || 10;
  const built = buildPrompt({
    role: "You write study flashcards.",
    label: "SOURCE-TEXT",
    title: "Text to turn into flashcards",
    blocks: [{ heading: "Text", lines: src.split(/\n+/) }],
    keep: "first",
    task: [
      "Write exactly " + n + " flashcards that test the most important facts in the data.",
      "Use only facts that are in the data. If it has fewer facts, write fewer cards.",
      "front: a short question or term, under 120 characters. back: the answer, under 200 characters.",
      "Reply with ONLY a JSON array, no other text: [{\"front\": \"...\", \"back\": \"...\"}]",
    ],
  });
  const mine = ++runId;
  ctl = new AbortController();
  status("Claude is writing your cards…");
  sync();
  try {
    const res = await sample(built.prompt, {
      signal: ctl.signal, modelTier: "quick",
      onText: ({ text }) => { if (mine === runId) { const k = (text.match(/"front"/g) || []).length; if (k) status("Claude is writing your cards… " + k + " so far"); } },
    });
    if (mine !== runId) return;
    const cards = parseCards(res && res.text);
    if (!cards.length) { status("Claude didn't return any cards. Try again, or paste more text."); return; }
    const deck = addMade(titleFrom(src), built.dropped ? "Made from part of your text (it was long)" : "Made from your text", cards);
    if (!deck) { status("Those cards couldn't be saved. Try again."); return; }
    status("");
    $("make-text").value = "";
    closePanel();
    toast(cards.length + " cards made. You're studying them now.");
    say(deck.title + ": " + cards.length + " cards.");
    $("card").focus();
  } catch (e) {
    if (mine !== runId) return;
    const code = e && e.code;
    if (HIDE.indexOf(code) >= 0) { S.canMake = false; closePanel(); toast("Making cards isn't available to you here."); }
    else if (code === "rate_limited") { coolDown(); status("Claude is busy. Try again in a moment."); }
    else if (code === "cancelled") status("Stopped.");
    else if (code === "session_expired") status("Reload the page to keep using this.");
    else status("Claude didn't answer that. Try again.");
  } finally {
    if (mine === runId) { ctl = null; sync(); }
  }
}

export async function initMaker() {
  $("make-open").addEventListener("click", () => ($("maker").hidden ? openPanel() : closePanel()));
  $("make-close").addEventListener("click", closePanel);
  $("make-go").addEventListener("click", make);
  $("make-stop").addEventListener("click", () => { if (ctl) ctl.abort(); });
  $("make-text").addEventListener("input", sync);
  $("maker").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closePanel(); } });
  on("decks", sync);
  sync();
  const s = await loadCap("sample");
  sample = typeof s === "function" ? s : null;
  S.canMake = !!sample;
  sync();
}
