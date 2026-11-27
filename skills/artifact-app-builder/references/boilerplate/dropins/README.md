# Drop-ins

Modules you add to a copy of `../starter/`. Each one is tested by `test_dropins.py`, which applies the
wiring steps below to a fresh copy of the starter and then runs the starter's own suite on the result.
If you change the steps here, change `assemble()` in that file to match.

| Drop-in | Adds | Capability | Pattern guide |
|---|---|---|---|
| `ask-claude/` | An "Ask Claude" button: streamed answer, Stop, Try again, cool-down | `"sample": {}` | `patterns/ask-claude.md`, `patterns/prompt-fencing.md` |
| `sandbox/` | Runs code a viewer typed, in a Worker or a locked iframe, with a time limit | none | `patterns/sandbox.md` |
| `capabilities/` | Six ready `capabilities.json` files | n/a | `patterns/db-rules.md` |

---

## ask-claude

**Files to copy into `js/`:** `prompt.js`, `assist.js`, `assist-wiring.js`

| File | Edit it? |
|---|---|
| `prompt.js` | No. Pure prompt builder: fences stored text, caps each line, keeps the prompt under the byte budget. |
| `assist.js` | Only the `NOTE` string (what the viewer is told is sent). |
| `assist-wiring.js` | **Yes. Rewrite `gather()` for your app.** It decides what is sent and what is asked. |

**Wiring:**

1. `capabilities.json`: add `"sample": {}`.
2. `index.html`: paste `snippet.html` inside `<main>`. In the starter it goes just above `<div class="export">`.
3. `css/app.css`: append `snippet.css`.
4. `js/main.js`: add two lines.
   ```js
   import { wireAssist } from "./assist-wiring.js";   // with the other imports
   wireAssist();                                      // inside boot(), before initPeople()
   ```
5. Publish with the new `capabilities` and the three new files in the `files` list.

**VERIFY:** `node ask-claude/prompt.test.mjs` prints `28 passed, 0 failed`.

---

## sandbox

**Files to copy into `js/`:** `sandbox.js`, `runner.js`, `runner-src.js`

| File | Edit it? |
|---|---|
| `runner.js` | Rarely. Runs inside the sandbox. ASCII only, no `import`/`export`. |
| `runner-src.js` | **Never by hand.** Generated: `python3 scripts/mk_runner_src.py <app-dir>` after every `runner.js` edit. |
| `sandbox.js` | Only `RUN_LIMIT_MS` and the `SANDBOX_COPY` strings. |

**Wiring:**

1. Boot: `import { detectSandbox, sandbox, SANDBOX_COPY, runCode } from "./sandbox.js";` then call
   `detectSandbox()` once. It sets `sandbox.mode` to `worker`, `blob`, `frame` or `none` and emits `"sandbox"`.
2. When the mode is `frame` or `none`, show `SANDBOX_COPY[sandbox.mode]` next to the Run button. Disable Run on `none`.
3. Run: `const { value, logs } = await runCode(code, plainInput, abortController.signal);`
   A failure rejects with a plain object `{ message, logs?, timeout?, cancelled? }`.
4. Code that came from the shared db was typed by someone else: show it and wait for a click before running it.
5. Publish with `js/runner.js` **and** `js/runner-src.js` in the `files` list (`scripts/mkfiles.py` adds them).

**VERIFY:** `python3 scripts/mk_runner_src.py <app-dir> --check` prints `ok`. After publishing, open the
artifact on the host and check which rung was picked: the local stub always picks `worker`, the host may not.

---

## Running the drop-in tests

```bash
cd references/boilerplate/dropins
python3 test_dropins.py            # drop-in checks, then the starter's full suite on the wired copy
python3 test_dropins.py --quick    # drop-in checks only
node ask-claude/prompt.test.mjs
```

Needs Python Playwright with Chromium. Expected: `68 passed, 0 failed`, then the starter suite with 0 failed.
