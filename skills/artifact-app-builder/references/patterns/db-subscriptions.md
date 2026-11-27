# db subscriptions: reading shared data

**When to use:** adding a collection or doc the page listens to.

**Implemented in:** `boilerplate/starter/js/store.js` (`subItems`, `subVotes`, `subPrivate`).

## The shape every subscription has

```js
db.collection("items").onSnapshot((snap) => {
  const definitive = !(snap.metadata && snap.metadata.fromCache);
  for (const d of snap.docs) {
    const it = cleanItem(d.id, d.data());          // 1. clean everything. data() is frozen and untrusted
    if (!it) continue;
    const path = "items/" + it.id;
    if (busy(path)) {                              // 2. we have a write in flight for this doc
      if (!d.metadata?.hasPendingWrites) stash.set(path, it);   //    keep the remote value for later
      continue;
    }
    remote.set(path, it); S.items.set(it.id, it);
  }
  if (definitive) { /* 3. only now: remove rows that are gone, set S.itemsReady */ }
  emit("items");
}, subError);
setTimeout(() => { if (!S.itemsReady) { S.itemsReady = true; emit("items"); } }, CFG.settleMs);   // 4.
```

| # | Rule | What goes wrong otherwise |
|---|---|---|
| 1 | Clean every doc through `model.js` | Anyone at the write level can store any shape. One bad doc breaks every page. |
| 2 | Never store a `hasPendingWrites` echo as "the saved state" | A later revert restores your own unsaved change. |
| 3 | The first snapshot may be `fromCache`: partial or empty | The page flashes "Nothing here yet", or auto-fits a canvas to half the content. |
| 4 | Fall back after `CFG.settleMs` (2.5 s) | Offline viewers never leave the loading state. |

## Decisions that must wait for a definitive snapshot

- Showing an empty state, or seeding "first run" content.
- Removing rows that are missing from the snapshot.
- Any one-shot layout decision (fit to content, pick the first tab). Never persist an auto-fitted view.
- Choosing `set` vs `update` for a per-person doc (`write-queue.md`).

## Errors

An `onSnapshot` error is **terminal**: that subscription is dead. Scope the reaction to what it fed.

✓ `subVotes` error -> `S.features.votes = false`, the list still works.
✓ `subPrivate` error -> `S.features.priv = false`, the preference stays in the browser.
✗ One shared error handler that flips the whole app read-only.

## Never write from a snapshot callback

It loops: every page that receives the snapshot writes, which makes a snapshot. The one exception is
a **guarded, idempotent, scheduled, single** write (for example copying your own ballot after a
reveal): check a flag, `setTimeout`, write once, never retry from the callback.

## Limits

64 live subscriptions, 5,000 docs, 256 KiB per doc. Subscribe to collections, not to each doc. A
private subtree is one collection subscription on `data/users/<uid>`.

**VERIFY:** `test_app.py fromcache` (stub switch `?fromcache`) and `two_people`.

**See also:** `write-queue.md`, `db-rules.md`, `testing.md`.
