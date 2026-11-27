# Testing: a local host stub and a browser suite

**When to use:** before every publish. The real host cannot be scripted (`host-verification.md`), so
everything provable is proved locally first.

**Copy from:** `boilerplate/starter/_stub.js` (313 lines) and `test_app.py` (730 lines, 19 tests, 191 checks).

```bash
cd <app-dir> && python3 -m http.server 8791 &
python3 test_app.py                 # everything
python3 test_app.py errors rules    # a subset, names without the t_ prefix
```

`test_app.py` writes `test.html` from `index.html`: it adds the charset meta the host
normally supplies (the starter's `app.css` carries its own `[hidden]` reset for the same reason), and swaps the module tag for one that awaits `_stub.js` **then** `js/main.js`
(a module stub with top-level await, so `window.claude` exists before the app's first line runs).

> Design guidance often says not to build a test loop for a page. That advice is for one-file pages. A
> multi-file shared app is the exception: rules, retries and two-person flows cannot be checked by eye.

## What the stub must imitate

A stub that is kinder than the host proves nothing. `_stub.js` reads the app's own `capabilities.json` and:

| Behaviour | Why it matters |
|---|---|
| Enforces the `db` rules, `{self}` and the private subtree, at `?level=` | The only local proof that the rules do what you meant. |
| `update()` on a missing doc rejects; `set()` replaces; nested objects merge; arrays replace | The first-vote bug lives here (`write-queue.md`). |
| Applies a write **after** its latency | Optimistic UI is only tested if the echo is late. |
| `?fromcache`: a cached snapshot first, the definitive one later | Catches "empty list, so seed defaults" (`db-subscriptions.md`). |
| `peers()` is synchronous; `onPeers` gives `{peers, joined, left, updated}` | `presence.md`. |
| `profiles()` returns a Record, `name` can be `""` | An array-returning stub hides a crash. |
| `sample` streams whole-text-so-far, logs the opts of every call, scripts errors and partial text | Proves `cache:false` on retry and the cool-down. |
| `claude.use()` never resolves synchronously; `?nodb ?noroom ?nouser ?nosample ?nodownloads` return null | Every capability can be absent. |

URL switches: `?uid= ?level=view|interact|admin|owner ?ch= ?latency= ?fromcache ?join ?empty ?prefs ?cannull`
plus the five `?no…` above. Defaults: `u_ana`, `interact`, 25 ms. `?prefs` is the returning-viewer switch.

`window.__stub` hooks: `raw(path)`, `paths(prefix)`, `counts`, `log`, `downloads`, `sampleCalls`;
`setLatency(ms)`, `failNext(code, prefix, times, op)`, `clearFails()`, `failSubs(code)`;
`remoteSet/remoteMerge/remoteDelete`; `addPeer/updatePeer/removePeer/setConnected`;
`sampleFail(code, partial)`, `setSampleText`, `setSampleChunkMs`.

**When you copy the starter, only `seed()` in `_stub.js` knows your data.** Rewrite that and nothing else.

## Four rules for the suite

1. **Wait with `until(...)`, never `sleep`.** The stub applies writes late on purpose.
2. **Any console error fails the run.** A caught-and-logged exception is still a bug.
3. **Select by id** (`#it-<id>-done`). Text and order change; ids are the contract (`rendering.md`).
4. **One browser context per scenario.** Two people = two contexts on one `?ch=` channel.

## Playwright gotchas

| Symptom | Cause | Fix |
|---|---|---|
| `check()` times out | The row is removed when ticked, so the "is it checked" confirm never lands | `click()`, then `until` the row is gone |
| A write-collapsing test sees two writes | 25 ms latency: the first write finished before the second began | `__stub.setLatency(400)` first |
| The sample test reads a half-finished state | The stub waits one more chunk after the last text | `until` the control state, not the text |
| A structure check flags `<header>` | The regex `<head` matches it | `<head[\s>]` |
| Checkboxes are white in dark mode in screenshots | No `color-scheme` in the theme blocks | `page-contract.md` |

## Mutation-check the tests

A green suite proves nothing until it has been seen red. Before trusting a new test, break the thing it
guards (delete the revert, drop the `cache:false`, loosen a rule in `capabilities.json`) and watch it
fail. Tests that stayed green in the example apps were the always-true ones (`examples/README.md`).

✓ Test the refusal paths at `?level=view` and with `failNext("invalid_argument", …)`, `("resource_exhausted", …)`, `("quota_exceeded", …)`.
✓ Keep `static`: it greps the source for the module boundaries (only `caps.js` touches `window.claude`, only `store.js` touches `db`, no `innerHTML`, pure `model.js`). Run `scripts/validate_page.py` beside it.
✗ Asserting on toast text alone. Assert on `__stub.raw(path)`: what is stored is the truth.
✗ Publishing on green local tests and calling it verified. Local green means "ready for the host check".

**VERIFY:** `python3 test_app.py` ends `191 passed, 0 failed` on the untouched starter (192 once `node mkseed.mjs` has made `seed/`: the `static` test then checks the seed too).

**See also:** `seeding-and-rule-checks.md`, `host-verification.md`.
