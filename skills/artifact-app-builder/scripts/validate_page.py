#!/usr/bin/env python3
"""
validate_page.py - check a multi-file artifact app against the page contract BEFORE you publish.

It reads files only; it never runs the app. It catches the mistakes that a local test page cannot,
because they only fail on the host: wrapper tags, a blocked CDN, a rejected capabilities shape,
a file missing from the publish list.

Usage:
    python3 validate_page.py <app-dir>             # human-readable report
    python3 validate_page.py <app-dir> --json      # machine-readable
    python3 validate_page.py <app-dir> --strict    # warnings also fail

Exit code: 0 clean, 1 errors (or warnings with --strict), 2 bad usage.
"""
import json
import re
import sys
from dataclasses import dataclass, asdict
from enum import Enum
from pathlib import Path
from typing import List, Optional

sys.path.insert(0, str(Path(__file__).parent))
from mkfiles import publish_files  # noqa: E402

LEVELS = ["view", "interact", "admin", "owner"]
KNOWN_CAPS = {"db", "room", "user", "sample", "downloads", "assets", "mcp"}
SCRIPT_HOSTS = ("https://cdnjs.cloudflare.com/", "https://cdn.jsdelivr.net/npm/",
                "https://cdn.tailwindcss.com", "https://code.jquery.com/")
STYLE_HOSTS = ("https://fonts.googleapis.com/",)


class Severity(Enum):
    ERROR = "error"
    WARNING = "warning"
    INFO = "info"


@dataclass
class ValidationIssue:
    severity: Severity
    file: str
    line: Optional[int]
    message: str
    rule: str
    suggestion: Optional[str] = None


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def strip_comments(src: str) -> str:
    """Blank out comments but keep line numbers. Rough on purpose: good enough for pattern checks."""
    def blank(m):
        return re.sub(r"[^\n]", " ", m.group(0))
    src = re.sub(r"/\*.*?\*/", blank, src, flags=re.S)
    src = re.sub(r"<!--.*?-->", blank, src, flags=re.S)
    return re.sub(r"(^|[^:\"'`\\])//[^\n]*", lambda m: m.group(1) + " " * (len(m.group(0)) - len(m.group(1))), src)


class PageValidator:
    def __init__(self, app_dir: Path):
        self.dir = app_dir
        self.issues: List[ValidationIssue] = []
        self.html = ""
        self.js = {}    # relative path -> source
        self.css = {}

    # ---------------------------------------------------------------- plumbing
    def add(self, sev, file, line, message, rule, suggestion=None):
        self.issues.append(ValidationIssue(sev, file, line, message, rule, suggestion))

    def load(self) -> bool:
        index = self.dir / "index.html"
        if not index.is_file():
            self.add(Severity.ERROR, "index.html", None, "index.html not found", "page-exists",
                     "Pass the app directory, the one that holds index.html.")
            return False
        self.html = index.read_text(encoding="utf-8")
        for rel in publish_files(self.dir):
            p = self.dir / rel
            if rel.endswith((".js", ".mjs")):
                self.js[rel] = p.read_text(encoding="utf-8")
            elif rel.endswith(".css"):
                self.css[rel] = p.read_text(encoding="utf-8")
        return True

    def validate(self) -> List[ValidationIssue]:
        if not self.load():
            return self.issues
        self._check_wrapper_tags()
        self._check_title()
        self._check_fallback_style()
        self._check_external_urls()
        self._check_local_refs()
        self._check_browser_dialogs()
        self._check_download_links()
        self._check_viewport_units()
        self._check_focus_ring()
        self._check_theme_blocks()
        self._check_imports()
        self._check_dom_ids()
        self._check_reserved_names()
        self._check_runner_src()
        self._check_capabilities()
        self._check_caps_used()
        self._check_sizes()
        return self.issues

    # ---------------------------------------------------------------- the page
    def _check_wrapper_tags(self):
        for tag, rx in (("<!doctype>", r"<!doctype"), ("<html>", r"<html[\s>]"),
                        ("<head>", r"<head[\s>]"), ("<body>", r"<body[\s>]")):
            m = re.search(rx, strip_comments(self.html), re.I)
            if m:
                self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()),
                         "%s found: the host supplies the document wrapper" % tag, "no-wrapper-tags",
                         "Start the file with <title>, then <style>/<link>, then your markup.")

    def _check_title(self):
        m = re.search(r"<title>(.*?)</title>", self.html, re.S | re.I)
        if not m:
            self.add(Severity.ERROR, "index.html", 1, "no <title>", "title", "Add <title>Two To Four Words</title> as line 1.")
            return
        words = m.group(1).split()
        if not 1 <= len(words) <= 4:
            self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()),
                     "title has %d words; it is a name, not a description" % len(words), "title",
                     "Use 2 to 4 words. Put the explanation in the publish `description`.")
        elif len(words) == 1:
            self.add(Severity.INFO, "index.html", line_of(self.html, m.start()),
                     "one-word title; 2 to 4 words is the norm", "title")
        if re.search(r"[:—]", m.group(1)):
            self.add(Severity.WARNING, "index.html", line_of(self.html, m.start()),
                     'title looks like "Name: description"', "title", "Keep only the name.")

    def _check_fallback_style(self):
        style = re.search(r"<style[\s>]", self.html, re.I)
        link = re.search(r"<link[^>]+rel=[\"']stylesheet", self.html, re.I)
        if link and (not style or style.start() > link.start()):
            self.add(Severity.WARNING, "index.html", line_of(self.html, link.start()),
                     "no inline fallback <style> above the stylesheet links", "fallback-style",
                     "Give body an explicit background and colour inline, for light and dark, above the first <link>.")
        if not re.search(r"body\s*\{[^}]*background", self.html + "".join(self.css.values())):
            self.add(Severity.ERROR, "index.html", None, "body has no explicit background", "body-background",
                     "Set body { background: var(--ground) } or the page is transparent on the host.")

    def _check_external_urls(self):
        for m in re.finditer(r"<script[^>]+src=[\"'](https?:[^\"']+)", self.html, re.I):
            if not m.group(1).startswith(SCRIPT_HOSTS):
                self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()),
                         "script host is not on the allowlist: " + m.group(1), "cdn-allowlist",
                         "Use cdnjs.cloudflare.com or cdn.jsdelivr.net/npm/, or publish the file with the app.")
        for m in re.finditer(r"<link[^>]+href=[\"'](https?:[^\"']+)[^>]*>", self.html, re.I):
            if not re.search(r"rel=[\"']stylesheet", m.group(0), re.I):
                continue            # preconnect and friends are hints, not loads
            if not m.group(1).startswith(STYLE_HOSTS):
                self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()),
                         "stylesheet host is not on the allowlist: " + m.group(1), "cdn-allowlist",
                         "Only fonts.googleapis.com may serve a stylesheet. Inline or publish anything else.")
        for rel, src in self.css.items():
            for m in re.finditer(r"@import\s+(?:url\()?[\"']?(https?:[^\"')]+)", src):
                self.add(Severity.ERROR, rel, line_of(src, m.start()), "@import of an outside stylesheet: " + m.group(1),
                         "cdn-allowlist", "Link Google Fonts from index.html; publish other CSS with the app.")
        for rel, src in self.js.items():
            for m in re.finditer(r"""\bfetch\(\s*["'`](https?:[^"'`]+)""", strip_comments(src)):
                self.add(Severity.ERROR, rel, line_of(src, m.start()), "fetch() to an outside host is blocked: " + m.group(1),
                         "no-outside-fetch", "Outside data comes in through a capability, or is published with the app.")

    def _check_local_refs(self):
        listed = set(publish_files(self.dir))
        for m in re.finditer(r"<(?:script|link|img)[^>]+(?:src|href)=[\"']([^\"':]+)[\"']", self.html, re.I):
            ref = m.group(1)
            if ref.startswith("/"):
                self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()), "absolute path: " + ref,
                         "relative-paths", "Published paths are relative, with no leading slash.")
            elif ref.split("?")[0] not in listed:
                self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()), "file not found or not publishable: " + ref,
                         "local-ref-exists")
        mods = re.findall(r"<script[^>]+type=[\"']module[\"']", self.html, re.I)
        if self.js and not mods:
            self.add(Severity.WARNING, "index.html", None, 'no <script type="module">: the js/ files are never loaded', "module-entry")

    def _check_browser_dialogs(self):
        for rel, src in self.js.items():
            for m in re.finditer(r"(?<![\w.$])(?:window\.)?(alert|confirm|prompt)\s*\(", strip_comments(src)):
                self.add(Severity.ERROR, rel, line_of(src, m.start()), "%s() is blocked in the artifact frame" % m.group(1),
                         "no-browser-dialogs", "Use an in-page dialog (starter js/dialogs.js) or a toast.")

    def _check_download_links(self):
        for rel, src in [("index.html", self.html)] + list(self.js.items()):
            clean = strip_comments(src)
            for m in re.finditer(r"<a[^>]+\bdownload\b|\.download\s*=|setAttribute\(\s*[\"']download", clean):
                self.add(Severity.ERROR, rel, line_of(src, m.start()), "<a download> does nothing on the host", "no-a-download",
                         'Declare "downloads": true and call save({filename, data}); offer Copy as the fallback.')

    def _check_viewport_units(self):
        for rel, src in self.css.items():
            for m in re.finditer(r"(?<![\w-])(?:min-|max-)?height\s*:\s*100vh", strip_comments(src)):
                self.add(Severity.WARNING, rel, line_of(src, m.start()), "100vh: the frame height is not the screen height",
                         "no-100vh", "Let the page grow with its content, or use 100dvh with a min-height in px.")

    def _check_focus_ring(self):
        for rel, src in self.css.items():
            clean = strip_comments(src)
            if re.search(r"(?:^|[},\s])\*?:focus-visible\s*\{[^{}]*outline\s*:\s*(?!none|0\b)", clean):
                continue            # a global :focus-visible ring covers every element
            for m in re.finditer(r"([^{}]*)\{([^{}]*outline\s*:\s*(?:none|0)\b[^{}]*)\}", clean):
                sel = m.group(1).strip()
                if ":focus" in sel and re.search(r"box-shadow|border-color", m.group(2)):
                    continue        # the ring is replaced in the same rule
                if ":focus-visible" in sel or ":focus:not(:focus-visible)" in sel:
                    continue
                rest = re.escape(sel.split(",")[0].strip())
                if re.search(rest + r"[^{}]*:focus-visible[^{}]*\{[^{}]*(outline|box-shadow)", clean):
                    continue
                self.add(Severity.WARNING, rel, line_of(src, m.start(2)), "outline removed on `%s` with no :focus-visible style" % sel[:60],
                         "focus-ring", "Keyboard users lose their place. Add a :focus-visible outline for the same selector.")

    # ---------------------------------------------------------------- theme
    def _theme_blocks(self, src):
        """Return (light, dark_media, dark_attr): dicts of --token -> value, or None when the block is missing."""
        def decls(body):
            d = {m.group(1): " ".join(m.group(2).split()) for m in re.finditer(r"(--[\w-]+)\s*:\s*([^;]+);", body)}
            m = re.search(r"(?<![\w-])color-scheme\s*:\s*([^;]+);", body)
            if m:
                d["color-scheme"] = m.group(1).strip()
            return d
        clean = strip_comments(src)
        light = re.search(r"(?:^|[}\s]):root\s*\{([^}]*)\}", clean)
        media = re.search(r"@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme=[\"']light[\"']\]\)\s*\{([^}]*)\}", clean)
        attr = re.search(r":root\[data-theme=[\"']dark[\"']\]\s*\{([^}]*)\}", clean)
        return tuple(decls(b.group(1)) if b else None for b in (light, media, attr))

    def _check_theme_blocks(self):
        found = None
        for rel, src in self.css.items():
            blocks = self._theme_blocks(src)
            if blocks[0] is not None and any(k.startswith("--") for k in blocks[0]):
                found = (rel, blocks)
                break
        if not found:
            self.add(Severity.ERROR, "css/", None, "no :root token block found in any stylesheet", "theme-tokens",
                     "Copy starter/css/tokens.css and change the values.")
            return
        rel, (light, media, attr) = found
        if media is None:
            self.add(Severity.ERROR, rel, None, 'missing @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }',
                     "theme-three-state", "Without the :not() guard a viewer who picked Light on a dark system gets dark.")
        if attr is None:
            self.add(Severity.ERROR, rel, None, 'missing :root[data-theme="dark"] { ... }', "theme-three-state",
                     "The host sets data-theme when the viewer picks Dark on a light system.")
        if media is not None and attr is not None and media != attr:
            diff = sorted(k for k in set(media) | set(attr) if media.get(k) != attr.get(k))
            self.add(Severity.ERROR, rel, None, "the two dark blocks differ: " + ", ".join(diff[:8]), "theme-dark-blocks-match",
                     "They must be the same declarations. Edit one, paste it over the other.")
        for name, block in (("light", light), ("dark (media)", media), ("dark (attribute)", attr)):
            if block is not None and "color-scheme" not in block:
                self.add(Severity.WARNING, rel, None, "no color-scheme in the %s block" % name, "color-scheme",
                         "Native checkboxes, inputs and scrollbars stay white in dark mode without it.")
        if media is not None:
            for k in sorted(k for k in media if k.startswith("--") and k not in light):
                self.add(Severity.WARNING, rel, None, "%s is set for dark but not for light" % k, "theme-tokens")
        skip = {rel}
        for other, src in self.css.items():
            if other in skip:
                continue
            for m in re.finditer(r"#[0-9a-fA-F]{3,8}\b|(?<![\w-])rgba?\(", strip_comments(src)):
                self.add(Severity.WARNING, other, line_of(src, m.start()), "raw colour outside the token file: " + m.group(0),
                         "tokens-only", "Add a token to all three theme blocks and use var(--token).")

    # ---------------------------------------------------------------- modules
    def _check_imports(self):
        listed = set(publish_files(self.dir))
        for rel, src in self.js.items():
            base = (self.dir / rel).parent
            clean = strip_comments(src)
            refs = [(m.start(), m.group(1)) for m in re.finditer(r"""(?:^|\s)(?:import|export)\s[^"'`;]*?from\s*["']([^"']+)["']""", clean)]
            refs += [(m.start(), m.group(1)) for m in re.finditer(r"""(?:^|\s)import\s*["']([^"']+)["']""", clean)]
            refs += [(m.start(), m.group(1)) for m in re.finditer(r"""\bimport\(\s*["']([^"']+)["']""", clean)]
            refs += [(m.start(), m.group(1)) for m in re.finditer(r"""new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url""", clean)]
            for pos, ref in refs:
                if ref.startswith("http"):
                    if not ref.startswith(SCRIPT_HOSTS):
                        self.add(Severity.ERROR, rel, line_of(src, pos), "import host is not on the allowlist: " + ref, "cdn-allowlist")
                    continue
                if not ref.startswith("."):
                    self.add(Severity.ERROR, rel, line_of(src, pos), 'bare import "%s": there is no bundler' % ref, "relative-imports",
                             'Use "./file.js", or a full allowlisted CDN URL.')
                    continue
                target = (base / ref).resolve()
                try:
                    trel = target.relative_to(self.dir.resolve()).as_posix()
                except ValueError:
                    trel = None
                if trel is None or trel not in listed:
                    self.add(Severity.ERROR, rel, line_of(src, pos), "import target not found or not publishable: " + ref, "import-exists",
                             "Check the spelling and the .js extension; extensions are never added for you.")

    def _check_dom_ids(self):
        ids = set(re.findall(r"""\bid=["']([^"']+)["']""", self.html))
        made, made_prefix = set(), set()
        for src in self.js.values():
            made |= set(re.findall(r"""\bid\s*[:=]\s*["']([\w-]+)["']""", src))
            made_prefix |= set(re.findall(r"""\bid\s*[:=]\s*["']([\w-]+-)["']\s*\+""", src))
        for rel, src in self.js.items():
            clean = strip_comments(src)
            for m in re.finditer(r"""(?:\$|getElementById)\(\s*["']([\w-]+)["']\s*\)""", clean):
                if m.group(1) not in ids and m.group(1) not in made and not any(m.group(1).startswith(x) for x in made_prefix):
                    self.add(Severity.ERROR, rel, line_of(src, m.start()), 'id "%s" is not in index.html' % m.group(1), "dom-id-exists",
                             "A missing id is a null dereference at boot, which is a blank page on the host.")
        seen = {}
        for m in re.finditer(r"""\bid=["']([^"']+)["']""", self.html):
            if m.group(1) in seen:
                self.add(Severity.ERROR, "index.html", line_of(self.html, m.start()), 'duplicate id "%s"' % m.group(1), "dom-id-unique")
            seen[m.group(1)] = True

    def _check_reserved_names(self):
        p = self.dir / "preflight.js"
        if p.is_file():
            src = p.read_text(encoding="utf-8")
            if len(src.encode("utf-8")) > 8192 or not re.search(r"export\s+default\s+(async\s+)?function", src):
                self.add(Severity.ERROR, "preflight.js", None, "preflight.js is a reserved name with a fixed shape", "reserved-preflight",
                         "It must be a module of at most 8 KiB whose default export is a function. Rename your file if it is anything else.")

    def _check_runner_src(self):
        runner = self.dir / "js" / "runner.js"
        if not runner.is_file():
            return
        from mk_runner_src import render, problems
        src = runner.read_text(encoding="utf-8")
        for p in problems(src):
            self.add(Severity.ERROR, "js/runner.js", None, p, "runner-source")
        out = self.dir / "js" / "runner-src.js"
        if not out.is_file() or out.read_text(encoding="utf-8") != render(src):
            self.add(Severity.ERROR, "js/runner-src.js", None, "missing or stale: it does not match runner.js", "runner-src-fresh",
                     "python3 scripts/mk_runner_src.py " + str(self.dir))

    # ---------------------------------------------------------------- capabilities
    def _check_capabilities(self):
        p = self.dir / "capabilities.json"
        if not p.is_file():
            self.add(Severity.INFO, "capabilities.json", None, "no capabilities.json: checked as a page with no capabilities", "caps-file")
            return
        try:
            caps = json.loads(p.read_text(encoding="utf-8"))
        except ValueError as e:
            self.add(Severity.ERROR, "capabilities.json", None, "not valid JSON: %s" % e, "caps-json",
                     "No comments, no trailing commas.")
            return
        self.caps = caps
        for k, v in caps.items():
            if k not in KNOWN_CAPS:
                self.add(Severity.WARNING, "capabilities.json", None, 'unknown capability "%s"' % k, "caps-known")
            if k == "downloads":
                if v is not True:
                    self.add(Severity.ERROR, "capabilities.json", None, '"downloads" must be true', "caps-shape")
            elif not isinstance(v, dict):
                self.add(Severity.ERROR, "capabilities.json", None, '"%s" must be an object, got %s' % (k, json.dumps(v)), "caps-shape",
                         'Write "%s": {}' % k)
        if isinstance(caps.get("user"), dict) and not caps["user"].get("scopes"):
            self.add(Severity.WARNING, "capabilities.json", None, '"user" has no scopes', "caps-shape", '"user": { "scopes": ["profile"] }')
        if "assets" in caps:
            self.add(Severity.WARNING, "capabilities.json", None, '"assets" makes the artifact org-internal; only writers can upload',
                     "caps-assets", "Drop it unless the page really stores viewer files.")
        topics = (caps.get("room") or {}).get("topics") if isinstance(caps.get("room"), dict) else None
        if topics:
            if len(topics) > 16:
                self.add(Severity.ERROR, "capabilities.json", None, "%d room topics; the limit is 16" % len(topics), "room-topics")
            for t, lvl in topics.items():
                if lvl not in LEVELS:
                    self.add(Severity.ERROR, "capabilities.json", None, 'room topic "%s" has level "%s"' % (t, lvl), "room-topics")
        rules = (caps.get("db") or {}).get("rules") if isinstance(caps.get("db"), dict) else None
        if rules is not None:
            self._check_rules(rules)

    def _check_rules(self, rules):
        F = "capabilities.json"
        if not isinstance(rules, list):
            self.add(Severity.ERROR, F, None, "db.rules must be a list", "db-rules-shape")
            return
        if len(rules) > 64:
            self.add(Severity.ERROR, F, None, "%d db rules; the limit is 64" % len(rules), "db-rules-limit")
        by_path = {}
        for r in rules:
            path = r.get("path") if isinstance(r, dict) else None
            if not isinstance(path, str) or path.startswith("/") or path.endswith("/"):
                self.add(Severity.ERROR, F, None, 'rule needs a "path" with no leading or trailing slash ("" is the root): %s' % json.dumps(r), "db-rules-shape")
                continue
            if path in by_path:
                self.add(Severity.ERROR, F, None, 'two rules for "%s"' % path, "db-rules-shape")
            by_path[path] = r
            for k in r:
                if k not in ("path", "read", "write"):
                    self.add(Severity.ERROR, F, None, 'rule "%s": unknown key "%s"' % (path, k), "db-rules-shape")
            for k in ("read", "write"):
                if k in r and r[k] not in LEVELS:
                    self.add(Severity.ERROR, F, None, 'rule "%s": %s is "%s"; use one of %s' % (path, k, r[k], ", ".join(LEVELS)), "db-rules-level")
            if "read" not in r and "write" not in r:
                self.add(Severity.ERROR, F, None, 'rule "%s" sets neither read nor write' % path, "db-rules-shape")
            segs = path.split("/")
            if "{self}" in segs[:-1] or sum(s == "{self}" for s in segs) > 1:
                self.add(Severity.ERROR, F, None, 'rule "%s": {self} must be the last segment' % path, "db-rules-self-last")
            for s in segs:
                if "{" in s and s != "{self}":
                    self.add(Severity.ERROR, F, None, 'rule "%s": "%s" is not a placeholder; only {self} exists' % (path, s), "db-rules-self-last")
            if path.startswith("data/users") and path != "data/users/{self}":
                self.add(Severity.WARNING, F, None, 'rule "%s": data/users/<id>/ is already private to each viewer' % path, "db-rules-private",
                         "Rules are for shared collections. Remove this one.")
            if r.get("read") in LEVELS and r.get("write") in LEVELS and LEVELS.index(r["write"]) < LEVELS.index(r["read"]):
                self.add(Severity.WARNING, F, None, 'rule "%s": write (%s) is below read (%s); write is raised to the read level' % (path, r["write"], r["read"]),
                         "db-rules-write-below-read", "State the level you mean.")
        for path, r in by_path.items():
            if not path.endswith("/{self}"):
                continue
            prefix = path[: -len("/{self}")]
            if path == "data/users/{self}":
                root = by_path.get("", {})
                if root.get("write", "interact") == "interact":
                    self.add(Severity.INFO, F, None, 'rule "data/users/{self}" is redundant unless the root write level is raised', "db-rules-private")
                continue
            parent = by_path.get(prefix)
            if parent is None:
                self.add(Severity.WARNING, F, None, 'rule "%s" has no rule at "%s": everyone at the default level can write every doc there' % (path, prefix),
                         "db-rules-self-prefix", 'Add { "path": "%s", "read": "view", "write": "owner" } so only {self} opens a doc up.' % prefix)
            elif "read" not in parent or "write" not in parent:
                self.add(Severity.ERROR, F, None, 'rule "%s" must set BOTH read and write, because "%s" sits under it' % (prefix, path),
                         "db-rules-self-prefix", "The publish is rejected otherwise.")
            elif parent.get("write") in LEVELS and r.get("write", parent["write"]) in LEVELS and \
                    LEVELS.index(r.get("write", parent["write"])) >= LEVELS.index(parent["write"]):
                self.add(Severity.WARNING, F, None, 'rule "%s" does not open anything up: "%s" already allows write at %s' % (path, prefix, parent["write"]),
                         "db-rules-self-prefix", "Raise the prefix rule's write level (usually owner).")

    def _check_caps_used(self):
        caps = getattr(self, "caps", None)
        if caps is None:
            return
        used = {}
        for rel, src in self.js.items():
            for m in re.finditer(r"""(?:loadCap|claude\.use)\(\s*["'](\w+)["']""", strip_comments(src)):
                used.setdefault(m.group(1), (rel, line_of(src, m.start())))
        for name, (rel, line) in sorted(used.items()):
            if name not in caps:
                self.add(Severity.ERROR, rel, line, 'uses "%s" but capabilities.json does not declare it' % name, "caps-declared",
                         "use() resolves null for an undeclared capability, so the feature silently never appears.")
        for name in caps:
            if name not in used and name != "mcp":
                self.add(Severity.WARNING, "capabilities.json", None, 'declares "%s" but no file loads it' % name, "caps-unused",
                         "Every declared capability is a consent line the viewer reads. Remove what you do not use.")
        for rel, src in self.js.items():
            for m in re.finditer(r"""(?<!["'`.\w])(?:localStorage|sessionStorage|indexedDB)\b(?!["'`])""", strip_comments(src)):
                window = src[max(0, m.start() - 400): m.start()]
                if "try" not in window:
                    self.add(Severity.WARNING, rel, line_of(src, m.start()), "browser storage used without a try/catch nearby", "storage-guarded",
                             "The accessor itself can throw in a private window or a preview. Wrap every read and write.")
                    break

    def _check_sizes(self):
        files = publish_files(self.dir)
        if len(files) > 255:
            self.add(Severity.ERROR, ".", None, "%d files; the limit is 255 per publish" % len(files), "file-count")
        for rel in files + ["index.html"]:
            size = (self.dir / rel).stat().st_size
            if size > 16 * 1024 * 1024:
                self.add(Severity.ERROR, rel, None, "%.1f MB; the limit is 16 MB per file" % (size / 1048576), "file-size")


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1 or not Path(args[0]).is_dir():
        print(__doc__)
        return 2
    issues = PageValidator(Path(args[0])).validate()
    errors = [i for i in issues if i.severity is Severity.ERROR]
    warnings = [i for i in issues if i.severity is Severity.WARNING]
    if "--json" in sys.argv:
        print(json.dumps([dict(asdict(i), severity=i.severity.value) for i in issues], indent=2))
    else:
        for sev in (Severity.ERROR, Severity.WARNING, Severity.INFO):
            for i in (x for x in issues if x.severity is sev):
                where = i.file + (":%d" % i.line if i.line else "")
                print("%-8s%s  [%s]\n        %s" % (sev.name, where, i.rule, i.message))
                if i.suggestion:
                    print("        fix: " + i.suggestion)
        print("\n%d error(s), %d warning(s)" % (len(errors), len(warnings)))
        if not errors and not warnings:
            print("Page contract checks passed. This does not replace the tests or the host check.")
    return 1 if errors or ("--strict" in sys.argv and warnings) else 0


if __name__ == "__main__":
    sys.exit(main())
