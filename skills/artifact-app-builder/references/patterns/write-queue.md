# The write queue

**When to use:** every write to `db`. Do not call `db.doc().set()` from a view; add an action to
`store.js` that calls `push()`.

**Implemented in:** `boilerplate/starter/js/store.js` (405 lines): `push`, `pump`, `done`,
`onWriteError`, `reconcile`, `revert`, `classify`.

## Adding a write

```js
export function patchItem(id, delta, delay) {
  if (!canShare()) return;
  const prev = S.items.get(id); if (!prev) return;
  S.items.set(id, { ...prev, ...delta }); emit("items");                       // 1. optimistic
  push("items/" + id, { op: "update", body: delta, kind: "item", prev }, delay); // 2. queue
}
```

`kind` picks the revert behaviour and the message. `prev` is what `revert()` falls back to.
`delay` is a debounce: pass `CFG.textDelay` when saving while the viewer types. (The starter's UI
saves text on Enter, so it never passes a delay; the path is there for autosaving editors.)

## What the queue guarantees

| Guarantee | Why it matters |
|---|---|
| One write in flight per doc; later changes merge into one queued entry | Two racing writes to one doc land in either order. |
| An `update` queued behind a `set` is folded into the set | `update()` on a doc that does not exist yet rejects `invalid_argument`. |
| A failed `set` with a newer `update` queued becomes one `set` | Same reason: the doc never got created. |
| Remote values that arrive while a path is busy are stashed, then applied `CFG.reconcileMs` after the write settles | Otherwise the remote value clobbers the optimistic one and the row flickers. |
| Reconcile is skipped once saving is off, or if there is no stash | It would undo an optimistic create that the snapshot has not echoed yet. |
| At most 6 writes active at once | A bulk action ("clear done") would hit `resource_exhausted`. |

## Errors: `classify(code)`

| Class | Codes | Reaction |
|---|---|---|
| denied | `invalid_argument`, `transform_error`, `not_granted` | Revert. Then scope it (below). |
| busy | `resource_exhausted` | **Keep** the change. Toast with Retry. It is retryable: never revert. |
| full | `quota_exceeded` | Revert, toast. |
| off | `revoked`, `capability_removed`, `capability_disabled` | `S.savingOff = true`, revert, stop reconciling. |
| transient | `unavailable`, anything unknown | One silent retry after 400–1000 ms, then Retry toast. |

### Scoping `invalid_argument`

It means "refused by a rule" **or** "doc gone" **or** "bad write". Decide by where it happened:

- On a per-feature subtree (`votes/{self}`, the private prefs): switch off **that feature** only.
- The item no longer exists: "Someone else deleted that item."
- `user.can("data.write") === true`: "That change was not accepted." Do not go read-only.
- Otherwise: `S.readOnly = true`.

✗ Any `invalid_argument` -> whole app read-only. A view-level visitor who cannot vote can still read.

## Per-person docs: `set` or `update`?

`update()` needs the doc to exist; `set()` replaces the whole doc. So `toggleVote` uses `update`
with `{picks:{[id]:on}}` when it has seen its own doc, `set` when a definitive snapshot showed none,
and **refuses** ("Votes are still loading") while it does not know yet. Guessing `set` wipes the
viewer's earlier votes.

## The API has no…

increment, field-delete sentinel, or server timestamp. An un-vote writes `false` and the cleaner
keeps only `=== true`. Counters are derived by counting docs. Arrays replace wholesale, so key
things by id in an object, not an array.

## Guarded writes are not queued

A write that depends on a check (a lease from `acquire()`, a re-read "is the round still open") must
not sit in the queue behind a blind Retry: by then the check is stale. Do it directly; on failure
revert and toast.

## Status chip priority

boot, preview, off, failed, saving, offline, readonly, saved. First match wins (`setStatus()`).

**VERIFY:** `test_app.py fail_retry errors readonly rules` (stub switches `?latency=`, and the stub's
fail hooks). To test merging, raise the stub latency first or the writes never overlap.

**See also:** `db-subscriptions.md`, `db-rules.md`.
