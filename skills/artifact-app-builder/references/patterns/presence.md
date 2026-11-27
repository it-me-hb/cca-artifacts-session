# Presence: who is here

**When to use:** avatars of who is viewing, "Sam is editing this", live cursors, soft locks.

**Implemented in:** `boilerplate/starter/js/presence.js` (74 lines). Declare `"room": {}`.

```js
const room = await loadCap("room"); if (!room) return;
room.onPeers(({ peers }) => take(peers));     // subscribe first…
take(room.peers());                           // …then read once. peers() is synchronous.
room.setPresence({ uid: S.uid, editing: S.editing || null });
```

| Fact | Consequence |
|---|---|
| A peer's `by` is null | Put your own `uid` in your presence, and treat it as a claim, not proof. |
| Presence is what peers *say* | Run every peer through a cleaner (`cleanPeer`), cap the list (60). A forged presence can hold a soft lock, so locks are hints: never block a write on one. |
| One person, several tabs = several peers | `peopleHere()` folds to one row per uid, me first. |
| At most 4 KiB; a top-level `null` removes a field | Send ids and small flags, never content. |
| Nothing is saved | State a late joiner needs goes in a `db` doc. |
| `announce()` on every render floods the room | Dedupe: send only when the JSON changed. |

## Connection

`room.onConnection` flaps on short network blips. Wait 2 s before showing "offline", cancel if it
comes back. `presence.js` emits `"conn"`; the status chip reads `S.online`.

## Boundaries

✓ `presence.js` emits bus events (`"peers"`, `"conn"`). Views read `peopleHere()` and `editorOf(id)`.
✗ `presence.js` importing `store.js`, or the store waiting on presence. They fail independently.
✗ Using room messages as the record of what happened. Peers who join later never see them.

Custom topics: `{ "room": { "topics": { "reaction": "interact" } } }`, at most 16; a topic you do not
list is admin-only.

**VERIFY:** `test_app.py peers two_people`. The stub's `?join` adds a second peer; `?noroom` proves
the page works without the capability.
