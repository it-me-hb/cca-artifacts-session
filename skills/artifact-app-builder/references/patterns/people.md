# People: names, initials, a picker

**When to use:** showing who did something, assigning an owner, mentioning someone.

**Implemented in:** `boilerplate/starter/js/people.js` (63 lines). Declare `"user": { "scopes": ["profile"] }`.

## The rule

Store **ids**. Resolve names at render time. Never store a name, never print an id.

```js
const uid = await user.id();                 // awaited. null for a signed-out visitor
const map = await user.profiles(ids);        // a Record keyed by id, NOT an array
const name = map[id]?.name || "Someone";     // name is "" when it cannot be resolved
```

| Fact | Consequence |
|---|---|
| `profiles()` takes a batch | Collect the ids on screen (`idsOnScreen()`, at most 100, each checked against `UID_RE`), resolve once per change, 60 ms after the last `items`/`votes`/`peers` event. |
| Answers can arrive out of order | `resolve()` keeps a token and drops a stale answer; `lastKey` skips a repeat request. |
| An id in a doc is whatever someone wrote | Validate with `UID_RE` before passing it on. `by` fields are claims (`db-rules.md`). |
| `user.can("data.write")` is true, false or null | null = unknown: treat as "try, and handle the refusal". `canEdit()` = admin, `isOwner()` = owner. |

## A people picker

The starter has none. This is the tested version from Slipway Roadmaps (`examples/README.md`):

```js
export async function searchPeople(query) {
  const user = caps.user;
  if (!user || typeof user.search !== "function") return [];
  try {
    const list = await user.search(String(query || "").slice(0, 60));
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const p of list.slice(0, 8)) {
      if (!p || typeof p.id !== "string" || !UID_RE.test(p.id)) continue;
      const name = typeof p.name === "string" && p.name ? p.name.slice(0, 80) : "Someone";
      S.names[p.id] = name;                   // feed the same cache nameOf() reads
      out.push({ id: p.id, name });
    }
    return out;
  } catch (e) { return []; }
}
```

✓ Call `searchPeople("")` on **focus**: an empty query returns the default set, so the list is never blank.
✓ Store `hit.id` only. Offer "Unassigned" as a real option.
✗ A free-text "owner" field. It cannot be resolved, renamed or matched to the viewer.
✗ Hiding the picker's rows when `user` is null without a fallback: show "Someone" and keep the app usable (`?nouser`).

**VERIFY:** `test_app.py two_people xss`; open `test.html?nouser` and check nothing prints an id.
