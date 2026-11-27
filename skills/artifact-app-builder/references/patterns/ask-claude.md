# Ask Claude: one model call from a button

**When to use:** summarise, draft, suggest, classify: anything where the page asks Claude about what is on screen.

**Copy from:** `boilerplate/dropins/ask-claude/` (`assist.js` 138 lines, `prompt.js` 86, `assist-wiring.js` 39,
`snippet.html`, `snippet.css`). Wiring steps: `boilerplate/dropins/README.md`. Declare `"sample": {}`.

```js
const sample = await loadCap("sample");            // a FUNCTION, or null
if (typeof sample !== "function") return;          // leave the button hidden
ctl = new AbortController();
const opts = { signal: ctl.signal, modelTier: "quick",
  onText: ({ text }) => { if (mine === runId) show(text); } };     // the WHOLE text so far: assign
if (fresh) opts.cache = false;                     // "Try again" must bypass the viewer's cache
const res = await sample(built.prompt, opts);
```

| Fact | Consequence |
|---|---|
| Every call is billed to the **viewer's** Claude usage | Only from a click. Never on load, in a loop, or on a timer. Say what is sent before they click (`NOTE`). |
| Answers are cached per viewer | "Try again" passes `cache: false`. A call with `tools` must omit `cache`. |
| `onText` gives `{text, delta}` | Assign `text`. Appending `text` doubles the output. |
| A failed call can carry partial text in `e.text` | Keep it on screen, offer Try again. |
| A stale call can still call back | Compare a `runId`; ignore callbacks from an older run. |
| The prompt is capped at 64 KiB of UTF-8 bytes | `prompt.js` budgets in bytes: `prompt-fencing.md`. |

## Errors

| Code | Reaction |
|---|---|
| `not_granted`, `sampling_disabled`, `not_declared`, `capability_disabled`, `capability_removed` | Not for this viewer. Hide the feature for the session. |
| `rate_limited` | 45 s cool-down. The timer only redraws the button; it never calls Claude. |
| `cancelled` | The viewer pressed Stop. Keep the partial text, focus Try again once it is visible. |
| `refused`, `empty_completion` | "Claude did not answer that." Offer Try again. |
| `session_expired` | "Reload the page to keep using this." |

## The one file you rewrite

`assist-wiring.js` `gather()` decides what is sent and what is asked. It returns the argument for
`buildPrompt()`: `{ role, task[], label, title, blocks: [{heading, lines}], keep: "first" }`, or null
when there is nothing to send (the button disables).

✓ Send what the viewer can already see. Names, not ids.
✗ Rendering the answer as HTML or Markdown-to-HTML. It is model output built from other people's text: `textContent`.
✗ Writing the answer to `db` automatically. Let the viewer press "Add to list", then run it through the cleaner.

**VERIFY:** `node ask-claude/prompt.test.mjs` (28 passed) and `python3 test_dropins.py --quick`.
