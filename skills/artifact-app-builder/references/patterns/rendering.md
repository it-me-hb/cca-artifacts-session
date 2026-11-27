# Rendering: views, focus, routes, dialogs

**When to use:** writing or changing a view module.

**Implemented in:** `boilerplate/starter/js/list.js` (160 lines), `header.js`, `dialogs.js`, `el()` in `state.js`.

## The five view rules

1. Render from `S` only. Never write to storage from `render()`; writes happen in event handlers, through store actions.
2. Rows are keyed and reused (`rows` Map, id -> nodes). Snapshots arrive constantly; rebuilding drops focus, loses a half-typed edit and makes a screen reader start over.
3. If the focused row goes away, focus moves to its neighbour. Never to `<body>`.
4. Every control has a stable id from the doc id: `it-<id>-done`, `it-<id>-vote`. Tests and assistive tech use them.
5. Ask the store's gates before enabling a control. Never check a role by hand.

## Text

```js
el("button", { type: "button", id: "it-" + id + "-text", text: item.text })   // textContent, always
```

✓ `el()` has no `html:` option. Stored text is someone else's input; it only ever becomes a text node.
✗ `innerHTML` with anything that came from `db`, `room` or `sample`. `test_app.py xss` seeds `<img onerror>` to prove it.
✗ `node.replaceChildren(maybeNull)`: it prints the word "null". `el()` skips null children; do the same.

## Gates

| Gate | True when | Use for |
|---|---|---|
| `canShare()` | not read-only, saving not off, and (`local` mode or `db` present) | Shared docs: add, edit, delete |
| `canVote()` | `canShare()` and a uid and `S.features.votes` | The per-person subtree |

One gate per rule subtree. A chat app needs `canPost()` separate from `canShare()` for the same
reason: a viewer can lose one without the other. When a gate is false, disable the control and say
why once; do not hide the content.

## Focus

- Un-hide a control **before** focusing it. `hidden` elements silently refuse focus.
- A re-render while an input has focus must keep the same node (rule 2). If you must replace it, save and restore `selectionStart`.
- A "user has interacted" flag must not be set by any keydown (Tab counts). Set it from the real action.

## Hash routes

```js
const RE = /^#\/p\/([\w-]{1,64})$/;
function route() { const m = RE.exec(location.hash); S.page = m ? m[1] : null; emit("route"); }
window.addEventListener("hashchange", route);
```

✓ Call `route()` once in `main.js` **after** the views are listening and **before** `initStore()`.
✓ On a route change: cancel any gesture in progress (drag, inline edit), then move focus to the new view's heading.
✓ A route to a doc that has not loaded yet shows "loading", then "not found" only after a definitive snapshot.
✗ Reading `location.hash` inside a view at import time: the boot-order trap, it runs before anything is listening.

## Dialogs

`alert`, `confirm` and `prompt` do nothing in the frame. `dialogs.js`: one modal at a time, focus
trap, focus returns to the opener, the safe button gets first focus.

```js
if (await confirmDlg({ title: "Delete 4 done items?", text: "This cannot be undone.", yes: "Delete" })) clearDone();
```

For a single delete prefer no dialog: delete, then a toast with Undo (`restoreItem`).

**VERIFY:** `test_app.py keyboard xss layout`.

**See also:** `architecture.md`, `page-contract.md`.
