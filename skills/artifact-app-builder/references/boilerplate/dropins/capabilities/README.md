# Capability declarations to copy

Pick the file closest to your app, copy it to `capabilities.json`, then pass its contents as the
`capabilities` input when you publish. Rule semantics: `references/patterns/db-rules.md`.

| File | Use it when | Who can do what |
|---|---|---|
| `private-only.json` | Each viewer keeps their own data; nothing is shared. | Only `data/users/<id>/` is used. Every signed-in viewer reads and writes their own; nobody sees anyone else's. |
| `shared-list.json` | One shared list that everyone with "can interact" edits. | Root default: read `view`, write `interact`. View-only visitors see everything and change nothing. |
| `one-doc-per-person.json` | Votes, RSVPs, estimates: one doc per person that only they can write. | `votes/<uid>` is writable by that viewer (at `interact` or above) and readable by all. Nobody but the owner can write another person's doc. The rest of the db follows the root default. |
| `owner-curated.json` | Owner sets the config, editors write the pages, everyone comments. | `config`: owner writes. `pages`: Editors and Managers (`admin`) write. `comments`: anyone at `interact` writes. All readable at `view`. |
| `sealed-answers.json` | Surveys and ballots: people must not see each other's answers. | `survey`: all read, owner writes. `answers/<uid>`: only that viewer and the owner can read or write it. Collecting results is an owner-only screen. |
| `with-ask-claude.json` | `shared-list` plus the Ask Claude drop-in and file export. | Adds `sample: {}` and `downloads: true`. |

## Four rules that catch people

1. **Rules never limit the owner.** The owner reads and writes every path. "Sealed" means sealed from
   other viewers, not from the person who published the artifact. Say so in the UI.
2. **A rule at the prefix of a `{self}` rule must set both `read` and `write`.** `answers/{self}`
   needs an `answers` rule with both levels, or the publish is rejected.
3. **View-level visitors cannot write `{self}` docs**, even their own. They can still write
   `data/users/<id>/`. Show a read-only note instead of a vote button (`can("data.write")` reports the
   root rule only, so track denied writes too; the starter's `store.js` does).
4. **There is no two-person privacy.** A doc is visible to one viewer plus the owner, or to a whole
   level. Direct messages between two non-owners cannot be built. Do not fake it with obscure ids.

## Shapes

```jsonc
{ "db": {} }                                  // default rules
{ "db": { "rules": [ { "path": "...", "read": "view", "write": "interact" } ] } }
{ "room": {} }                                // or { "room": { "topics": { "reaction": "interact" } } }
{ "user": { "scopes": ["profile"] } }
{ "sample": {} }                              // an object. true is rejected
{ "downloads": true }
```

Levels, low to high: `view`, `interact`, `admin`, `owner`. At most 64 rules. `{self}` must be the last
segment. On a redeploy, leave `capabilities` out to keep the stored set; `{}` clears it.

Check the file before you publish: `python3 scripts/validate_page.py <app-dir>`.
After you publish, prove the rules with the `ArtifactData` tool and `as_level`
(`references/patterns/seeding-and-rule-checks.md`).
