/* runner.js -- runs code a VIEWER typed. Loaded ONLY inside a Worker or an opaque-origin sandboxed iframe,
   never by index.html and never imported by a module on the page.

   CRITICAL quirks:
   1. Keep this file ASCII and free of the text "</scr" + "ipt": runner-src.js is generated from it
      (scripts/mk_runner_src.py) and is pasted into an iframe srcdoc.
   2. Re-run scripts/mk_runner_src.py after every edit. test_dropins.py fails when the two files drift.
   3. The host CSP already blocks the network here. Stripping the globals is a second layer that turns
      a silent hang into a clear "fetch is not a function".
   4. Results go back through JSON, so functions, Dates, Maps and cycles do not survive. Say so in your UI.
   5. The code gets ONE argument, `input`. Pass plain data only; never pass ids, tokens or the db handle.

   Pattern guide: references/patterns/sandbox.md */
(function () {
  "use strict";
  var G = typeof self !== "undefined" ? self : this;
  var inFrame = typeof document !== "undefined";
  var send = inFrame ? function (m) { parent.postMessage(m, "*"); } : G.postMessage.bind(G);
  var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

  // The host CSP blocks network access from this context anyway. Removing these
  // names is a second layer, so user code fails fast with a clear error instead.
  var BLOCK = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "Worker",
    "SharedWorker", "indexedDB", "caches", "BroadcastChannel", "WebTransport", "RTCPeerConnection",
    "localStorage", "sessionStorage", "open"];
  function strip(target, name) {
    var o = target;
    while (o) {
      try { delete o[name]; } catch (e) {}
      o = Object.getPrototypeOf(o);
    }
    try { Object.defineProperty(target, name, { value: undefined, writable: false, configurable: false }); } catch (e) {}
  }
  BLOCK.forEach(function (name) { strip(G, name); });
  try { strip(G.navigator, "sendBeacon"); } catch (e) {}
  try { strip(G.navigator, "serviceWorker"); } catch (e) {}

  var logs = [];
  function show(v) {
    if (typeof v === "string") return v;
    try { var s = JSON.stringify(v); return s === undefined ? String(v) : s; } catch (e) { return String(v); }
  }
  function capture() {
    if (logs.length >= 200) return;
    logs.push(Array.prototype.map.call(arguments, show).join(" ").slice(0, 2000));
  }
  G.console = { log: capture, info: capture, warn: capture, error: capture, debug: capture };

  function plain(v) {
    if (v === undefined) return null;
    var s = JSON.stringify(v);
    return s === undefined ? null : JSON.parse(s);
  }

  function onMessage(ev) {
    if (inFrame && ev.source !== parent) return;
    var msg = ev.data;
    if (!msg || msg.t !== "run") return;
    logs = [];
    var fn;
    try { fn = new AsyncFunction("input", String(msg.code)); }
    catch (e) { return send({ t: "done", id: msg.id, ok: false, error: "Syntax error: " + (e && e.message), logs: logs }); }
    Promise.resolve().then(function () { return fn(msg.input); }).then(function (value) {
      var out;
      try { out = plain(value); }
      catch (e) { return send({ t: "done", id: msg.id, ok: false, error: "The return value isn't plain data. Return strings, numbers, arrays or objects.", logs: logs }); }
      send({ t: "done", id: msg.id, ok: true, value: out, logs: logs });
    }, function (e) {
      send({ t: "done", id: msg.id, ok: false, error: String((e && e.message) || e).slice(0, 500), logs: logs });
    });
  }
  G.addEventListener("message", onMessage);
  send({ t: "ready" });
})();
