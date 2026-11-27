# Sandbox: running code the viewer (or someone else) typed

**When to use:** a formula cell, a transform step, a "run this snippet" node: any place the page executes code that is not yours.

**Copy from:** `boilerplate/dropins/sandbox/` (`sandbox.js` 112 lines, `runner.js` 74, `runner-src.js` generated).
Wiring steps: `boilerplate/dropins/README.md`. Needs no capability.

```js
import { detectSandbox, runCode, sandbox, SANDBOX_COPY } from "./sandbox.js";
await detectSandbox();                              // at boot: worker | blob | frame | none
if (sandbox.mode === "frame" || sandbox.mode === "none") note(SANDBOX_COPY[sandbox.mode]);
try { const { value, logs } = await runCode(code, input, ctl.signal); }   // 5 s limit (RUN_LIMIT_MS)
catch (e) { show(e.message); }                     // a plain object: {message, logs?, timeout?, cancelled?}
```

## The ladder

| Rung | How | Can a runaway loop be stopped? |
|---|---|---|
| `worker` | `new Worker(new URL("./runner.js", import.meta.url))` | Yes: `terminate()` |
| `blob` | Worker from a Blob of `RUNNER_SOURCE` | Yes |
| `frame` | `<iframe sandbox="allow-scripts">` with `srcdoc` | **No.** Warn the viewer; a loop freezes the tab. |
| `none` | nothing worked | Disable Run and say so. |

The host's CSP decides the rung, so **probe at boot** (`detectSandbox()` runs `1+1` down the ladder)
and never assume. The local stub always lands on `worker`; only the real host tells you the truth
(`host-verification.md`).

## Rules

| Rule | Why |
|---|---|
| The iframe never gets `allow-same-origin` | With it, the code can reach your page, its `db` handle and the viewer's session. |
| A fresh sandbox per run | State left by one run must not leak into the next person's code. |
| Code that came from `db` needs a **click** before it runs | Otherwise opening a shared doc runs a stranger's code. Auto-run only what this viewer typed this session. |
| The code gets ONE argument, `input`, of plain data | Never pass ids, tokens, DOM nodes or the `db` handle. |
| Results come back through JSON | Functions, cycles and class instances do not survive. The runner refuses them ("plain data") rather than returning `{}`. |
| The CSP already blocks the network; `runner.js` also strips `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts`, storage and a dozen more (`BLOCK`) | Two layers. Do not rely on the second alone. |

## The generated file

`runner.js` is shipped twice: as a file (worker rung) and as a string (blob and frame rungs).

```bash
python3 scripts/mk_runner_src.py <app-dir>           # writes js/runner-src.js
python3 scripts/mk_runner_src.py <app-dir> --check   # exit 1 if missing or stale
```

✓ Re-run it after **every** edit to `runner.js`. `validate_page.py` flags `[runner-source]` and `[runner-src-fresh]`.
✓ Keep `runner.js` ASCII-only, with no `import`/`export` and no literal closing script tag: it is inlined into `srcdoc`.
✗ Hand-editing `runner-src.js`.
✗ `eval` or `new Function` on the page itself, "just for small expressions". That code holds the viewer's `db` access.

**VERIFY:** `python3 test_dropins.py --quick` (each rung by name: value, logs, stripped globals, cannot read the page, syntax and thrown errors, non-plain results, time limit, endless loop killed, Stop).

**See also:** `host-verification.md`, `testing.md`.
