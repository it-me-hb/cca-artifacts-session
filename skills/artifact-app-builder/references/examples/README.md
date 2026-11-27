# Example apps

Seven multi-file apps built with these patterns (about 19,000 lines between them). Their source is
**not included**: these notes describe how each pattern grows under a real feature, so you can follow
the approach. Copy the **starter** to begin an app.

The four newer apps (Facedown, Sounding Line, Slipway, Backchannel) were built in the same shape as the
starter. The three older ones predate it: their structure is sound, but read "Known weaknesses" before
following them.

| Need | Open |
|---|---|
| Hidden-until-reveal, one doc per person | Facedown Estimates |
| Sealed answers, owner-curated content, a root rule | Sounding Line |
| Drag gestures with soft locks, people picker, import/export | Slipway Roadmaps |
| Append-heavy lists, threads, mentions, catch-up with Claude | Backchannel |
| A free canvas with pan/zoom, undo history, cursors | Draftmat Boards |
| A block editor, page tree, hash routes, assets | Fieldbook |
| Running untrusted code, an execution engine, `mcp` | Patchbay |

---

## Facedown Estimates (planning poker)

13 modules, about 2,350 lines · 190 checks

**Patterns demonstrated:** `db-rules.md` (`ballots/{self}`), `write-queue.md`, `presence.md` with a `reaction` topic, `people.md`, `exports.md`.
**Use case:** a group commits a private value, then everything is revealed at once.
**Complexity:** medium.
**Key techniques:**
- The chosen card lives in the voter's private `data/users/<id>/…` doc. The public `ballots/{self}` doc carries only "has voted" until the round is revealed, so the secret is real, not a face-down render.
- Reveal ordering: each client copies its own card into its public ballot only once the **saved** round doc says `revealed`, never on the optimistic local change (`db-rules.md`, "Hidden until reveal").
- `room` topic `reaction` opened to `interact` for emoji bursts; everything a late joiner needs is in `db`.
**When to reference:** voting, bidding, quizzes, retro "write first, show together".
**Known weaknesses:** a voter who closes the tab before reveal never publishes their card: only their own page can copy it out. Any interact-level peer can roll the round doc back. The owner can forge any ballot. A few test clauses are always true.

---

## Sounding Line (surveys)

16 modules, about 2,400 lines · 178 checks

**Patterns demonstrated:** `db-rules.md` (a root rule `""`, sealed `responses/{self}`, public `receipts/{self}`), `ask-claude.md`, `prompt-fencing.md`, `exports.md`, hash routes from `rendering.md`.
**Use case:** editors build a form; everyone answers once; only editors read the answers.
**Complexity:** medium-high. Six rules, three audiences.
**Key techniques:**
- Root write raised to `admin`, so the form itself is editor-only. Because the root is raised, `data/users/{self}` is declared explicitly.
- Two docs per answer: the sealed response (read `interact` for its author, `admin` for the collection) and a content-free receipt that lets the page show "12 answered" to everyone.
- The summary prompt fences free-text answers; this is where `prompt.js` came from.
**When to reference:** anything where some people must not read what others wrote.
**Known weaknesses:** anonymity is display-level (editors can read the doc ids). Open/closed is enforced client-side only. No drag reorder of questions. A view-level visitor sees the form until their first save is refused. Not independently reviewed.

---

## Slipway Roadmaps (timeline planner)

14 modules, about 3,100 lines · 180 checks

**Patterns demonstrated:** `write-queue.md` under drag load, `presence.md` soft locks, `people.md` (the `searchPeople` picker), `exports.md` with import, `ask-claude.md`.
**Use case:** bars on a timeline that several people drag at once.
**Complexity:** high. Pointer gestures, undo history, a draft layer over stored state.
**Key techniques:**
- `draft.js`: a gesture edits a local draft; one write on release. Presence carries "I am dragging X" so others see a soft lock.
- Default `db` rules (`"db": {}`): everything shared, nothing per person. The simplest rule set that works.
- JSON export/import through the model cleaners.
**When to reference:** any direct-manipulation editor on shared docs.
**Known weaknesses:** import keeps the file's ids (it should mint new ones, `exports.md`). Forged drag presence can hold a soft lock. An `invalid_argument` on a parent update is ignored silently. The toolbar wraps to five rows at 400px.

---

## Backchannel (team chat)

20 modules, about 3,550 lines

**Patterns demonstrated:** `db-subscriptions.md` (windowed, append-heavy), `db-rules.md` (`reacts/{self}`), `people.md` mentions, `presence.md` typing, `ask-claude.md` catch-up, `rendering.md` gates (`canPost` separate from `canShare`).
**Use case:** channels, threads, reactions, pins, a finder, "catch me up".
**Complexity:** high.
**Key techniques:**
- Reactions are one doc per person per message under `{self}`; counts are derived at render time.
- The catch-up prompt uses `keep: "last"`: a chat wants the newest lines to survive the budget.
- Subscription budget: one windowed query per open channel, not one per message.
**When to reference:** feeds, comments, activity logs, anything that only grows.
**Known weaknesses:** **no DMs**: the platform has no two-person privacy (`pitfalls.md`). A message's `by` is forgeable. No attachments. Not verified on the host. No `color-scheme` in its tokens.

---

## Draftmat Boards (whiteboard)

19 modules, about 2,250 lines

**Patterns demonstrated:** `architecture.md` module split, `presence.md` cursors, canvas view with pan/zoom, undo `history.js`, facilitation (timer, voting dots).
**Use case:** sticky notes, shapes and connectors on an infinite canvas.
**Complexity:** high.
**When to reference:** a free-form canvas; cursor presence at pointer rates.
**Known weaknesses:** predates the starter. `store.js:47` groups `resource_exhausted` with `quota_exceeded` and reverts (it should retry, `write-queue.md`). Raw `rgba()`/`#fff` in `app.css`. Its tests were ad-hoc scripts.

---

## Fieldbook (wiki)

24 modules, about 2,400 lines

**Patterns demonstrated:** hash routes, a block editor with a slash menu, page tree, `[[links]]` with completion, Markdown import/export, `assets`.
**Use case:** nested pages of structured blocks.
**Complexity:** high. The editor is most of it.
**When to reference:** text editing, tree navigation, per-page routes.
**Known weaknesses:** predates the starter. Same `resource_exhausted` misgrouping (`store.js:50`, `:127`). No inline fallback `<style>`. Some focus rings removed without a replacement. `assets` makes the artifact org-internal and writer-only for uploads (`capabilities.md`).

---

## Patchbay (node workflows)

26 modules, about 2,900 lines

**Patterns demonstrated:** `sandbox.md` (this is where the ladder came from), an execution `engine.js`, wires on a canvas, `mcp` and `sample` steps, an inspector.
**Use case:** wire steps together; run them; see values flow.
**Complexity:** high.
**When to reference:** untrusted code, step-by-step execution with cancel, canvas wiring.
**Known weaknesses:** predates the starter. The `mcp` steps (Notion, Slack) were coded against **unobserved** response shapes: treat them as sketches. Same `resource_exhausted` misgrouping (`store.js:50`). No inline fallback `<style>`. Its `runner-src.js` predates `mk_runner_src.py`. This is the one app confirmed on the real host: modules, relative CSS, fonts, `db` subscriptions, hash routing, canvas, keyboard operation.
