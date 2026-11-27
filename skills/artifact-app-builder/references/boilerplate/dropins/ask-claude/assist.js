// assist.js — an "Ask Claude" panel: one button, streamed text, Stop, Try again. Owns the #assist-* DOM.
//
// WIRE IT IN (see dropins/README.md for the full steps):
//   1. add  "sample": {}  to capabilities.json        (the shape is an object, NOT true)
//   2. paste snippet.html into index.html, snippet.css into app.css
//   3. main.js:  import { initAssist } from "./assist.js";   initAssist({ gather });
//      gather() returns the argument for buildPrompt() in prompt.js, or null when there is nothing to send.
//
// CRITICAL quirks:
// 1. use("sample") resolves to a FUNCTION (or null). The button stays hidden until it is a function.
// 2. Only ever call it from a click. Never on load, never in a loop, never on a timer: every call is
//    billed to the VIEWER's own Claude usage.
// 3. Answers are cached for the viewer. "Try again" must pass cache:false or it replays the same text.
// 4. onText gives the WHOLE text so far ({text, delta}); assign it, do not append.
// 5. Denial codes mean "not for this viewer": hide the feature for good. rate_limited starts a cool-down
//    whose timer only redraws the button; it never calls Claude.
// 6. A failed call can still carry partial text (e.text). Keep it on screen.
// 7. Tell the viewer what is sent, before they click.
//
// Pattern guide: references/patterns/ask-claude.md
import { $, toast } from "./state.js";
import { caps, loadCap } from "./caps.js";
import { buildPrompt } from "./prompt.js";

const DENIED = new Set(["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"]);
const COOLDOWN_MS = 45000;
const NOTE = "What you see in this list is sent to Claude under your account. Nothing is saved.";

let gatherFn = null;
let ctl = null;            // AbortController of the running call
let runId = 0;             // a stale call's callbacks compare against this and do nothing
let coolUntil = 0, coolTimer = 0;
let focusAgain = false;    // Stop was pressed: move focus to Try again once it is back on screen

const isOpen = () => !$("assist-panel").hidden;
const cooling = () => Date.now() < coolUntil;

function setRunning(v) {
  $("assist-stop").hidden = !v;
  $("assist-again").hidden = v;
  $("assist-panel").setAttribute("aria-busy", v ? "true" : "false");
}
function show(text, isErr) {
  const out = $("assist-out");
  out.textContent = text;
  out.classList.toggle("err", !!isErr);
}
function addLine(text, isErr) {
  const out = $("assist-out");
  out.textContent = (out.textContent ? out.textContent.replace(/\s+$/, "") + "\n\n" : "") + text;
  out.classList.toggle("err", !!isErr);
}

function tickCool() {
  const again = $("assist-again");
  const left = Math.ceil((coolUntil - Date.now()) / 1000);
  if (left <= 0) { clearInterval(coolTimer); coolTimer = 0; coolUntil = 0; again.disabled = false; again.textContent = "Try again"; return; }
  again.disabled = true;
  again.textContent = "Try again in " + left + "s";
}
function startCool() {
  coolUntil = Date.now() + COOLDOWN_MS;
  clearInterval(coolTimer);
  coolTimer = setInterval(tickCool, 1000);     // display only
  tickCool();
}

function close(returnFocus) {
  if (!isOpen()) return;
  if (ctl) { runId++; try { ctl.abort(); } catch (e) {} ctl = null; setRunning(false); }
  $("assist-panel").hidden = true;
  $("assist-btn").setAttribute("aria-expanded", "false");
  if (returnFocus && !$("assist-btn").hidden) $("assist-btn").focus();
}

async function run(fresh) {
  const sample = caps.sample;
  if (typeof sample !== "function" || ctl || cooling()) return;
  const input = gatherFn ? gatherFn() : null;
  if (!input) { show("There is nothing to summarise yet."); setRunning(false); $("assist-again").hidden = true; return; }
  const built = buildPrompt(input);
  $("assist-scope").textContent = built.dropped ? built.kept + " lines sent, " + built.dropped + " left out to fit" : built.kept + " lines sent";
  const mine = ++runId;
  ctl = new AbortController();
  setRunning(true);
  show("Thinking…");
  const opts = { signal: ctl.signal, modelTier: "quick", onText: ({ text }) => { if (mine === runId && typeof text === "string") show(text); } };
  if (fresh) opts.cache = false;
  try {
    const res = await sample(built.prompt, opts);
    if (mine !== runId) return;
    show(res && typeof res.text === "string" && res.text.trim() ? res.text : "Claude returned nothing.");
    if (res && res.truncated) addLine("(The answer was cut short.)");
  } catch (e) {
    if (mine !== runId) return;
    const code = e && e.code;
    if (DENIED.has(code)) {
      ctl = null; setRunning(false); close(false);
      $("assist-btn").hidden = true;
      toast("Ask Claude isn't available for you here.");
      return;
    }
    const partial = e && typeof e.text === "string" ? e.text : "";
    if (partial) show(partial); else if ($("assist-out").textContent === "Thinking…") show("");
    if (code === "cancelled") addLine("Stopped.");
    else if (code === "rate_limited") { addLine("Claude is busy for you right now. Try again shortly.", true); startCool(); }
    else if (code === "refused") addLine("Claude declined to answer this.", true);
    else if (code === "session_expired") addLine("Your session has expired. Reload the page, then try again.", true);
    else addLine("That didn't finish. Try again.", true);
  } finally {
    if (mine === runId) {
      ctl = null; setRunning(false); if (cooling()) tickCool();
      if (focusAgain && isOpen()) $("assist-again").focus();   // Stop has just been hidden; do not drop focus to <body>
    }
    focusAgain = false;
  }
}

export function assistOpen() { return isOpen(); }
export function closeAssist() { close(true); }

export function initAssist({ gather }) {
  gatherFn = gather;
  $("assist-note").textContent = NOTE;
  $("assist-btn").setAttribute("aria-expanded", "false");
  $("assist-btn").addEventListener("click", () => {
    if (isOpen()) return close(true);
    $("assist-panel").hidden = false;
    $("assist-btn").setAttribute("aria-expanded", "true");
    show("");
    run(false);
    $("assist-close").focus();
  });
  $("assist-close").addEventListener("click", () => close(true));
  $("assist-stop").addEventListener("click", () => { if (ctl) { focusAgain = true; try { ctl.abort(); } catch (e) {} } });
  $("assist-again").addEventListener("click", () => run(true));
  loadCap("sample").then((fn) => { $("assist-btn").hidden = typeof fn !== "function"; });
}
