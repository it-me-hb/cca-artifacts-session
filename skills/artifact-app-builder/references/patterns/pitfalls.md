# Pitfalls: the ones that cost an hour each

**When to use:** something is wrong and the symptom is not in SKILL.md's troubleshooting list. Every
row here happened while building the example apps. Each points to the pattern with the full story.

## Boot and capabilities

| Symptom | Cause | Pattern |
|---|---|---|
| Works locally, blank on the host | Judged before `claude.use()` resolved (6 to 12 s) | `host-verification.md` |
| `sample` never appears | Declared `"sample": true`; it must be `{}` | `capabilities.md` |
| A capability vanished after a republish | Passed `capabilities: {}`, which clears the set | `publishing.md` |
| The first route is ignored | A view read `location.hash` at import time, before anyone listened | `rendering.md` |

## Data

| Symptom | Cause | Pattern |
|---|---|---|
| The first vote by a new person fails, later ones work | `update()` on a doc that does not exist yet | `write-queue.md` |
| The list flashes empty, or defaults get written over real data | Acted on a `fromCache` snapshot | `db-subscriptions.md` |
| Edits revert during a burst of writes | `resource_exhausted` treated as a refusal; it is retryable | `write-queue.md` |
| "Un-vote" does nothing | No delete sentinel on the page API: write `false`, count only `=== true` | `write-queue.md` |
| A publish is rejected over rules | A rule at the prefix of a `{self}` rule must set both `read` and `write` | `db-rules.md` |
| `data/users/<id>` writes fail | Odd segment count = a collection. The doc is `data/users/<id>/prefs` | `db-rules.md` |
| The owner "can see everything" in testing | Rules never limit the owner. Check with `as_level` | `seeding-and-rule-checks.md` |
| One feature's refusal makes the whole app read-only | `invalid_argument` not scoped to the subtree that refused | `write-queue.md` |

## Page

| Symptom | Cause | Pattern |
|---|---|---|
| The word "null" on screen | `replaceChildren(null)` | `rendering.md` |
| Focus vanishes after an action | Focused a `hidden` element, or the focused row was rebuilt | `rendering.md` |
| No focus ring anywhere | One `outline: none` without a replacement | `page-contract.md` |
| White checkboxes in dark mode | No `color-scheme` in the theme blocks | `page-contract.md` |
| The export button does nothing | `<a download>` is inert in the frame | `exports.md` |
| Names show as ids, or crash | `profiles()` returns a Record, not an array | `people.md` |
| Claude's answer doubles as it streams | Appended `text`; `onText` gives the whole text so far | `ask-claude.md` |
| "Try again" returns the same answer instantly | The viewer's cache; pass `cache: false` | `ask-claude.md` |

## Process

| Symptom | Cause | Pattern |
|---|---|---|
| Two artifacts with the same name | Republished without `url` after a context break | `publishing.md` |
| A test that cannot fail | Never seen red. Mutation-check it | `testing.md` |
| A structure check flags `<header>` | Regex `<head`; use `<head[\s>]` | `testing.md` |
| The blob and frame rungs run old code | `runner-src.js` not regenerated | `sandbox.md` |
| Escapes like `…` arrive mangled in a file | Written through a shell heredoc. Use the file-writing tool | - |

## What the platform cannot do (say so; do not fake it)

- **Two-person privacy.** Rules know levels and `{self}`, not "these two people". No DMs, no per-team docs.
- **Limit the owner**, or stop the owner forging a `{self}` doc.
- **Field-level rules**, server timestamps, counters, transactions across docs (`acquire()` is a lease, not a lock).
- **Trustworthy authorship.** A `by` field is a claim unless the doc sits under `{self}`.
