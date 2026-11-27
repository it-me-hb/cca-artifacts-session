# db rules: who can read and write what

**When to use:** any time the default ("everyone who can interact can change everything") is wrong:
votes, answers, ballots, owner-curated content, anything hidden until a reveal.

**Copy from:** `boilerplate/dropins/capabilities/*.json` (six ready shapes, explained in the README there).

## Levels

`view` < `interact` < `admin` < `owner`. Root default: read `view`, write `interact`.

| Level | Who holds it |
|---|---|
| owner | The person who published |
| admin | Editor or Manager on the share sheet |
| interact | "Can interact", or an org member arriving by the public link |
| view | View-only members, signed-in outside visitors, Commenters |
| (none) | A signed-out visitor: `db` is null |

## The rule shape

```json
{ "db": { "rules": [
  { "path": "votes",        "read": "view", "write": "owner" },
  { "path": "votes/{self}",                 "write": "interact" }
] } }
```

- A deeper rule overrides a shallower one. An unset level inherits from the nearest rule above.
- `"path": ""` is the root rule and is valid. Use it to raise the default write level.
- `{self}` matches the viewer's own id. It must be the **last** segment; any prefix is fine.
- A rule at the prefix of a `{self}` rule must set **both** `read` and `write`, or the publish is rejected `[db-rules-self-prefix]`.
- Write is never below read; the host raises it `[db-rules-write-below-read]`.
- At most 64 rules `[db-rules-limit]`.

## Path grammar

Even number of segments = a doc. Odd = a collection. So `data/users/<id>` is a **collection** and
`data/users/<id>/prefs` is a doc. `data/users/<id>/…` is already private to that viewer with no rule
at all; a view-level visitor can write there, but cannot write a `{self}` doc.

## What a refusal looks like

Below the read level a doc simply does not exist. Below the write level the write rejects with
`invalid_argument`, the same code as a malformed write. `write-queue.md` covers telling them apart.

`user.can("data.write")` reports the **root** rule only. It says nothing about `votes/{self}`. Gate
shared writes on it (`canShare()`), and let per-feature subtrees fail on their own (`canVote()`).

## What rules cannot do

| You want | Reality |
|---|---|
| Limit the owner | Rules never limit the owner. The owner can write any `{self}` doc, including fake ids. |
| Two-person privacy (DMs) | Not possible. A doc is private to one person or readable by a whole level. |
| Field-level rules, validation | None. Every reader must clean every doc (`model.js`). |
| Stop an interact-level peer editing a shared doc | Only by moving it under `owner`/`admin` write. |

## Hidden until reveal

Ballots live in `data/users/<id>/…` (private). A shared `round` doc holds `revealed`. On reveal, each
page copies its own ballot to a shared `{self}` doc.

✓ Copy the private data only after the snapshot shows the reveal has **landed** (not `hasPendingWrites`).
✗ Copying on the optimistic local change: if the reveal write is refused, the ballot is already public.

**VERIFY:** `validate_page.py` checks the shapes. After publishing, check the rules for real with
`as_level`: `seeding-and-rule-checks.md`.
