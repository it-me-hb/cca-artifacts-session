// sandbox.js — runs code a viewer typed, off the page's thread, with a time limit. Never eval on the page.
//
// WIRE IT IN (see dropins/README.md):
//   1. copy sandbox.js, runner.js and runner-src.js into js/   (no capability needed)
//   2. import { runCode, detectSandbox, sandbox, SANDBOX_COPY } from "./sandbox.js";
//   3. call detectSandbox() at boot; show SANDBOX_COPY[sandbox.mode] when it is "frame" or "none"
//   4. const { value, logs } = await runCode(codeString, plainInput, abortSignal);
//   5. add js/runner.js AND js/runner-src.js to the publish files list (scripts/mkfiles.py does)
//
// CRITICAL quirks:
// 1. Which rung works depends on the host's CSP, and the local stub cannot tell you. The ladder is
//    worker file -> Blob worker -> opaque-origin iframe -> none. Probe at boot; never assume a rung.
// 2. A Worker can be terminated, so the time limit and Stop really stop it. An iframe shares a thread
//    with someone: an endless loop there cannot be stopped. Warn before the viewer runs anything.
// 3. The iframe has sandbox="allow-scripts" and NO allow-same-origin. Adding it hands viewer code the
//    page's origin: storage, the claude.* bridge, everything.
// 4. A fresh sandbox per run. Reusing one leaks globals from one viewer's code into the next run.
// 5. Code stored in the shared db was typed by SOMEONE ELSE. Show it and require a click before it runs.
// 6. Rejections are plain objects { message, logs?, timeout?, cancelled? }, not Errors.
//
// Pattern guide: references/patterns/sandbox.md
import { RUNNER_SOURCE } from "./runner-src.js";
import { emit } from "./state.js";

export const sandbox = { mode: "pending" }; // pending | worker | blob | frame | none
export const RUN_LIMIT_MS = 5000;
export const SANDBOX_COPY = {
  none: "Code can't run in this view",
  frame: "This view runs code in a fallback sandbox. It can't be stopped if it loops, so check for endless loops before you run.",
};

function spawnWorker(mode) {
  let url = null;
  const w = mode === "worker"
    ? new Worker(new URL("./runner.js", import.meta.url))
    : new Worker((url = URL.createObjectURL(new Blob([RUNNER_SOURCE], { type: "text/javascript" }))));
  return {
    listen(onMsg, onErr) { w.onmessage = ev => onMsg(ev.data); w.onerror = ev => { ev.preventDefault && ev.preventDefault(); onErr(); }; },
    post(msg) { w.postMessage(msg); },
    needsReady: false,
    kill() { w.terminate(); if (url) URL.revokeObjectURL(url); },
  };
}

function spawnFrame() {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts"); // no allow-same-origin: the frame gets an opaque origin
  f.setAttribute("aria-hidden", "true");
  f.tabIndex = -1;
  f.style.display = "none";
  f.srcdoc = "<!doctype html><meta charset=\"utf-8\"><script>" + RUNNER_SOURCE + "</" + "script>";
  let handler = null;
  return {
    listen(onMsg) {
      handler = ev => { if (ev.source === f.contentWindow) onMsg(ev.data); };
      window.addEventListener("message", handler);
      document.body.appendChild(f);
    },
    post(msg) { f.contentWindow.postMessage(msg, "*"); },
    needsReady: true,
    kill() { window.removeEventListener("message", handler); f.remove(); },
  };
}

// Exported for tests, so each rung can be tried by name. Apps call runCode().
export function runIn(mode, code, input, ms, signal) {
  return new Promise((resolve, reject) => {
    let box, timer, over = false;
    const end = (fn, v) => { if (over) return; over = true; clearTimeout(timer); try { box && box.kill(); } catch (e) {} fn(v); };
    if (signal && signal.aborted) return reject({ cancelled: true, message: "Stopped" });
    try { box = mode === "frame" ? spawnFrame() : spawnWorker(mode); }
    catch (e) { return reject({ message: "The sandbox didn't start." }); }
    const id = Math.random().toString(36).slice(2);
    const go = () => { try { box.post({ t: "run", id, code, input }); } catch (e) { end(reject, { message: "The input isn't plain data, so it couldn't be passed to the code." }); } };
    box.listen(msg => {
      if (!msg || typeof msg !== "object") return;
      if (msg.t === "ready" && box.needsReady) return go();
      if (msg.t !== "done" || msg.id !== id) return;
      const logs = Array.isArray(msg.logs) ? msg.logs.slice(0, 200).map(l => String(l).slice(0, 2000)) : [];
      if (msg.ok) end(resolve, { value: msg.value, logs });
      else end(reject, { message: String(msg.error || "The code threw an error.").slice(0, 500), logs });
    }, () => end(reject, { message: "The sandbox didn't start." }));
    timer = setTimeout(() => end(reject, { message: "Stopped after " + Math.round(ms / 1000) + " seconds", timeout: true }), ms);
    if (signal) signal.addEventListener("abort", () => end(reject, { cancelled: true, message: "Stopped" }));
    if (!box.needsReady) go();
  });
}

let detecting = null;
export function detectSandbox() {
  if (detecting) return detecting;
  const rungs = (typeof Worker === "function" ? ["worker", "blob"] : []).concat("frame");
  detecting = (async () => {
    for (const mode of rungs) {
      try {
        const r = await runIn(mode, "return 1+1", null, 1500);
        if (r.value === 2) { sandbox.mode = mode; break; }
      } catch (e) { /* try the next rung */ }
    }
    if (sandbox.mode === "pending") sandbox.mode = "none";
    emit("sandbox", sandbox.mode);
    return sandbox.mode;
  })();
  return detecting;
}

// Runs one piece of code in a fresh sandbox. Resolves { value, logs }; rejects { message, logs? }.
export async function runCode(code, input, signal) {
  const mode = await detectSandbox();
  if (mode === "none") throw { message: SANDBOX_COPY.none };
  return runIn(mode, code, input, RUN_LIMIT_MS, signal);
}
