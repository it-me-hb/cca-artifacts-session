# Architecture: who owns what

**When to use:** before you add, split or rename a module in a copy of the starter.

**Implemented in:** `boilerplate/starter/js/` (12 modules, about 1,200 lines).

## The module map

| Module | Owns | Never does |
|---|---|---|
| `state.js` | `S` (all page state), the event bus (`on`/`emit`), `el()`, `toast()`, `lsGet`/`lsSet` | Import any other app module |
| `model.js` | Cleaners (`cleanItem`), doc builders (`itemDoc`), sorting, sample content. Pure: no DOM | Touch `S`, the DOM or `window.claude` |
| `caps.js` | `window.claude.use()`. The only module that touches `window.claude` | Know anything about your data |
| `store.js` | `db`. The write queue, the subscriptions, the action functions, the gates | Touch the DOM |
| `presence.js` | `room` | Save anything; import `store.js` |
| `people.js` | `user.profiles()` and `user.search()` | Print a person id |
| `exporter.js` | `downloads` and the clipboard fallback | |
| view modules (`list.js`, `header.js`) | Their own DOM subtree | Call `db`, or write to storage from `render()` |
| `main.js` | Boot order and global keys | Own any DOM |

One capability, one owner module. When a second module needs it, it imports a function from the
owner; it does not call `loadCap()` itself and start talking to the namespace.

## Data flow (one direction)

```
click -> view handler -> store action -> S changes (optimistic) -> emit("items") -> views re-render
                                     \-> write queue -> db
db snapshot -> store cleans it -> S changes -> emit("items") -> views re-render
```

Views read `S` and listen on the bus. They never hold their own copy of shared data.

## Boot order (`main.js`)

```js
window.__app_boot = true;        // first statement: index.html shows #bootfail if this is unset after 4 s
initDialogs(); initHeader(); initList(); initExporter();   // views first, so they are already listening
initPeople(); initPresence();
initStore();                     // last, and nothing awaits it
```

✓ Views subscribe to the bus before the store emits anything.
✗ `await initStore()` before building the UI: with no host, `use()` takes about 10 s to answer and the page is blank for all of it.
✗ A view that reads `S.items` once at import time. At import time it is always empty.

## Adding a feature

1. Shape and cleaner in `model.js`.
2. Rule in `capabilities.json` if the default (read `view`, write `interact`) is wrong for it.
3. Subscription plus action functions in `store.js`, with a `kind` for its reverts.
4. A view module that owns its DOM; one `init…()` call in `main.js`.
5. Seed docs in `sampleDocs()`; a test in `test_app.py`.

**See also:** `write-queue.md`, `db-subscriptions.md`, `rendering.md`.
