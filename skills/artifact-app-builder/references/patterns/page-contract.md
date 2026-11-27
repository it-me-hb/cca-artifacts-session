# The page contract

**When to use:** whenever you edit `index.html` or the CSS. `scripts/validate_page.py` checks every
rule on this page; the rule id in brackets is what it prints.

**Implemented in:** `boilerplate/starter/index.html`, `css/tokens.css`.

## index.html

```html
<title>Shortlist</title>                      <!-- first line. 2–4 words, a name, no ":" or "—" -->
<style>body{background:#ecf0f1;color:#2c3e50}</style>   <!-- fallback, ABOVE the stylesheet links -->
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=…">
<link rel="stylesheet" href="css/tokens.css">
<link rel="stylesheet" href="css/app.css">
…markup…
<script type="module" src="js/main.js"></script>      <!-- last line -->
```

| Rule | Why |
|---|---|
| No `<!doctype>`, `<html>`, `<head>`, `<body>` `[no-wrapper-tags]` | The host wraps the page. It also supplies the charset meta and the `[hidden]` reset, so a local test page needs its own. |
| Fallback `<style>` above the links `[fallback-style]` | If a stylesheet is late or missing, the page is still readable instead of white-on-white. |
| Scripts only from cdnjs, jsdelivr/npm, tailwind, jquery; stylesheets only from `fonts.googleapis.com` `[cdn-allowlist]` | Anything else is blocked by the host CSP. Silently. |
| Relative paths only, every file exists `[relative-paths]` `[local-ref-exists]` | An absolute `/js/x.js` resolves against claude.ai, not your artifact. |
| No `alert`, `confirm`, `prompt` `[no-browser-dialogs]` | They block the frame. Use `dialogs.js` (`confirmDlg`). |
| No `<a download>`, no blob: links `[no-a-download]` | Inert inside an artifact. Use the `downloads` capability: `exports.md`. |
| No `100vh` `[no-100vh]` | The iframe's height is not the viewport. Use `min-height: 100%` or `dvh` with a fallback. |
| No bare imports (`from "lodash"`) `[relative-imports]` | There is no bundler. Relative paths or a full CDN URL. |

## Theme tokens: three blocks

```css
:root { color-scheme: light; --bg: …; --ink: …; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { color-scheme: dark; --bg: …; } }
:root[data-theme="dark"] { color-scheme: dark; --bg: …; }
```

✓ The two dark blocks define the same properties with the same values `[theme-dark-blocks-match]`.
✓ `color-scheme` in every block `[color-scheme]`. Without it native checkboxes, selects and scrollbars stay white in dark mode.
✗ A raw colour (`#fff`, `rgba(…)`) anywhere outside `tokens.css` `[tokens-only]`. It will be wrong in one of the themes.

## Layout and focus

- 16px side gutter; no horizontal scroll at 400px wide. `test_app.py layout` checks it.
- Never remove the focus ring `[focus-ring]`. A row-level `:focus-visible { outline: none }` kills it; keep a real outline (`outline-offset: -2px` works inside a list). Replacing it with a `box-shadow` or `border-color` in the same rule is accepted.
- Host verification is keyboard-only (`host-verification.md`), so every control must be reachable and operable by keyboard with a visible ring.

## Browser storage

`localStorage` works but can throw (private windows, blocked site data). Wrap every call: `state.js`
has `lsGet`/`lsSet`. Use it for per-viewer conveniences only. Anything that must persist or be shared
goes in `db` `[storage-guarded]`.

**VERIFY:** `python3 scripts/validate_page.py <app-dir>` prints 0 errors.
