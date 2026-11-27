#!/usr/bin/env python3
"""Proves the drop-ins work AND that the wiring steps in README.md are right.

It copies the starter into a temp folder, applies each drop-in exactly as README.md says (paste the
snippet, append the css, two lines in main.js, one key in capabilities.json), serves the copy on its own
port, and drives it in a real browser against the starter's _stub.js.

    python3 test_dropins.py            # drop-in checks, then the starter's whole suite on the wired copy
    python3 test_dropins.py --quick    # drop-in checks only

Local only. Never publish this file.
"""
import json, os, shutil, socket, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
STARTER = os.path.join(HERE, "..", "starter")
SCRIPTS = os.path.join(HERE, "..", "..", "..", "scripts")
results, errors = [], []


def check(name, cond, extra=""):
    ok = bool(cond)
    results.append((name, ok))
    print(("PASS  " if ok else "FAIL  ") + name + (("   <- " + str(extra)[:300]) if (extra != "" and not ok) else ""))
    return ok


def until(page, js, timeout=4000, arg=None):
    try:
        page.wait_for_function(js, arg=arg, timeout=timeout)
        return True
    except Exception:
        return False


def edit(path, old, new):
    s = open(path, encoding="utf-8").read()
    assert s.count(old) == 1, "%s: expected exactly one %r" % (os.path.basename(path), old)
    open(path, "w", encoding="utf-8").write(s.replace(old, new))


def assemble(dst):
    skip = shutil.ignore_patterns("shots", "seed", "test.html", "__pycache__")
    shutil.copytree(STARTER, dst, ignore=skip)
    rd = lambda *p: open(os.path.join(HERE, *p), encoding="utf-8").read()
    # ---- ask-claude: README steps 1-4
    for f in ("prompt.js", "assist.js", "assist-wiring.js"):
        shutil.copy(os.path.join(HERE, "ask-claude", f), os.path.join(dst, "js", f))
    edit(os.path.join(dst, "index.html"), '    <div class="export">', rd("ask-claude", "snippet.html") + '\n    <div class="export">')
    open(os.path.join(dst, "css", "app.css"), "a", encoding="utf-8").write("\n" + rd("ask-claude", "snippet.css"))
    edit(os.path.join(dst, "js", "main.js"), 'import { initExporter } from "./exporter.js";',
         'import { initExporter } from "./exporter.js";\nimport { wireAssist } from "./assist-wiring.js";')
    edit(os.path.join(dst, "js", "main.js"), "  initPeople();", "  wireAssist();\n  initPeople();")
    cp = os.path.join(dst, "capabilities.json")
    caps = json.load(open(cp))
    caps["sample"] = {}
    json.dump(caps, open(cp, "w"), indent=2)
    # ---- sandbox: README step 1 (the rest is calling it)
    for f in ("sandbox.js", "runner.js", "runner-src.js"):
        shutil.copy(os.path.join(HERE, "sandbox", f), os.path.join(dst, "js", f))


def serve(root):
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    proc = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"], cwd=root,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close(); break
        except OSError:
            time.sleep(0.1)
    return proc, "http://127.0.0.1:%d" % port


def open_page(b, base, query, label):
    ctx = b.new_context(viewport={"width": 1280, "height": 800})
    p = ctx.new_page()
    p.on("console", lambda m: errors.append(label + ": " + m.text) if m.type == "error" and "fonts.g" not in m.text and "Failed to load resource" not in m.text else None)
    p.on("pageerror", lambda e: errors.append(label + ": PAGEERROR " + str(e)))
    p.goto(base + "/test.html" + query)
    until(p, "() => window.__app_boot === true", 6000)
    until(p, "() => document.querySelectorAll('#list > li').length > 0", 6000)
    return ctx, p


OUT = "() => document.getElementById('assist-out').textContent"
CALLS = "() => window.__stub.sampleCalls.length"
REPLY = "This is a scripted reply from the test stub."


def t_assist(b, base):
    ctx, p = open_page(b, base, "", "assist")
    check("assist: the button appears once sample resolves", until(p, "() => !document.getElementById('assist-btn').hidden"))
    check("assist: nothing is sent before a click", p.evaluate(CALLS) == 0)
    check("assist: the panel starts closed", p.evaluate("() => document.getElementById('assist-panel').hidden"))
    p.click("#assist-btn")
    check("assist: a click opens the panel", not p.evaluate("() => document.getElementById('assist-panel').hidden"))
    check("assist: aria-expanded follows", p.get_attribute("#assist-btn", "aria-expanded") == "true")
    check("assist: focus moves into the panel", p.evaluate("() => document.activeElement.id") == "assist-close")
    check("assist: the note says what is sent", "sent to Claude" in p.inner_text("#assist-note"))
    check("assist: Stop shows while it runs", until(p, "() => !document.getElementById('assist-stop').hidden", 1500))
    check("assist: the text streams in", until(p, "() => { const t = document.getElementById('assist-out').textContent; return t.length > 4 && t !== 'Thinking\\u2026' && t.length < %d; }" % len(REPLY), 3000))
    check("assist: the full answer lands", until(p, "() => document.getElementById('assist-out').textContent === %s" % json.dumps(REPLY)))
    check("assist: Try again replaces Stop", until(p, "() => document.getElementById('assist-stop').hidden && !document.getElementById('assist-again').hidden"))
    check("assist: the scope line counts what went", "lines sent" in p.inner_text("#assist-scope"))
    calls = p.evaluate("() => window.__stub.sampleCalls")
    check("assist: exactly one call", len(calls) == 1, len(calls))
    c = calls[0]
    check("assist: the first call leaves cache alone", c["hasCache"] is False, c)
    check("assist: the first call sends no tools", c["hasTools"] is False)
    prompt = c["input"] if isinstance(c["input"], str) else json.dumps(c["input"])
    check("assist: the prompt is fenced", "<<<LIST-DATA " in prompt and "<<<END-LIST-DATA " in prompt)
    check("assist: the prompt carries item text", "- " in prompt and "votes)" in prompt)
    check("assist: the prompt carries no viewer id", p.evaluate("() => window.__stub.uid") not in prompt)

    # Try again -> cache:false
    p.click("#assist-again")
    until(p, "() => window.__stub.sampleCalls.length === 2")
    check("assist: Try again passes cache:false", p.evaluate("() => window.__stub.sampleCalls[1].cache") is False)
    until(p, "() => document.getElementById('assist-stop').hidden")

    # Stop
    p.evaluate("() => window.__stub.setSampleChunkMs(250)")
    p.click("#assist-again")
    until(p, "() => document.getElementById('assist-out').textContent.startsWith('This')", 3000)
    p.click("#assist-stop")
    check("assist: Stop ends the call", until(p, "() => document.getElementById('assist-out').textContent.includes('Stopped.')", 3000))
    out = p.evaluate(OUT)
    check("assist: the partial text stays", out.startswith("This") and REPLY not in out, out)
    check("assist: focus lands on Try again", until(p, "() => document.activeElement.id === 'assist-again'", 1500))
    p.evaluate("() => window.__stub.setSampleChunkMs(20)")

    # a generic failure with partial text
    p.evaluate("() => window.__stub.sampleFail('internal', 'Half an answer')")
    p.click("#assist-again")
    check("assist: a failure keeps the partial text", until(p, "() => { const t = document.getElementById('assist-out').textContent; return t.includes('Half an answer') && t.includes(\"didn't finish\"); }"))
    check("assist: and marks it as an error", p.evaluate("() => document.getElementById('assist-out').classList.contains('err')"))

    # rate limit -> cool-down, and the timer never calls Claude
    p.evaluate("() => window.__stub.sampleFail('rate_limited')")
    p.click("#assist-again")
    check("assist: rate_limited starts a cool-down", until(p, "() => /Try again in \\d+s/.test(document.getElementById('assist-again').textContent)"))
    check("assist: the button is disabled while cooling", p.evaluate("() => document.getElementById('assist-again').disabled"))
    n = p.evaluate(CALLS)
    p.wait_for_timeout(2300)
    check("assist: the cool-down timer makes no calls", p.evaluate(CALLS) == n)
    check("assist: the countdown moves", until(p, "() => /in 4[0-3]s/.test(document.getElementById('assist-again').textContent)", 3000), p.inner_text("#assist-again"))

    # Escape-free close returns focus
    p.click("#assist-close")
    check("assist: Close hides the panel", p.evaluate("() => document.getElementById('assist-panel').hidden"))
    check("assist: and returns focus to the button", p.evaluate("() => document.activeElement.id") == "assist-btn")
    ctx.close()

    # denial hides the feature for good
    ctx, p = open_page(b, base, "", "assist-denied")
    until(p, "() => !document.getElementById('assist-btn').hidden")
    p.evaluate("() => window.__stub.sampleFail('not_granted')")
    p.click("#assist-btn")
    check("assist: a denial hides the button", until(p, "() => document.getElementById('assist-btn').hidden"))
    check("assist: and closes the panel", p.evaluate("() => document.getElementById('assist-panel').hidden"))
    check("assist: and says so once", until(p, "() => document.getElementById('toasts').textContent.includes(\"isn't available\")"))
    ctx.close()

    # no sample capability at all
    ctx, p = open_page(b, base, "?nosample", "assist-nosample")
    p.wait_for_timeout(600)
    check("assist: without sample the button never shows", p.evaluate("() => document.getElementById('assist-btn').hidden"))
    check("assist: and the rest of the page works", p.evaluate("() => document.querySelectorAll('#list > li').length") > 0)
    ctx.close()

    # hidden rows are not sent
    ctx, p = open_page(b, base, "", "assist-hidden")
    until(p, "() => !document.getElementById('assist-btn').hidden")
    done_text = p.evaluate("() => { const li = document.querySelector('#list > li[data-done=\"1\"] .row-text'); return li ? li.textContent : ''; }")
    if check("assist: the sample data has a done row to hide", bool(done_text)):
        p.click("#hide-done")
        until(p, "() => !document.querySelector('#list > li[data-done=\"1\"]')")
        p.click("#assist-btn")
        until(p, "() => window.__stub.sampleCalls.length === 1")
        sent = p.evaluate("() => String(window.__stub.sampleCalls[0].input)")
        check("assist: a row the filter hides is not sent", done_text not in sent, done_text)
    ctx.close()


RUN = """async ([mode, code, input, ms]) => {
  const m = await import('./js/sandbox.js');
  try { const r = mode === 'auto' ? await m.runCode(code, input) : await m.runIn(mode, code, input, ms || 3000); return { ok: true, value: r.value, logs: r.logs }; }
  catch (e) { return { ok: false, message: e && e.message, timeout: !!(e && e.timeout), cancelled: !!(e && e.cancelled), logs: e && e.logs }; }
}"""


def t_sandbox(b, base):
    rc = subprocess.run([sys.executable, os.path.join(SCRIPTS, "mk_runner_src.py"), os.path.join(HERE, "sandbox", "runner.js"), "--check"], capture_output=True, text=True)
    check("sandbox: runner-src.js matches runner.js", rc.returncode == 0, rc.stdout + rc.stderr)
    ctx, p = open_page(b, base, "", "sandbox")
    mode = p.evaluate("async () => { const m = await import('./js/sandbox.js'); return await m.detectSandbox(); }")
    check("sandbox: the ladder picks the worker file locally", mode == "worker", mode)
    for rung in ("worker", "blob", "frame"):
        r = p.evaluate(RUN, [rung, "console.log('hi', {a: 1}); return input.n * 2;", {"n": 21}, 3000])
        check("sandbox/%s: returns a value" % rung, r["ok"] and r["value"] == 42, r)
        check("sandbox/%s: captures console output" % rung, r.get("logs") == ['hi {"a":1}'], r)
        r = p.evaluate(RUN, [rung, "return [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof localStorage, typeof indexedDB].join()", None, 3000])
        check("sandbox/%s: network and storage globals are gone" % rung, r["ok"] and set(r["value"].split(",")) == {"undefined"}, r)
        r = p.evaluate(RUN, [rung, "return typeof window !== 'undefined' && window.parent !== window ? (() => { try { return String(window.parent.document.title); } catch (e) { return 'blocked'; } })() : 'no-window'", None, 3000])
        check("sandbox/%s: cannot read the page" % rung, r["ok"] and r["value"] in ("blocked", "no-window"), r)
        r = p.evaluate(RUN, [rung, "return {{{", None, 3000])
        check("sandbox/%s: a syntax error is reported" % rung, (not r["ok"]) and r["message"].startswith("Syntax error"), r)
        r = p.evaluate(RUN, [rung, "throw new Error('boom')", None, 3000])
        check("sandbox/%s: a thrown error is reported" % rung, (not r["ok"]) and r["message"] == "boom", r)
        r = p.evaluate(RUN, [rung, "const o = {}; o.o = o; return o;", None, 3000])
        check("sandbox/%s: a return value that isn't plain data is refused" % rung, (not r["ok"]) and "plain data" in r["message"], r)
        r = p.evaluate(RUN, [rung, "return await new Promise(() => {})", None, 600])
        check("sandbox/%s: a call that never settles hits the time limit" % rung, (not r["ok"]) and r["timeout"], r)
    for rung in ("worker", "blob"):
        t0 = time.time()
        r = p.evaluate(RUN, [rung, "while (true) {}", None, 700])
        check("sandbox/%s: an endless loop is killed at the limit" % rung, (not r["ok"]) and r["timeout"] and time.time() - t0 < 3, r)
    r = p.evaluate("""async () => { const m = await import('./js/sandbox.js'); const c = new AbortController(); setTimeout(() => c.abort(), 150);
      try { await m.runCode('while (true) {}', null, c.signal); return 'finished'; } catch (e) { return e.cancelled ? 'cancelled' : 'other'; } }""")
    check("sandbox: Stop (an abort signal) ends a running loop", r == "cancelled", r)
    check("sandbox: the page is still alive afterwards", p.evaluate("() => 1 + 1") == 2)
    ctx.close()


def main():
    quick = "--quick" in sys.argv
    tmp = tempfile.mkdtemp(prefix="dropins-")
    app = os.path.join(tmp, "app")
    assemble(app)
    sys.path.insert(0, app)
    import test_app                                   # the copy, so HERE points at the wired app
    test_app.make_test_html()
    proc, base = serve(app)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for t in (t_assist, t_sandbox):
                print("\n== " + t.__name__)
                try:
                    t(b, base)
                except Exception as e:
                    check(t.__name__ + ": ran to the end", False, repr(e)[:400])
            b.close()
        rc = 0
        if not quick:
            print("\n== the starter's own suite, on the wired copy")
            run = subprocess.run([sys.executable, "test_app.py"], cwd=app, env=dict(os.environ, APP_BASE=base), capture_output=True, text=True)
            tail = [l for l in run.stdout.splitlines() if l.startswith("FAIL") or " passed, " in l or l.startswith("console errors") or l.startswith("  ")]
            print("\n".join(tail[-25:]))
            rc = run.returncode
            check("the starter's suite still passes with both drop-ins wired in", rc == 0)
    finally:
        proc.terminate()
        shutil.rmtree(tmp, ignore_errors=True)
    ok = sum(1 for _, r in results if r)
    print("\n%d passed, %d failed" % (ok, len(results) - ok))
    for n, r in results:
        if not r:
            print("  FAILED: " + n)
    print("console errors: %d" % len(errors))
    for e in errors[:20]:
        print("  " + e)
    sys.exit(0 if ok == len(results) and not errors else 1)


if __name__ == "__main__":
    main()
