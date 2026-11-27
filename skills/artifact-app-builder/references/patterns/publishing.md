# Publishing: a multi-file artifact

**When to use:** the validator and the tests are green and you are about to call `Artifact`.

**Script:** `scripts/mkfiles.py` (67 lines).

```bash
python3 scripts/mkfiles.py <app-dir> --call    # prints file_path, root, files, capabilities
python3 scripts/mkfiles.py <app-dir> --list    # one published path per line, to eyeball
```

## The call

```json
{ "file_path": "<app-dir>/index.html",
  "root": "<app-dir>",
  "files": [ {"path": "css/tokens.css"}, {"path": "css/app.css"}, {"path": "js/main.js"} ],
  "capabilities": { "db": { "rules": [ {"path": "votes", "read": "view", "write": "owner"}, {"path": "votes/{self}", "write": "interact"} ] },
                    "room": {}, "user": { "scopes": ["profile"] }, "downloads": true },
  "icon": "list", "description": "One sentence for the gallery card." }
```

| Field | First publish | Republish |
|---|---|---|
| `file_path`, `root` | yes | yes |
| `files` | every file | **only the changed files** (omitted files are kept; `null` removes one) |
| `capabilities` | the contents of `capabilities.json` | omit to keep the stored set. `{}` **clears** it. Pass it only when it changed. |
| `icon`, `description` | yes | omit |
| `url` | no | see below |

✓ `files` is a **literal JSON list** in the call. A string of JSON, or a variable name, is refused.
✓ Published paths are what the HTML references: relative, no leading slash, same spelling as on disk.
✗ Shipping the test kit. `mkfiles.py` skips `_stub.js`, `test_app.py`, `test.html`, `mkseed.mjs`, `seed/`, `shots/`, `capabilities.json`, anything starting `_` or `.`.
✗ A file called `preflight.js` at the root. The name is reserved `[reserved-preflight]`: the host runs it against open pages on every update, and refuses the publish unless it is a module of at most 8 KiB with a default-export function.

Limits: 255 files and 16 MB per text file per publish `[file-count]` `[file-size]`.

## Republishing after a context break

In the same conversation, the same `file_path` redeploys to the same URL. **After a compaction or in a
new conversation it does not:** a publish without `url` silently creates a second artifact, and the
person now has two links, one stale.

1. `Artifact` `list` to find the URL (or ask).
2. `Artifact` `read` with that `url`. A publish to an artifact this conversation has not read is refused.
3. Publish with `url`, only the changed files, no `capabilities`, no `icon`.

If a stray duplicate already exists, tell the person and let them decide; deleting is theirs to ask for.

## Reading it back

`Artifact` `list` with `scope: "files"` shows what is live; `read` with `paths` fetches the files. Use
it to diff the published app against disk before claiming "republished", and to recover source when
the scratch copy is gone.

**VERIFY:** the `--list` output matches `list scope:"files"` on the artifact; the result of the publish names the capabilities you expect.

**See also:** `capabilities.md`, `seeding-and-rule-checks.md`, `host-verification.md`.
