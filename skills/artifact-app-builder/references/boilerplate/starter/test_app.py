#!/usr/bin/env python3
"""Local test run for the starter. Local only: never publish this file.

  1. Serve this folder:   python3 -m http.server 8791
  2. Run everything:      python3 test_app.py
     Run some tests:      python3 test_app.py errors rules

It drives the page in a real browser against _stub.js (a fake host). That proves the page's logic.
It does NOT prove the real host: see references/patterns/host-verification.md.

CRITICAL quirks when you add tests:
1. The stub applies a write AFTER its latency delay, like the host. After an optimistic change, wait
   `until` the doc exists in the stub before you assert on stored data.
2. The run fails on ANY console error, not only on a failed check. Keep it that way.
3. Select by id. Every control the page makes has a stable id (it-<id>-done, toast-N-act, ...).
4. One browser context per scenario, so localStorage never leaks between tests.
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get("APP_BASE", "http://localhost:8791")   # test_dropins.py points this at its own copy
results, errors = [], []


def check(name, cond, extra=""):
    ok = bool(cond)
    results.append((name, ok))
    print(("PASS  " if ok else "FAIL  ") + name + (("   <- " + str(extra)[:300]) if (extra != "" and not ok) else ""))
    return ok


def make_test_html():
    src = open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    tail = '<script type="module" src="js/main.js"></script>'
    assert tail in src, "index.html no longer ends with the module tag"
    out = '<meta charset="utf-8">\n' + src.replace(
        tail, '<script type="module">await import("./_stub.js"); await import("./js/main.js");</script>')
    open(os.path.join(HERE, "test.html"), "w", encoding="utf-8").write(out)


def watch(page, label):
    def on_console(m):
        if m.type == "error" and "fonts.g" not in m.text and "Failed to load resource" not in m.text:
            errors.append(label + ": " + m.text)
    page.on("console", on_console)
    page.on("pageerror", lambda e: errors.append(label + ": PAGEERROR " + str(e)))


def until(page, js, timeout=4000, arg=None):
    try:
        page.wait_for_function(js, arg=arg, timeout=timeout)
        return True
    except Exception:
        return False


def open_page(ctx, url, label, rows=True):
    page = ctx.new_page()
    watch(page, label)
    page.goto(BASE + "/" + url)
    until(page, "() => window.__app_boot === true", 6000)
    until(page, "() => document.getElementById('status').dataset.st !== 'boot'", 6000)
    if rows:
        until(page, "() => document.querySelectorAll('#list > li').length > 0", 6000)
    page.wait_for_timeout(150)
    return page


def new_ctx(b, w=1280, h=800):
    return b.new_context(viewport={"width": w, "height": h})


def st(page):
    return page.evaluate("() => document.getElementById('status').dataset.st")


def raw(page, path):
    return page.evaluate("(p) => window.__stub.raw(p)", path)


def toasts(page):
    return page.evaluate("() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent)")


def has_toast(page, text, timeout=3000):
    return until(page, "(t) => [...document.querySelectorAll('#toasts .toast')].some(x => x.textContent.includes(t))", timeout, text)


def toast_action(page, text):
    """Click the action button of the toast whose text includes `text`."""
    tid = page.evaluate("(t) => { const x = [...document.querySelectorAll('#toasts .toast')].find(x => x.textContent.includes(t)); return x ? x.id : null; }", text)
    if not tid:
        return False
    page.click("#" + tid + "-act")
    return True


def row_ids(page):
    return page.evaluate("() => [...document.querySelectorAll('#list > li')].filter(li => !li.hidden).map(li => li.id.slice(3))")


def id_of(page, text):
    return page.evaluate("(t) => { const li = [...document.querySelectorAll('#list > li')].find(li => li.querySelector('.row-text').textContent === t); return li ? li.id.slice(3) : null; }", text)


def add(page, text):
    page.fill("#add-input", text)
    page.press("#add-input", "Enter")


def stored(page, path, timeout=3000):
    return until(page, "(p) => window.__stub.raw(p) !== undefined", timeout, path)


def no_hscroll(page):
    return page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")


def votes_on(page, item):
    return page.evaluate("(i) => { const b = document.getElementById('it-' + i + '-vote'); return b ? Number(b.querySelector('.vote-n').textContent) : null; }", item)


# ------------------------------------------------------------------ tests

def t_boot(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "boot")
    check("boot: status chip says saved", st(p) == "saved", st(p))
    check("boot: status chip is not clickable when there is nothing to retry", p.is_disabled("#status"))
    check("boot: seven sample items, in order", row_ids(p) == ["i-venue", "i-agenda", "i-travel", "i-dinner", "i-slides", "i-badges", "i-retro"], row_ids(p))
    check("boot: loading line is gone", p.is_hidden("#loading"))
    check("boot: count line", p.inner_text("#count").strip() == "5 open · 2 done", p.inner_text("#count"))
    check("boot: done rows are marked", p.get_attribute("#it-i-venue", "data-done") == "1" and p.is_checked("#it-i-venue-done"))
    check("boot: vote counts come from everyone's docs", votes_on(p, "i-agenda") == 3 and votes_on(p, "i-dinner") == 2 and votes_on(p, "i-retro") == 1, [votes_on(p, "i-agenda"), votes_on(p, "i-dinner")])
    check("boot: my own votes show as pressed", p.get_attribute("#it-i-agenda-vote", "aria-pressed") == "true" and p.get_attribute("#it-i-retro-vote", "aria-pressed") == "false")
    until(p, "() => document.getElementById('it-i-agenda-meta').textContent.includes('Ben Okafor')", 3000)
    txt = p.inner_text("#list")
    check("boot: names resolve (no raw ids on screen)", "Ben Okafor" in txt and "u_ben" not in txt, txt[:200])
    check("boot: avatars are hidden when I am alone", p.is_hidden("#here"))
    check("boot: export offers Save when downloads exists", p.inner_text("#export-btn").strip() == "Save as CSV" and p.is_visible("#copy-btn"), p.inner_text("#export-btn"))
    check("boot: boot-failure notice stays hidden", p.is_hidden("#bootfail"))
    check("boot: no horizontal scroll at 1280", no_hscroll(p))
    p.screenshot(path=os.path.join(HERE, "shots", "boot-1280.png"))
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?prefs", "boot-returning")
    check("boot: a returning viewer's private pref is applied", until(p, "() => document.getElementById('hide-done').checked", 3000))
    check("boot: done rows are hidden for them", until(p, "() => !document.getElementById('it-i-venue')", 3000), row_ids(p))
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?empty", "boot-empty", rows=False)
    check("boot: an empty list says so", until(p, "() => !document.getElementById('empty').hidden", 4000) and "Add the first item" in p.inner_text("#empty"), p.inner_text("#empty"))
    ctx.close()


def t_nohost(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "index.html", "nohost")
    check("nohost: preview status", st(p) == "preview", st(p))
    check("nohost: sample items are shown", len(row_ids(p)) == 7, row_ids(p))
    check("nohost: sample names, not ids", "Ben Okafor" in p.inner_text("#list") and "p-ben" not in p.inner_text("#list"))
    add(p, "local only item")
    check("nohost: a local item appears", until(p, "() => document.getElementById('list').textContent.includes('local only item')"))
    check("nohost: status stays on preview", st(p) == "preview", st(p))
    i = id_of(p, "local only item")
    p.click("#it-%s-vote" % i)
    check("nohost: voting works in memory", until(p, "(i) => document.getElementById('it-' + i + '-vote').getAttribute('aria-pressed') === 'true'", 2000, i))
    check("nohost: export falls back to Copy", p.inner_text("#export-btn").strip() == "Copy as CSV" and p.is_hidden("#copy-btn"), p.inner_text("#export-btn"))
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?nodb", "nodb")
    check("nodb: a host without storage gives the preview too", st(p) == "preview" and len(row_ids(p)) == 7, st(p))
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?nouser&noroom&nodownloads", "nouser")
    check("nouser: the list still loads and saves", st(p) == "saved" and len(row_ids(p)) == 7, st(p))
    check("nouser: voting is switched off, counts stay", p.is_disabled("#it-i-agenda-vote") and votes_on(p, "i-agenda") == 3)
    add(p, "anonymous item")
    i = until(p, "() => [...document.querySelectorAll('.row-text')].some(x => x.textContent === 'anonymous item')") and id_of(p, "anonymous item")
    check("nouser: an item can still be added", i and stored(p, "items/%s" % i) and raw(p, "items/%s" % i)["by"] == "", i)
    ctx.close()


def t_items(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "items")
    add(p, "   Send   the invites  ")
    check("items: text is trimmed and collapsed", until(p, "() => [...document.querySelectorAll('.row-text')].some(x => x.textContent === 'Send the invites')"))
    i = id_of(p, "Send the invites")
    check("items: the input is cleared after an add", p.input_value("#add-input") == "")
    check("items: the new item is stored with my id", stored(p, "items/" + i) and raw(p, "items/" + i)["by"] == "u_ana" and raw(p, "items/" + i)["done"] is False, raw(p, "items/" + i))
    check("items: it goes last", row_ids(p)[-1] == i)
    check("items: status returns to saved", until(p, "() => document.getElementById('status').dataset.st === 'saved'"))
    add(p, "    ")
    p.wait_for_timeout(150)
    check("items: a blank add does nothing", len(row_ids(p)) == 8)

    p.check("#it-%s-done" % i)
    check("items: ticking is stored as a merge", until(p, "(p) => (window.__stub.raw(p) || {}).done === true", 3000, "items/" + i) and raw(p, "items/" + i)["text"] == "Send the invites")
    last = p.evaluate("() => window.__stub.log[window.__stub.log.length - 1]")
    check("items: the tick sent only the changed field", last["op"] == "update" and last["body"] == {"done": True}, last)
    check("items: count line follows", p.inner_text("#count").strip() == "5 open · 3 done", p.inner_text("#count"))

    # edit: click the text, type, Enter
    p.click("#it-%s-text" % i)
    check("items: the edit box opens focused", p.evaluate("(i) => document.activeElement && document.activeElement.id === 'it-' + i + '-edit'", i))
    p.fill("#it-%s-edit" % i, "Send the invites today")
    p.press("#it-%s-edit" % i, "Enter")
    check("items: an edit is stored", until(p, "(p) => (window.__stub.raw(p) || {}).text === 'Send the invites today'", 3000, "items/" + i))
    check("items: focus returns to the text button", p.evaluate("(i) => document.activeElement && document.activeElement.id === 'it-' + i + '-text'", i), p.evaluate("() => document.activeElement && document.activeElement.id"))
    # Escape cancels
    p.click("#it-%s-text" % i)
    p.fill("#it-%s-edit" % i, "thrown away")
    n = p.evaluate("() => window.__stub.counts.update")
    p.press("#it-%s-edit" % i, "Escape")
    p.wait_for_timeout(200)
    check("items: Escape cancels an edit without a write", p.evaluate("() => window.__stub.counts.update") == n and raw(p, "items/" + i)["text"] == "Send the invites today")
    # emptying the text keeps the old text
    p.click("#it-%s-text" % i)
    p.fill("#it-%s-edit" % i, "   ")
    p.press("#it-%s-edit" % i, "Enter")
    p.wait_for_timeout(200)
    check("items: an emptied edit keeps the old text", p.inner_text("#it-%s-text" % i).strip() == "Send the invites today")

    # delete + undo
    p.click("#it-%s-del" % i)
    check("items: delete removes the row", until(p, "(i) => !document.getElementById('it-' + i)", 2000, i))
    check("items: delete reaches storage", until(p, "(p) => window.__stub.raw(p) === undefined", 3000, "items/" + i))
    check("items: delete offers Undo", has_toast(p, "Item deleted."))
    toast_action(p, "Item deleted.")
    check("items: Undo puts the row back", until(p, "(i) => !!document.getElementById('it-' + i)", 2000, i))
    check("items: Undo stores the same doc under the same id", stored(p, "items/" + i) and raw(p, "items/" + i)["text"] == "Send the invites today" and raw(p, "items/" + i)["done"] is True, raw(p, "items/" + i))

    # remote changes
    p.evaluate("() => window.__stub.remoteSet('items/i-remote', { text: 'Added by someone else', done: false, order: 500, by: 'u_ben', at: Date.now() })")
    check("items: a remote add appears, sorted by order", until(p, "() => !!document.getElementById('it-i-remote')") and row_ids(p)[0] == "i-remote", row_ids(p)[:2])
    p.evaluate("() => window.__stub.remoteDelete('items/i-remote')")
    check("items: a remote delete disappears", until(p, "() => !document.getElementById('it-i-remote')"))
    p.evaluate("() => window.__stub.remoteSet('items/bad id!', { text: 'x' })")
    p.evaluate("() => window.__stub.remoteSet('items/i-notext', { done: true })")
    p.wait_for_timeout(200)
    check("items: malformed remote docs are dropped by the cleaner", not p.evaluate("() => !!document.getElementById('it-i-notext')"))
    ctx.close()


def t_votes(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?uid=u_mir", "votes")     # mir has no votes doc yet
    check("votes: no votes doc to start with", raw(p, "votes/u_mir") is None)
    p.click("#it-i-retro-vote")
    check("votes: optimistic count", until(p, "() => document.querySelector('#it-i-retro-vote .vote-n').textContent === '2'"))
    check("votes: first vote CREATES the doc with set()", stored(p, "votes/u_mir") and raw(p, "votes/u_mir") == {"picks": {"i-retro": True}}, raw(p, "votes/u_mir"))
    ops = p.evaluate("() => window.__stub.log.filter(l => l.path === 'votes/u_mir').map(l => l.op)")
    check("votes: that was a set", ops == ["set"], ops)
    p.click("#it-i-agenda-vote")
    check("votes: a second vote MERGES with update()", until(p, "() => ((window.__stub.raw('votes/u_mir') || {}).picks || {})['i-agenda'] === true") and raw(p, "votes/u_mir")["picks"].get("i-retro") is True, raw(p, "votes/u_mir"))
    p.click("#it-i-retro-vote")
    check("votes: an un-vote writes false (a merge cannot remove a key)", until(p, "() => ((window.__stub.raw('votes/u_mir') || {}).picks || {})['i-retro'] === false"), raw(p, "votes/u_mir"))
    check("votes: and the count drops it", votes_on(p, "i-retro") == 1 and p.get_attribute("#it-i-retro-vote", "aria-pressed") == "false", votes_on(p, "i-retro"))
    check("votes: the label says what the button will do", (p.get_attribute("#it-i-agenda-vote", "aria-label") or "").startswith("Remove your vote"), p.get_attribute("#it-i-agenda-vote", "aria-label"))
    # rapid toggles collapse and end on the right value (slow the stub, or every click finishes before the next)
    p.evaluate("() => window.__stub.setLatency(400)")
    for _ in range(5):
        p.click("#it-i-travel-vote")
    check("votes: five fast toggles end voted", until(p, "() => ((window.__stub.raw('votes/u_mir') || {}).picks || {})['i-travel'] === true", 4000) and until(p, "() => document.getElementById('status').dataset.st === 'saved'"))
    n = p.evaluate("() => window.__stub.log.filter(l => l.path === 'votes/u_mir').length")
    check("votes: and they did not send five writes on top", n <= 6, n)
    p.evaluate("() => window.__stub.remoteSet('votes/u_dev', { picks: { 'i-travel': true, 'i-dinner': true } })")
    check("votes: someone else's vote arrives live", until(p, "() => document.querySelector('#it-i-travel-vote .vote-n').textContent === '2'"))
    ctx.close()


def t_clear_done(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "clear")
    p.click("#clear-done")
    check("clear: a confirm dialog opens", p.is_visible("#dlg-confirm") and "2 finished items" in p.inner_text("#confirm-text"), p.inner_text("#confirm-text"))
    check("clear: the safe button has focus", p.evaluate("() => document.activeElement.id") == "confirm-no")
    p.keyboard.press("Escape")
    check("clear: Escape closes it and deletes nothing", p.is_hidden("#dlg-confirm") and len(row_ids(p)) == 7)
    check("clear: focus returns to the button that opened it", p.evaluate("() => document.activeElement.id") == "clear-done")
    p.click("#clear-done")
    p.keyboard.press("Tab")
    p.keyboard.press("Tab")
    check("clear: Tab stays inside the dialog", p.evaluate("() => !!document.activeElement.closest('#dlg-confirm')"), p.evaluate("() => document.activeElement.id"))
    p.click("#confirm-yes")
    check("clear: both done items go", until(p, "() => document.querySelectorAll('#list > li').length === 5") and until(p, "() => window.__stub.raw('items/i-venue') === undefined && window.__stub.raw('items/i-badges') === undefined"))
    check("clear: the button hides when nothing is done", until(p, "() => document.getElementById('clear-done').hidden"))
    check("clear: focus lands somewhere useful", p.evaluate("() => document.activeElement.id") == "add-input", p.evaluate("() => document.activeElement.id"))
    ctx.close()


def t_prefs(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "prefs")
    p.check("#hide-done")
    check("prefs: done rows hide", until(p, "() => document.querySelectorAll('#list > li').length === 5"))
    check("prefs: the choice is stored in my private subtree", stored(p, "data/users/u_ana/prefs") and raw(p, "data/users/u_ana/prefs") == {"hideDone": True}, raw(p, "data/users/u_ana/prefs"))
    for i in ["i-agenda", "i-travel", "i-dinner", "i-slides", "i-retro"]:
        p.click("#it-%s-done" % i)          # click, not check(): the row leaves the DOM once it is done
        until(p, "(i) => !document.getElementById('it-' + i)", arg=i)
    check("prefs: everything done + hidden gives the right empty line", until(p, "() => !document.getElementById('empty').hidden") and "Hide done" in p.inner_text("#empty"), p.inner_text("#empty"))
    ctx.close()


def t_fail_retry(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "fail")
    # one transient failure: silent retry, no toast
    p.evaluate("() => window.__stub.failNext('unavailable', 'items/', 1)")
    add(p, "survives one blip")
    i = id_of(p, "survives one blip")
    check("fail: one transient failure is retried silently", stored(p, "items/" + i, 5000) and not toasts(p), toasts(p))
    # two in a row: keep the change, offer Retry
    p.evaluate("() => window.__stub.failNext('unavailable', 'items/', 2)")
    add(p, "needs a manual retry")
    j = id_of(p, "needs a manual retry")
    check("fail: a second failure shows Retry", has_toast(p, "That change is not saved yet.", 5000))
    check("fail: status says not saved, and the chip is a working button", st(p) == "failed" and p.is_enabled("#status"), st(p))
    check("fail: the row stays on screen", p.evaluate("(j) => !!document.getElementById('it-' + j)", j))
    # a change made while failed is folded into the retry
    p.check("#it-%s-done" % j)
    check("fail: editing a failed row sends ONE merged create", stored(p, "items/" + j, 5000) and raw(p, "items/" + j)["done"] is True, raw(p, "items/" + j))
    check("fail: status recovers", until(p, "() => document.getElementById('status').dataset.st === 'saved'"))
    # retry from the chip
    p.evaluate("() => window.__stub.failNext('unavailable', 'items/', 2)")
    add(p, "retry from the chip")
    k = id_of(p, "retry from the chip")
    until(p, "() => document.getElementById('status').dataset.st === 'failed'", 5000)
    p.click("#status")
    check("fail: clicking the status chip retries", stored(p, "items/" + k, 5000))
    # a remote change to a busy path must not clobber the viewer's change
    p.evaluate("() => window.__stub.setLatency(600)")
    p.check("#it-i-travel-done")
    p.evaluate("() => window.__stub.remoteMerge('items/i-travel', { text: 'Collect travel details (remote edit)' })")
    p.wait_for_timeout(150)
    check("fail: a snapshot cannot untick what I just ticked", p.is_checked("#it-i-travel-done"))
    check("fail: and the remote edit lands once my write settles", until(p, "() => document.getElementById('it-i-travel-text').textContent.includes('remote edit')", 5000) and p.is_checked("#it-i-travel-done"))
    ctx.close()


def t_errors(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "errors")
    # busy: a rate limit. Keep the change.
    p.evaluate("() => window.__stub.failNext('resource_exhausted', 'items/', 1)")
    add(p, "rate limited item")
    check("errors: resource_exhausted keeps the change and offers Retry", has_toast(p, "Too many changes at once") and id_of(p, "rate limited item"), toasts(p))
    i = id_of(p, "rate limited item")
    toast_action(p, "Too many changes at once")
    check("errors: Retry then saves it", stored(p, "items/" + i, 4000))
    # full: revert and give the text back
    p.evaluate("() => window.__stub.failNext('quota_exceeded', 'items/', 1)")
    add(p, "no room for this")
    check("errors: quota_exceeded reverts", has_toast(p, "storage is full") and until(p, "() => ![...document.querySelectorAll('.row-text')].some(x => x.textContent === 'no room for this')"), toasts(p))
    check("errors: the typed text comes back to the input", p.input_value("#add-input") == "no room for this", p.input_value("#add-input"))
    p.fill("#add-input", "")
    # item deleted by someone else while I tick it
    p.evaluate("() => window.__stub.remoteDelete('items/i-slides')")
    until(p, "() => !document.getElementById('it-i-slides')")
    p.evaluate("() => window.__stub.setLatency(300)")
    p.check("#it-i-dinner-done")
    p.evaluate("() => window.__stub.remoteDelete('items/i-dinner')")
    check("errors: updating a doc someone deleted says so", has_toast(p, "Someone else deleted that item.", 4000), toasts(p))
    check("errors: and the row goes", until(p, "() => !document.getElementById('it-i-dinner')"))
    check("errors: that did not make the page read-only", p.is_enabled("#add-input"))
    p.evaluate("() => window.__stub.setLatency(25)")
    # a denied vote switches off voting only
    p.evaluate("() => window.__stub.failNext('invalid_argument', 'votes/', 1)")
    p.click("#it-i-retro-vote")
    check("errors: a refused vote switches off voting only", has_toast(p, "Voting isn't available") and until(p, "() => document.getElementById('it-i-retro-vote').disabled"), toasts(p))
    check("errors: the vote is reverted", votes_on(p, "i-retro") == 1 and p.is_enabled("#add-input"), votes_on(p, "i-retro"))
    # a denied private write keeps the choice locally and says nothing
    n = len(toasts(p))
    p.evaluate("() => window.__stub.failNext('invalid_argument', 'data/users/', 1)")
    p.check("#hide-done")
    p.wait_for_timeout(300)
    check("errors: a refused private write is silent and the choice stays", p.is_checked("#hide-done") and len(toasts(p)) == n, toasts(p))
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "errors-off")
    p.evaluate("() => window.__stub.failNext('capability_disabled', 'items/', 1)")
    add(p, "storage goes away")
    check("errors: storage switched off -> status off", has_toast(p, "Saving was switched off") and until(p, "() => document.getElementById('status').dataset.st === 'off'"), st(p))
    check("errors: editing controls lock, with a reason", p.is_disabled("#add-input") and "switched off" in p.inner_text("#readonly-note"), p.inner_text("#readonly-note"))
    check("errors: the list is still readable", len(row_ids(p)) == 7)
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "errors-sub")
    p.evaluate("() => window.__stub.failSubs('unavailable')")
    check("errors: a dead subscription tells the viewer to reload", has_toast(p, "Reload to reconnect"), toasts(p))
    ctx.close()


def t_readonly(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?level=view", "readonly")
    check("readonly: status says view only", st(p) == "readonly", st(p))
    check("readonly: add is disabled with a reason", p.is_disabled("#add-input") and p.is_disabled("#add-btn") and "view this list" in p.inner_text("#readonly-note"))
    check("readonly: no delete or clear buttons", p.is_hidden("#it-i-agenda-del") and p.is_hidden("#clear-done"))
    check("readonly: checkboxes and votes are disabled", p.is_disabled("#it-i-agenda-done") and p.is_disabled("#it-i-agenda-vote"))
    check("readonly: the list and the counts are still shown", len(row_ids(p)) == 7 and votes_on(p, "i-agenda") == 3)
    p.check("#hide-done")
    check("readonly: a view-level visitor still saves their own prefs", stored(p, "data/users/u_ana/prefs"), raw(p, "data/users/u_ana/prefs"))
    check("readonly: export still works", p.is_enabled("#export-btn"))
    ctx.close()

    # user.can() may answer null (unknown): the page finds out from the first refused write
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?level=view&cannull", "readonly-late")
    check("readonly-late: starts optimistic", p.is_enabled("#add-input"))
    add(p, "this will be refused")
    check("readonly-late: the refusal flips the page to view only", has_toast(p, "You can view this list but not change it.") and until(p, "() => document.getElementById('status').dataset.st === 'readonly'"), st(p))
    check("readonly-late: the text is handed back", p.input_value("#add-input") == "this will be refused", p.input_value("#add-input"))
    ctx.close()


def t_rules(b):
    """The stub enforces capabilities.json, so this checks the DECLARATION, not the page."""
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?uid=u_ben", "rules")
    a = lambda path, op: p.evaluate("([x, o]) => window.__stub.allowed(x, o)", [path, op])
    check("rules: interact may write items", a("items/i-x", "write"))
    check("rules: I may write my own votes doc", a("votes/u_ben", "write"))
    check("rules: I may NOT write someone else's votes doc", not a("votes/u_ana", "write"))
    check("rules: everyone may read all votes docs", a("votes/u_ana", "read"))
    check("rules: my private subtree is mine", a("data/users/u_ben/prefs", "write") and a("data/users/u_ben/prefs", "read"))
    check("rules: nobody else's private subtree is", not a("data/users/u_ana/prefs", "read") and not a("data/users/u_ana/prefs", "write"))
    ctx.close()
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?uid=u_ben&level=view", "rules-view")
    a = lambda path, op: p.evaluate("([x, o]) => window.__stub.allowed(x, o)", [path, op])
    check("rules: view may not write items", not a("items/i-x", "write"))
    check("rules: view may not write its own {self} doc", not a("votes/u_ben", "write"))
    check("rules: view may still write its private subtree", a("data/users/u_ben/prefs", "write"))
    ctx.close()
    caps = json.load(open(os.path.join(HERE, "capabilities.json")))
    rules = caps["db"]["rules"]
    selfs = [r for r in rules if "{self}" in r["path"]]
    check("rules: {self} is always the last segment", all(r["path"].split("/")[-1] == "{self}" for r in selfs))
    for r in selfs:
        parent = "/".join(r["path"].split("/")[:-1])
        pr = [x for x in rules if x["path"] == parent]
        check("rules: the prefix of %s sets both read and write" % r["path"], pr and "read" in pr[0] and "write" in pr[0], pr)


def t_two_people(b):
    ctx = new_ctx(b)
    a = open_page(ctx, "test.html?ch=duo&uid=u_ana", "duo-ana")
    bn = open_page(ctx, "test.html?ch=duo&uid=u_ben&join", "duo-ben")
    check("duo: both see each other", until(a, "() => document.querySelectorAll('#here .av').length === 2") and until(bn, "() => document.querySelectorAll('#here .av').length === 2"))
    check("duo: avatars carry names, mine is marked", a.evaluate("() => [...document.querySelectorAll('#here .av')].map(x => x.getAttribute('aria-label'))") == ["Ana Ruiz (you)", "Ben Okafor"], a.evaluate("() => [...document.querySelectorAll('#here .av')].map(x => x.getAttribute('aria-label'))"))
    add(a, "from ana")
    check("duo: an add crosses over", until(bn, "() => [...document.querySelectorAll('.row-text')].some(x => x.textContent === 'from ana')"))
    i = id_of(bn, "from ana")
    until(bn, "(i) => document.getElementById('it-' + i + '-meta').textContent.includes('Ana Ruiz')", 3000, i)
    check("duo: with the author's name", "Ana Ruiz" in bn.inner_text("#it-%s-meta" % i), bn.inner_text("#it-%s-meta" % i))
    bn.click("#it-%s-vote" % i)
    check("duo: a vote crosses back", until(a, "(i) => document.querySelector('#it-' + i + '-vote .vote-n').textContent === '1'", 3000, i))
    check("duo: ben's vote is not shown as mine", a.get_attribute("#it-%s-vote" % i, "aria-pressed") == "false")
    bn.click("#it-%s-text" % i)
    check("duo: ana sees that ben is editing", until(a, "(i) => document.getElementById('it-' + i + '-meta').textContent.includes('Ben Okafor is editing')", 3000, i), a.inner_text("#it-%s-meta" % i))
    bn.fill("#it-%s-edit" % i, "from ana, edited by ben")
    bn.press("#it-%s-edit" % i, "Enter")
    check("duo: the edit crosses over and the editing note clears", until(a, "(i) => document.getElementById('it-' + i + '-text').textContent === 'from ana, edited by ben' && !document.getElementById('it-' + i + '-meta').textContent.includes('editing')", 3000, i))
    # a remote re-render must not steal focus from the row I am on
    a.focus("#it-i-travel-done")
    add(bn, "while ana is focused")
    until(a, "() => [...document.querySelectorAll('.row-text')].some(x => x.textContent === 'while ana is focused')")
    check("duo: a remote change does not move my focus", a.evaluate("() => document.activeElement.id") == "it-i-travel-done", a.evaluate("() => document.activeElement.id"))
    # the row I am focused on is deleted by someone else
    bn.click("#it-i-travel-del")
    check("duo: if my focused row is deleted, focus moves to a neighbour", until(a, "() => !document.getElementById('it-i-travel')") and a.evaluate("() => document.activeElement && document.activeElement !== document.body"), a.evaluate("() => document.activeElement.tagName"))
    bn.close()
    check("duo: avatars hide again when the other person leaves", until(a, "() => document.getElementById('here').hidden", 3000))
    ctx.close()


def t_peers(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "peers")
    p.evaluate("() => { window.__stub.addPeer('peer_tab2', { uid: 'u_ana' }); }")
    p.wait_for_timeout(200)
    check("peers: my second tab is not a second person", p.is_hidden("#here"))
    p.evaluate("() => { for (const k of ['ben','chi','dev','mir']) window.__stub.addPeer('peer_' + k, { uid: 'u_' + k }); window.__stub.addPeer('peer_x1', { uid: 'u_x1' }); window.__stub.addPeer('peer_x2', { uid: 'u_x2' }); }")
    check("peers: five avatars and a +N chip", until(p, "() => document.querySelectorAll('#here .av').length === 6") and p.inner_text("#here .av-more").strip() == "+2", p.inner_text("#here"))
    check("peers: an unresolvable name falls back, never an id", "u_x1" not in p.evaluate("() => document.getElementById('here').outerHTML"))
    p.evaluate("() => window.__stub.addPeer('peer_bot', {}, 'agent')")
    p.evaluate("() => window.__stub.addPeer('peer_junk', { uid: { evil: 1 }, editing: '<img>' })")
    p.wait_for_timeout(200)
    check("peers: junk presence does not break the page", len(row_ids(p)) == 7)
    p.evaluate("() => window.__stub.setConnected(false)")
    p.wait_for_timeout(600)
    check("peers: a short connection blip is not shown", st(p) == "saved", st(p))
    check("peers: a real drop shows Offline", until(p, "() => document.getElementById('status').dataset.st === 'offline'", 4000), st(p))
    p.evaluate("() => window.__stub.setConnected(true)")
    check("peers: and it recovers", until(p, "() => document.getElementById('status').dataset.st === 'saved'", 3000))
    ctx.close()


def t_fromcache(b):
    ctx = new_ctx(b)
    page = ctx.new_page()
    watch(page, "fromcache")
    page.goto(BASE + "/test.html?fromcache&empty")
    until(page, "() => document.getElementById('status').dataset.st !== 'boot'", 6000)
    page.wait_for_timeout(120)
    check("fromcache: a cached empty answer does NOT say 'nothing here'", page.is_hidden("#empty") and page.is_visible("#loading"))
    check("fromcache: the definitive answer does", until(page, "() => !document.getElementById('empty').hidden", 3000))
    ctx.close()

    ctx = new_ctx(b)
    p = open_page(ctx, "test.html?fromcache&uid=u_ana", "fromcache-votes")
    # the cached first answer shows one row and hides my votes doc; the definitive one brings the rest
    check("fromcache: the full list arrives", until(p, "() => document.querySelectorAll('#list > li').length === 7", 4000))
    p.click("#it-i-retro-vote")
    check("fromcache: a vote after a cached miss MERGES, it does not overwrite my doc", until(p, "() => ((window.__stub.raw('votes/u_ana') || {}).picks || {})['i-retro'] === true", 4000) and raw(p, "votes/u_ana")["picks"].get("i-agenda") is True, raw(p, "votes/u_ana"))
    ctx.close()


def t_xss(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "xss")
    evil = "<img src=x onerror=window.__pwned=1><script>window.__pwned=1</script>"
    p.evaluate("(t) => window.__stub.remoteSet('items/i-evil', { text: t, done: false, order: 1, by: 'u_ana', at: 1 })", evil)
    until(p, "() => !!document.getElementById('it-i-evil')")
    check("xss: markup in stored text is shown as text", p.inner_text("#it-i-evil-text").strip() == evil and p.evaluate("() => !window.__pwned && !document.querySelector('#list img')"))
    p.evaluate("() => window.__stub.remoteSet('items/i-long', { text: 'x'.repeat(5000), done: false, order: 2, by: '<b>', at: 'soon' })")
    until(p, "() => !!document.getElementById('it-i-long')")
    check("xss: over-long text is cut, bad fields are dropped", len(p.inner_text("#it-i-long-text").strip()) == 200)
    check("xss: no sideways scroll from a long unbroken word", no_hscroll(p))
    ctx.close()


def t_export(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "export")
    p.evaluate("() => window.__stub.remoteSet('items/i-formula', { text: '=HYPERLINK(\"http://x\",\"click\")', done: false, order: 1, by: 'u_ana', at: 1700000000000 })")
    until(p, "() => !!document.getElementById('it-i-formula')")
    p.click("#export-btn")
    check("export: Save reports success", until(p, "() => document.getElementById('export-msg').textContent.includes('Saved shortlist.csv')"), p.inner_text("#export-msg"))
    call = p.evaluate("() => window.__stub.downloads.calls[0]")
    lines = call["data"].split("\r\n")
    check("export: filename and header", call["filename"] == "shortlist.csv" and lines[0] == "Item,Status,Votes,Added by,Added", lines[0])
    check("export: a formula cell is neutralised", lines[1].startswith("\"'=HYPERLINK("), lines[1])
    check("export: names, not ids; votes as numbers", "Ben Okafor" in call["data"] and "u_ben" not in call["data"] and ",Open,3,Ben Okafor," in call["data"], lines[3])
    check("export: one line per item, CRLF, trailing newline", len(lines) == 10 and lines[-1] == "", len(lines))
    p.evaluate("() => { window.__stub.downloads.mode = 'declined'; }")
    p.click("#export-btn")
    check("export: a declined save is a normal outcome", until(p, "() => document.getElementById('export-msg').textContent.includes('Save cancelled')"), p.inner_text("#export-msg"))
    p.evaluate("() => { window.__stub.downloads.mode = 'unavailable'; }")
    p.click("#export-btn")
    check("export: a failed save points at Copy", until(p, "() => document.getElementById('export-msg').textContent.includes('Use Copy instead')"), p.inner_text("#export-msg"))
    check("export: no toast or console noise for any of that", not toasts(p), toasts(p))
    ctx.close()

    ctx = b.new_context(viewport={"width": 1280, "height": 800}, permissions=["clipboard-read", "clipboard-write"])
    p = open_page(ctx, "test.html?nodownloads", "export-copy")
    check("export: without downloads the button says Copy", p.inner_text("#export-btn").strip() == "Copy as CSV" and p.is_hidden("#copy-btn"))
    p.click("#export-btn")
    check("export: Copy reports success", until(p, "() => document.getElementById('export-msg').textContent.includes('Copied as CSV')"), p.inner_text("#export-msg"))
    clip = p.evaluate("() => navigator.clipboard.readText()")
    check("export: the clipboard holds the CSV", clip.startswith("Item,Status,Votes"), clip[:60])
    ctx.close()


def t_keyboard(b):
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "keyboard")
    p.focus("#add-input")
    p.keyboard.type("typed with keys")
    p.keyboard.press("Enter")
    check("keyboard: Enter adds", until(p, "() => [...document.querySelectorAll('.row-text')].some(x => x.textContent === 'typed with keys')"))
    i = id_of(p, "typed with keys")
    p.focus("#it-%s-done" % i)
    p.keyboard.press("Space")
    check("keyboard: Space ticks", until(p, "(p) => (window.__stub.raw(p) || {}).done === true", 3000, "items/" + i))
    check("keyboard: focus stays on the checkbox after the re-render", p.evaluate("() => document.activeElement.id") == "it-%s-done" % i, p.evaluate("() => document.activeElement.id"))
    p.keyboard.press("Tab")
    check("keyboard: Tab goes to the text", p.evaluate("() => document.activeElement.id") == "it-%s-text" % i)
    p.keyboard.press("Enter")
    check("keyboard: Enter on the text starts an edit", p.evaluate("() => document.activeElement.id") == "it-%s-edit" % i)
    p.keyboard.press("Escape")
    check("keyboard: Escape leaves it, focus back on the text", p.evaluate("() => document.activeElement.id") == "it-%s-text" % i, p.evaluate("() => document.activeElement.id"))
    p.keyboard.press("Tab")
    p.keyboard.press("Tab")
    check("keyboard: Tab reaches vote then delete", p.evaluate("() => document.activeElement.id") == "it-%s-del" % i, p.evaluate("() => document.activeElement.id"))
    ring = p.evaluate("() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + ' ' + s.outlineWidth; }")
    check("keyboard: the focused control shows a real outline", ring.startswith("solid") and not ring.endswith(" 0px"), ring)
    p.keyboard.press("Enter")
    check("keyboard: deleting the focused row moves focus to a neighbour", until(p, "(i) => !document.getElementById('it-' + i)", 2000, i) and p.evaluate("() => document.activeElement && document.activeElement !== document.body && !!document.activeElement.id"), p.evaluate("() => document.activeElement.id"))
    # the Undo toast is reachable by keyboard
    tid = p.evaluate("() => { const t = document.querySelector('#toasts .toast'); return t ? t.id : null; }")
    p.focus("#%s-act" % tid)
    p.keyboard.press("Enter")
    check("keyboard: Undo works from the keyboard", until(p, "(i) => !!document.getElementById('it-' + i)", 2000, i))
    ctx.close()


def t_layout(b):
    for w, h in [(400, 800), (768, 900), (1440, 900)]:
        ctx = new_ctx(b, w, h)
        p = open_page(ctx, "test.html", "layout-%d" % w)
        p.evaluate("() => window.__stub.remoteSet('items/i-wide', { text: 'A long item that has to wrap onto a second line at phone width without pushing the vote button off the screen', done: false, order: 1, by: 'u_chi', at: 1 })")
        until(p, "() => !!document.getElementById('it-i-wide')")
        check("layout %d: no sideways scroll" % w, no_hscroll(p))
        gut = p.evaluate("() => { const r = document.querySelector('.app main').getBoundingClientRect(); return [r.left, window.innerWidth - r.right]; }")
        check("layout %d: at least a 16px gutter" % w, gut[0] >= 15.5 and gut[1] >= 15.5, gut)
        small = p.evaluate("() => [...document.querySelectorAll('button, input[type=text]')].filter(e => e.offsetParent && !e.closest('#toasts')).map(e => [e.id, Math.round(e.getBoundingClientRect().height)]).filter(x => x[1] < 28)")
        check("layout %d: no tiny touch targets" % w, not small, small)
        p.screenshot(path=os.path.join(HERE, "shots", "layout-%d.png" % w), full_page=True)
        ctx.close()
    ctx = b.new_context(viewport={"width": 400, "height": 800}, color_scheme="dark")
    p = open_page(ctx, "test.html", "layout-dark")
    bg = p.evaluate("() => getComputedStyle(document.body).backgroundColor")
    check("layout: dark scheme is applied from the system setting", bg == "rgb(27, 38, 49)", bg)
    p.screenshot(path=os.path.join(HERE, "shots", "layout-dark.png"))
    p.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")
    bg = p.evaluate("() => getComputedStyle(document.body).backgroundColor")
    check("layout: data-theme=light wins over a dark system", bg == "rgb(236, 240, 241)", bg)
    ctx.close()
    ctx = new_ctx(b)
    p = open_page(ctx, "test.html", "layout-forced-dark")
    p.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
    bg = p.evaluate("() => getComputedStyle(document.body).backgroundColor")
    check("layout: data-theme=dark wins over a light system", bg == "rgb(27, 38, 49)", bg)
    ctx.close()


def t_bootfail(b):
    ctx = new_ctx(b)
    page = ctx.new_page()          # not watched: the broken import is the point
    page.route("**/js/list.js", lambda r: r.abort())
    page.goto(BASE + "/test.html")
    check("bootfail: a module that fails to load shows the notice", until(page, "() => !document.getElementById('bootfail').hidden", 6000))
    ctx.close()


def t_static(b):
    js = {}
    for f in sorted(os.listdir(os.path.join(HERE, "js"))):
        js[f] = open(os.path.join(HERE, "js", f), encoding="utf-8").read()
    strip = lambda s: re.sub(r"(?<!:)//[^\n]*", "", re.sub(r"/\*.*?\*/", "", s, flags=re.S))
    bad = [f for f, s in js.items() if re.search(r"(?<![\w.])(alert|confirm|prompt)\s*\(", strip(s))]
    check("static: no alert/confirm/prompt calls", not bad, bad)
    bad = [f for f, s in js.items() if f != "caps.js" and "window.claude" in strip(s)]
    check("static: only caps.js touches window.claude", not bad, bad)
    bad = [f for f, s in js.items() if f != "store.js" and re.search(r"caps\.db|loadCap\(\s*[\"']db", strip(s))]
    check("static: only store.js touches db", not bad, bad)
    bad = [f for f, s in js.items() if f != "presence.js" and re.search(r"caps\.room|loadCap\(\s*[\"']room", strip(s))]
    check("static: only presence.js touches room", not bad, bad)
    bad = [f for f, s in js.items() if re.search(r"\.innerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function", strip(s))]
    check("static: no innerHTML, eval or document.write", not bad, bad)
    bad = [f for f in ("model.js", "csv.js") if re.search(r"\bdocument\b|\bwindow\b|from \"\./", strip(js[f]))]
    check("static: model.js and csv.js are pure (no DOM, no app imports)", not bad, bad)
    idx = open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
    check("static: index.html has no doctype/html/head/body tags", not re.search(r"<!doctype|<html[\s>]|<head[\s>]|<body[\s>]", idx, re.I))
    t = re.search(r"<title>(.*?)</title>", idx)
    check("static: title is a short name", t and 1 <= len(t.group(1).split()) <= 4 and "-" not in t.group(1) and ":" not in t.group(1), t and t.group(1))
    check("static: the fallback style sits above the stylesheet links", idx.index("<style>") < idx.index('rel="stylesheet"'))
    css = open(os.path.join(HERE, "css", "app.css"), encoding="utf-8").read()
    check("static: no 100vh", "100vh" not in idx and "100vh" not in css)
    ext = re.findall(r"(?:src|href)=\"(https?://[^\"]+)\"", idx)
    check("static: only Google Fonts is loaded from outside", all(u.startswith("https://fonts.googleapis.com") or u.startswith("https://fonts.gstatic.com") for u in ext), ext)
    lits = re.findall(r"#[0-9a-fA-F]{3,8}\b|rgba?\(", strip(css))
    check("static: app.css uses tokens only (no literal colours)", not lits, lits[:6])
    bad = re.findall(r"[^{}]*\{[^{}]*outline\s*:\s*(?:none|0)\b[^{}]*\}", strip(css))
    check("static: no bare outline:none", not bad, bad[:2])
    ids = re.findall(r"\sid=\"([^\"]+)\"", idx)
    check("static: ids are unique", len(ids) == len(set(ids)), [i for i in ids if ids.count(i) > 1][:5])
    used = set()
    for s in js.values():
        used.update(re.findall(r"\$\(\"([A-Za-z0-9_-]+)\"\)", s))
    missing = sorted(u for u in used if u not in ids)
    check("static: every $(\"id\") the scripts ask for exists in index.html", not missing, missing)
    imports = set()
    for f, s in js.items():
        imports.update(re.findall(r"from \"\./([A-Za-z0-9_.-]+)\"", s))
    check("static: every imported module exists", all(i in js for i in imports), sorted(i for i in imports if i not in js))
    caps = json.load(open(os.path.join(HERE, "capabilities.json")))
    asked = set()
    for s in js.values():
        asked.update(re.findall(r"loadCap\(\s*\"([a-z]+)\"", s))
    check("static: capabilities.json declares exactly what the scripts load", sorted(caps.keys()) == sorted(asked), [sorted(caps.keys()), sorted(asked)])
    seed = os.path.join(HERE, "seed", "manifest.json")
    if os.path.exists(seed):
        m = json.load(open(seed))
        blob = "".join(open(e["file"]).read() for e in m)
        check("static: seed holds no person ids and fits one batch", len(m) <= 50 and not re.search(r"\"u_[a-z]+\"|\"p-[a-z]+\"", blob), len(m))


TESTS = [t_boot, t_nohost, t_items, t_votes, t_clear_done, t_prefs, t_fail_retry, t_errors, t_readonly, t_rules,
         t_two_people, t_peers, t_fromcache, t_xss, t_export, t_keyboard, t_layout, t_bootfail, t_static]


def main():
    make_test_html()
    os.makedirs(os.path.join(HERE, "shots"), exist_ok=True)
    want = set(sys.argv[1:])
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for t in TESTS:
            if want and t.__name__ not in want and t.__name__[2:] not in want:
                continue
            print("\n== " + t.__name__)
            try:
                t(b)
            except Exception as e:
                check(t.__name__ + ": ran to the end", False, repr(e)[:400])
        b.close()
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
