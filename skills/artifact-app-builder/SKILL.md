---
name: artifact-app-builder
description: Build multi-file, multiplayer "app" artifacts on the artifact runtime capabilities (db, room, user, sample, downloads, assets, mcp) - trackers, boards, polls, surveys, planners, chat, editors that several people use at once and that keep their data. Ships a tested starter app, drop-in modules, a local host stub with a Playwright suite, and validator scripts. Use when a request needs shared or persistent state, presence, per-person data, access rules, or more code than one HTML file should hold. Can package the finished app as a reusable artifact type. Not for a one-off page, a chart, or a document.
---

# Artifact App Builder

## Overview

An "app" artifact is a small web app published as an artifact: ES modules under `js/`, CSS under `css/`,
a declared set of runtime capabilities, and data that lives in the artifact's own database.

This skill is **a starter you copy, not a recipe you retype**:

- **Starter app** (`references/boilerplate/starter/`, 12 modules, 1,221 lines of JS): a shared shortlist with votes, presence, names, CSV export, offline/read-only handling. 191 checks pass against it as shipped.
- **Drop-ins** (`references/boilerplate/dropins/`): Ask Claude, a code sandbox, six ready rule sets.
- **Test kit**: `_stub.js` imitates the host; `test_app.py` drives two people, failures, read-only, XSS, keyboard, 400px.
- **Scripts**: `validate_page.py` (44 rules), `mkfiles.py` (the publish call), `mk_runner_src.py`.
- **Patterns** (`references/patterns/`, 19 files of 40 to 80 lines): one topic each. Read the one you need.

**When to use this skill:**
- "Shared", "collaborative", "my team", "everyone can vote/add/edit", "who's here"
- Data must survive a reload, or differ per person, or be hidden from some people
- The build will pass about 400 lines, or needs tests to be trusted

**When not to:** a single-viewer page, a report, a calculator. Build that as a plain page.
If the `artifact-design` and `artifact-capabilities` skills are available in your session, load them too: this skill builds on both and repeats neither. If they are not, this skill and its patterns are enough to build and publish an app.

## Quick Start

"A lunch-spot poll for my team": that is the starter with different words.

```bash
cp -r references/boilerplate/starter lunch && cd lunch
# 1. state.js: APP = "lunch"          2. model.js: cleanItem(), sampleDocs()
# 3. index.html: <title>, headings    4. capabilities.json: keep as is (votes/{self})
python3 ../scripts/validate_page.py .            # 0 errors
python3 -m http.server 8791 & python3 test_app.py   # N passed, 0 failed
python3 ../scripts/mkfiles.py . --call           # paste into Artifact
node mkseed.mjs                                  # then ArtifactData batch
```

**Key boilerplate used:** `starter/` whole; `dropins/capabilities/one-doc-per-person.json` is the same rule set, annotated.

## Build Process

Six gates, plus an optional seventh. Each ends in a **VERIFY** you can run. Do not pass a gate on belief.

### Gate 1: Decide the data before the screens

```
□ WHAT docs exist? (collection, id, fields, who writes each)
□ WHO may read and write each collection? (view / interact / admin / owner / only its author)
□ WHAT does the platform refuse here? (two-person privacy, limiting the owner, trusted authorship)
```

Read `patterns/db-rules.md`; pick the closest file in `dropins/capabilities/`. If the request needs
something in the "cannot do" list of `patterns/pitfalls.md`, say so now, not at hand-off.

**VERIFY:** every collection has one row in a table of path, reader, writer; every `{self}` path is the last segment.

### Gate 2: Copy the starter, change the model first

Copy `starter/`. Edit in this order: `state.js` (`APP`, `CFG`) → `model.js` (cleaners, `sampleDocs`) →
`capabilities.json` → `store.js` actions → views → `index.html`. Keep the module boundaries
(`patterns/architecture.md`): only `caps.js` touches `window.claude`, only `store.js` touches `db`,
only `presence.js` touches `room`, `model.js` stays pure.

**VERIFY:** `python3 test_app.py static` passes.

### Gate 3: Add features as modules

One view module per surface, wired in `main.js` `boot()` before `initStore()`. For Ask Claude or a
sandbox, follow the numbered wiring in `dropins/README.md`; do not rewrite them.

**VERIFY:** `python3 scripts/validate_page.py <app-dir>` prints 0 errors. Fix warnings or be able to say why not.

### Gate 4: Test against the stub

Extend `seed()` in `_stub.js` and the scenarios in `test_app.py` for your docs (`patterns/testing.md`).
Any console error fails the run. See each new test fail once before trusting it.

**VERIFY:** `python3 test_app.py` ends `N passed, 0 failed`, including `two_people`, `fail_retry`, `readonly`, `xss`, `keyboard`, `layout`.

### Gate 5: Publish, seed, check the rules

`mkfiles.py --call` → `Artifact` (`patterns/publishing.md`). `node mkseed.mjs` → `ArtifactData` batch.
Then one allowed and one refused call per rule with `as_level` (`patterns/seeding-and-rule-checks.md`):
the owner bypasses every rule, so opening the page yourself proves nothing.

**VERIFY:** a written matrix of path, level, expected, observed.

### Gate 6: Look at it on the host, then report honestly

Wait 10 s, screenshot, drive it by keyboard (`patterns/host-verification.md`).

**VERIFY:** the hand-off has three lists: observed on the host, proved locally only, not checked.

### Gate 7 (optional): Package it as an artifact type

Offer this at hand-off: "Want this as an artifact type, so anyone can make new ones from it?"
An artifact type is the app's code as a template, plus a `SKILL.md` that tells Claude how to fill a new
instance. Each instance keeps its own content; the code is shared. Follow `patterns/artifact-type.md`.

**VERIFY:** the package has `SKILL.md` at its root with `name` and `description` frontmatter, the template
under `artifact-type/`, and a content folder an instance writes to. You return it to the person as a file.

## Core Patterns

### Pattern 1: Capabilities load late and may be absent

**When to use:** every app. `claude.use()` never resolves in the first synchronous run and resolves `null` with no host.

```js
import { loadCap, caps } from "./caps.js";
const db = await loadCap("db");          // namespace, or null: render the local-only mode
```

✓ Views start first, `initStore()` last, nothing awaits it: the page is usable while capabilities load.
✗ `const db = await window.claude.use("db")` at the top of a module: a blank page for 10 s with no host.

**Full boilerplate:** `starter/js/caps.js` (36 lines), `starter/js/main.js` (37 lines)
**See detailed guide:** `patterns/capabilities.md`

### Pattern 2: Rules are the only access control

**When to use:** anything per person, owner-curated, or hidden.

```json
{ "path": "votes",        "read": "view", "write": "owner" },
{ "path": "votes/{self}", "write": "interact" }
```

✓ One doc per person under `{self}`; derive counts at render time.
✗ A shared `votes` map everyone updates: any viewer can change anyone's vote.
✗ Hiding in the UI what the rules let people read.

**Full boilerplate:** `dropins/capabilities/` (six files + README, 43 lines)
**See detailed guide:** `patterns/db-rules.md`

### Pattern 3: Optimistic write queue

**When to use:** every write. Show it at once, save behind, retry, revert only on a real refusal.

```js
const kind = classify(err.code);   // denied | busy | full | off | transient
```

✓ `resource_exhausted` is **busy**: retry it. ✓ `set()` for the first write of a doc; `update()` needs it to exist.
✗ Reverting on any error. ✗ Expecting a field-delete, increment or server timestamp: there are none.

**Full boilerplate:** `starter/js/store.js` (405 lines)
**See detailed guide:** `patterns/write-queue.md`, `patterns/db-subscriptions.md`

### Pattern 4: Everything stored is hostile text

**When to use:** every read, every render, every export, every prompt.

```js
const it = cleanItem(id, snapshotData);     // model.js: shape, types, lengths, or null
el("span", { text: it.text });              // state.js: textContent, never innerHTML
```

✓ Clean on the way in **and** out. ✓ Neutralise CSV cells (`csv.js`). ✓ Fence stored text in prompts (`prompt.js`).
✗ `innerHTML` anywhere. The `static` test fails on it.

**Full boilerplate:** `starter/js/model.js` (107 lines), `starter/js/csv.js` (30 lines), `dropins/ask-claude/prompt.js` (86 lines)
**See detailed guide:** `patterns/rendering.md`, `patterns/exports.md`, `patterns/prompt-fencing.md`

### Pattern 5: Presence is decoration, db is truth

**When to use:** "who's here", typing, cursors, soft locks.

✓ Everything a late joiner needs is in `db`. ✓ 2 s blip guard on `onConnection`. ✓ Clean peers like any other input.
✗ State that exists only in `room`. ✗ Treating a soft lock as a lock: presence is forgeable.

**Full boilerplate:** `starter/js/presence.js` (74 lines), `starter/js/people.js` (63 lines)
**See detailed guide:** `patterns/presence.md`, `patterns/people.md`

### Pattern 6: The page contract

**When to use:** `index.html` and both CSS files.

✓ No doctype/html/head/body. `<title>` of 2 to 4 words. Inline fallback `<style>` above the stylesheet links.
✓ Three-state theme tokens with `color-scheme` in each block. Works at 400px with a 16px gutter.
✗ `alert`/`confirm`/`prompt` (use `dialogs.js`). ✗ `<a download>` (use `downloads`). ✗ `100vh`. ✗ bare `outline: none`.

**Full boilerplate:** `starter/index.html` (63 lines), `starter/css/tokens.css` (81 lines), `starter/js/dialogs.js` (79 lines)
**See detailed guide:** `patterns/page-contract.md`

## Advanced Patterns

| Pattern | Copy | Guide |
|---|---|---|
| Ask Claude: streamed, Stop, Try again, cool-down, hidden when denied | `dropins/ask-claude/` (5-step wiring) | `patterns/ask-claude.md` |
| Run code a viewer typed: worker → blob → frame → none | `dropins/sandbox/` (5-step wiring) | `patterns/sandbox.md` |
| Hidden until reveal; sealed answers with public receipts | `dropins/capabilities/sealed-answers.json` | `patterns/db-rules.md` |
| Drag gestures, canvas, block editors, threads | not included (notes only) | `references/examples/README.md` |

## Routing: doing X → read → copy

| Doing | Read | Copy or run |
|---|---|---|
| Packaging the app as an artifact type | `artifact-type.md` | the app folder → `SKILL.md` + `artifact-type/` + `project/` |
| Splitting into modules, boot order, events | `architecture.md` | `starter/js/main.js`, `state.js` |
| HTML shell, tokens, focus, 400px | `page-contract.md` | `starter/index.html`, `css/` |
| Declaring or loading a capability | `capabilities.md` | `starter/js/caps.js` |
| Who can read or write what | `db-rules.md` | `dropins/capabilities/*.json` |
| Live lists, `fromCache`, the 64-subscription budget | `db-subscriptions.md` | `starter/js/store.js` |
| Saving, retry, revert, read-only | `write-queue.md` | `starter/js/store.js` |
| Avatars, typing, soft locks | `presence.md` | `starter/js/presence.js` |
| Names, mentions, a people picker | `people.md` | `starter/js/people.js` |
| Rendering stored text, focus, routes | `rendering.md` | `starter/js/list.js`, `state.js` `el()` |
| CSV/JSON export, import | `exports.md` | `starter/js/csv.js`, `exporter.js` |
| An AI button | `ask-claude.md`, `prompt-fencing.md` | `dropins/ask-claude/` |
| Running untrusted code | `sandbox.md` | `dropins/sandbox/`, `scripts/mk_runner_src.py` |
| Local tests, the stub | `testing.md` | `starter/_stub.js`, `test_app.py` |
| The publish call, republishing | `publishing.md` | `scripts/mkfiles.py` |
| Demo data, proving the rules | `seeding-and-rule-checks.md` | `starter/mkseed.mjs` |
| Checking the live page, the hand-off | `host-verification.md` | - |
| A symptom you cannot place | `pitfalls.md` | - |

## User Intent Mapping

| Request shape | Patterns needed | Start from | Approx. size |
|---|---|---|---|
| "Shared list / tracker / checklist" | 1, 3, 4, 6 | starter, `shared-list.json` | 1,200 lines |
| "Poll / vote / RSVP / sign-up" | + 2 | starter as is | 1,300 |
| "Planning poker / quiz / sealed bids" | + 2 (hidden until reveal), 5 | starter + Facedown example | 2,300 |
| "Survey only I can read" | + 2 (sealed, root rule), Ask Claude | `sealed-answers.json` + Sounding Line | 2,400 |
| "Roadmap / kanban / timeline we drag" | + 5 (soft locks), import/export | starter + Slipway example | 3,000 |
| "Team chat / comments / activity feed" | + windowed subscriptions, mentions | starter + Backchannel example | 3,500 |
| "Whiteboard / wiki / workflow runner" | everything; sandbox for the last | the matching example | 2,500+ |
| "DMs" / "private to two people" / "only my team sees" | **not possible**: say so (`pitfalls.md`) | - | - |

## Anti-patterns

| Bad | Good |
|---|---|
| One 3,000-line `index.html` | Modules with one owner each for `claude`, `db`, `room` |
| Retyping the queue from memory | Copy `store.js`; change the actions at the bottom |
| "It validated, so the rules work" | One allowed and one refused `as_level` call per rule |
| Testing as the owner | The stub's `?level=view`, then `as_level` on the live artifact |
| Republishing by file path after a context break | `list` → `read` → publish with `url` |
| Seeding votes with invented people | Seed shared docs only |
| "Verified" for what only the stub saw | Three lists in the hand-off |

## Validation

```bash
python3 scripts/validate_page.py <app-dir> [--strict] [--json]   # exit 0 clean, 1 errors, 2 usage
python3 scripts/mkfiles.py <app-dir> --call | --list             # the publish call; skips the test kit
python3 scripts/mk_runner_src.py <app-dir> [--check]             # after every runner.js edit
cd <app-dir> && python3 -m http.server 8791 & python3 test_app.py [names]
cd references/boilerplate/dropins && python3 test_dropins.py [--quick] && node ask-claude/prompt.test.mjs
```

Expected on the untouched skill: validator 0 errors 0 warnings; starter `191 passed, 0 failed` (192 once `node mkseed.mjs` has made `seed/`, which adds a seed check);
drop-ins `68 passed, 0 failed`; prompt `28 passed, 0 failed`. Tests need Python Playwright with Chromium.

**Before delivery:**
```
□ validate_page.py: 0 errors          □ test_app.py: 0 failed, new tests seen red once
□ Rule matrix observed with as_level   □ Seeded with shared docs only
□ Opened on the host after 10 s, keyboard pass     □ Hand-off names what was not checked
```

## Troubleshooting

**Error:** the page is blank on the host but fine locally
**Cause:** judged before `claude.use()` resolved, or a module is missing from `files`
**Fix:** wait 10 s. If `#bootfail` shows, diff `mkfiles.py --list` against `list scope:"files"`.

**Error:** `[caps-shape]` on `sample`, or Ask Claude never appears
**Cause:** `"sample": true`
**Fix:** `"sample": {}`

**Error:** `[db-rules-self-prefix]`, or the publish is refused over rules
**Cause:** the rule at the prefix of a `{self}` rule sets only one of `read`/`write`
**Fix:** set both on the prefix rule (`patterns/db-rules.md`)

**Error:** a new person's first save fails, later ones work
**Cause:** `update()` on a doc that does not exist
**Fix:** `set()` first; the starter's queue does this (`patterns/write-queue.md`)

**Error:** edits revert under load
**Cause:** `resource_exhausted` handled as a refusal
**Fix:** it is `busy` in `classify()`: retry with backoff

**Error:** the list flashes empty, or defaults overwrite real data
**Cause:** acted on a `fromCache` snapshot
**Fix:** wait for the first server snapshot (`patterns/db-subscriptions.md`)

**Error:** `[runner-src-fresh]`
**Cause:** `runner.js` edited without regenerating
**Fix:** `python3 scripts/mk_runner_src.py <app-dir>`

**Error:** two artifacts with the same name
**Cause:** published without `url` after a context break
**Fix:** tell the person; keep working on the one they have open (`patterns/publishing.md`)

Anything else: `patterns/pitfalls.md`.

## Resources

```
references/
  patterns/            19 one-topic guides (see Routing); artifact-type.md is Gate 7
  boilerplate/
    starter/           index.html 63 · css/ tokens 81, app 106 · capabilities.json 11
      js/              caps 36 · csv 30 · dialogs 79 · exporter 63 · header 48 · list 160 · main 37
                       model 107 · people 63 · presence 74 · state 119 · store 405
      _stub.js 313 · test_app.py 730 (19 scenarios) · mkseed.mjs 36
    dropins/           README.md 75 (the wiring steps) · test_dropins.py 269
      ask-claude/      prompt.js 86 · assist.js 138 · assist-wiring.js 39 · snippet.html · snippet.css · prompt.test.mjs
      sandbox/         sandbox.js 112 · runner.js 74 · runner-src.js (generated)
      capabilities/    README.md 43 · shared-list · one-doc-per-person · owner-curated
                       sealed-answers · with-ask-claude · private-only
  examples/README.md   seven apps built this way: what each shows and its weaknesses (notes only, no source)
scripts/               validate_page.py 494 · mkfiles.py 67 · mk_runner_src.py 68
```

---

This file routes. Read one pattern file when you reach its topic, copy the module it names, and run
its VERIFY line. Do not load all 19 up front, and do not retype what the starter already has tested.
