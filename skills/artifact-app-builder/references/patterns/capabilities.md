# Capabilities: declaring and loading

**When to use:** adding or removing a capability, or debugging "the feature never appears".

**Implemented in:** `boilerplate/starter/js/caps.js` (36 lines, copy unchanged),
`boilerplate/dropins/capabilities/*.json`.

If the `artifact-capabilities` skill is available, load it before you publish with `capabilities`; it is
the authority on the runtime. This page is what that skill leaves you to find out the hard way.

## Declaration shapes

```jsonc
{ "db": {} }                                        // or { "db": { "rules": [ … ] } }  -> db-rules.md
{ "room": {} }                                      // or { "room": { "topics": { "reaction": "interact" } } }
{ "user": { "scopes": ["profile"] } }
{ "sample": {} }                                    // an OBJECT. `true` is rejected.
{ "downloads": true }                               // the only one that is `true`
{ "assets": {} }                                    // writer-only; declaring it makes the artifact org-internal
```

Room topics: at most 16; a topic you do not list is admin-only.
On a redeploy, omit `capabilities` to keep the stored set. `{}` clears it.

## Loading

```js
const db = await loadCap("db");      // namespace, or null
if (!db) { startLocal(); return; }   // null is a normal answer, not an error
```

| Fact | Consequence |
|---|---|
| `claude.use(name)` never resolves during the first synchronous run | Build the UI first, load capabilities after. Nothing awaits `initStore()`. |
| With no host it resolves `null` after about 10 s; a broken host may never answer | `caps.js` races it against a 12 s timer, so the page always reaches local mode. |
| `null` means: not declared, switched off, signed-out visitor, or a local file | Every feature needs a "not available" state: sample data, a hidden button, a Copy fallback. |
| The namespace is frozen | Do not try to patch or wrap it in place. |
| `use("sample")` resolves to a **function**, not an object | `typeof caps.sample === "function"` is the gate. |
| A capability can go away mid-session (`revoked`, `capability_removed`, `capability_disabled`) | `dropCap(name)`, switch the feature off, tell the viewer once. |

✓ One `loadCap("x")` owner per capability; other modules import functions from the owner.
✗ `window.claude.db` or `claude.use` without the `window.claude?.use` guard: it throws when the file is opened locally.
✗ Hiding the whole app when `db` is null. Show sample content and keep changes in memory (`startLocal()` in `store.js`).

## What each one is for

| Capability | Use it for | Pattern |
|---|---|---|
| `db` | Anything saved or shared | `db-subscriptions.md`, `write-queue.md`, `db-rules.md` |
| `room` | Who is here, what they are touching. Nothing saved | `presence.md` |
| `user` | The viewer's id, names for ids, a people picker | `people.md` |
| `sample` | One Claude call, from a click | `ask-claude.md`, `prompt-fencing.md` |
| `downloads` | Handing the viewer a file | `exports.md` |

**VERIFY:** `validate_page.py` reports `[caps-declared]` for a capability the code loads but
`capabilities.json` lacks, and `[caps-unused]` for the reverse.
