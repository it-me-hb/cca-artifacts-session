# Exports: giving the viewer a file

**When to use:** CSV, JSON, Markdown, an image: anything the viewer takes away.

**Implemented in:** `boilerplate/starter/js/exporter.js` (63 lines), `csv.js` (30 lines). Declare `"downloads": true`.

`<a download>` and blob: links are inert inside an artifact `[no-a-download]`. There are two routes out:

```js
const dl = await loadCap("downloads");
if (dl) {
  try { await dl.save({ filename: safeFilename(title) + ".csv", data: text }); toast("Saved."); }
  catch (e) {
    if (e.code === "declined") toast("Save cancelled.");      // a normal outcome, not an error
    else await copy(text);                                     // fall back
  }
} else await copy(text);                                       // no capability: clipboard
```

| Fact | Consequence |
|---|---|
| `downloads` can be null (not declared, signed out, local file) | The button label follows it: "Save as CSV" or "Copy as CSV". Never a dead button. |
| `declined` means the viewer said no | Say "Save cancelled." and stop. Do not retry, do not fall back. |
| `bad_request` is your bug | Bad filename or data type. Fix the caller; do not show it as the viewer's problem. |
| `navigator.clipboard` can be blocked in a frame | `copy()` falls back to a hidden textarea + `execCommand("copy")`, then to showing the text to select. |

## CSV safety (`csv.js`)

- `neutralise()`: a cell starting with `=`, `+`, `-`, `@`, tab or CR gets a leading `'`. Without it a stored item like `=HYPERLINK(…)` runs as a formula in the viewer's spreadsheet.
- Quote cells containing `"`, `,`, or a newline; double the quotes. Rows end `\r\n`.
- Export names, not ids (`people.md`). `safeFilename()` strips path characters and caps the length.

## Imports

An import is untrusted input: run every row through the same `model.js` cleaners, give rows **new**
ids (keeping file ids lets a crafted file overwrite existing docs), cap the count, and show what was
skipped.

**VERIFY:** `test_app.py export` (stub switch `?nodownloads` for the Copy path).
