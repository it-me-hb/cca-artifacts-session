# Seeding and rule checks: after the publish

**When to use:** straight after a first publish, and after any change to `capabilities.json` rules.

**Copy from:** `boilerplate/starter/mkseed.mjs` (36 lines). Tool: `ArtifactData` (every call takes the artifact `url`).

## 1. Seed through the page's own cleaners

```bash
node mkseed.mjs        # writes seed/<collection>__<id>.json and seed/manifest.json [{collection, doc_id, file}]
```

`mkseed.mjs` imports `sampleDocs()` and the cleaners from `js/model.js`, so a seeded doc is exactly
what the page would have written. Then one `ArtifactData` `batch` per 50 docs (atomic: all or none).

| Fact | Consequence |
|---|---|
| A batch holds at most 50 writes | `mkseed.mjs` throws above 45 docs. A demo needs a dozen, not five hundred. |
| Seed timestamps are relative to now ("2 hours ago") | Run `mkseed.mjs` **just before** seeding, not the day before. |
| You seed as the **owner**, and rules never limit the owner | You *can* write fake ids under `{self}` collections. Don't: see below. |
| The tool's `update` accepts `{"__delete__": true}` | Tool only. The page API has no delete sentinel (`write-queue.md`). |
| `data/users/me` resolves to your own id | Handy for checking a private doc; never seed other people's. |

✓ Seed shared docs only: items, pages, rounds, channels.
✗ Seeding per-person docs (votes, ballots, answers, prefs) with invented ids. Names resolve to "Someone", counts are wrong for ever, and no one can remove them but the owner. `sampleDocs(now, () => "")` leaves every person field empty for this reason.

## 2. Check the rules as each level

The owner bypasses every rule, so opening the page yourself proves nothing. `as_level` runs a call
as a lower level (it narrows access, never raises it). For each rule, one allowed and one refused call:

| Call | Expect |
|---|---|
| `get` a shared doc, `as_level: "interact"` | The doc, ending `[ran at access level 'interact']` |
| `set` on an owner-curated path, `as_level: "interact"` | `db write failed (invalid-argument): no such artifact, collection, or document (or no access — the two are deliberately indistinguishable)` |
| `get` inside someone's `{self}` doc or a private subtree, `as_level: "admin"` | `No documents matched…` |
| `set` on a shared doc, `as_level: "admin"` | Allowed |

Use a throwaway doc id (`_rulecheck`) for the allowed writes and delete it afterwards. A refused write
leaves nothing behind. `as_level` takes `interact` or `admin` only: the **view** level cannot be
checked this way, so that one rests on the stub (`?level=view`) and on reading the rule.

✓ Write the matrix down in the hand-off: path, level, expected, observed.
✗ "The rules validated" as proof. `validate_page.py` checks the shape; only these calls check the effect.
✗ Reading "no documents matched" as an empty collection without checking the level line: refusal and absence look the same on purpose.

**VERIFY:** every rule in `capabilities.json` has one observed allow and one observed refusal, and `list` on each seeded collection returns the count in `seed/manifest.json`.

**See also:** `db-rules.md`, `publishing.md`, `boilerplate/dropins/capabilities/README.md`.
