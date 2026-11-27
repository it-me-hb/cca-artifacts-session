#!/usr/bin/env python3
"""
mkfiles.py - print the `files` input for publishing a multi-file artifact app.

The publish call takes  file_path = <app-dir>/index.html,  root = <app-dir>,  files = <this list>.
`files` must be a literal JSON list of {"path": ...}; a forgotten file is a 404 on the host and,
for a module, a blank page. This script walks the app directory so nothing is forgotten, and
leaves out everything that is for the builder only (tests, stubs, seeds, screenshots).

Usage:
    python3 mkfiles.py <app-dir>            # the JSON list, ready to paste as `files`
    python3 mkfiles.py <app-dir> --call     # the whole publish input: file_path, root, files, capabilities
    python3 mkfiles.py <app-dir> --list     # one path per line
"""
import json
import sys
from pathlib import Path

# Never published: builder-only files. index.html is the page itself (file_path), not a supporting file.
SKIP_NAMES = {"index.html", "capabilities.json", "test.html", "README.md", "package.json", "package-lock.json"}
SKIP_DIRS = {"seed", "shots", "node_modules", "__pycache__", "tests", "test"}
SKIP_SUFFIXES = (".py", ".pyc", ".mjs", ".test.js", ".map", ".zip", ".skill", ".log")
SKIP_PREFIXES = ("_", ".")          # _stub.js, .DS_Store


def publish_files(app_dir: Path) -> list:
    out = []
    for p in sorted(app_dir.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(app_dir)
        if any(part in SKIP_DIRS or part.startswith(SKIP_PREFIXES) for part in rel.parts):
            continue
        if rel.name in SKIP_NAMES and len(rel.parts) == 1:
            continue
        if rel.name.endswith(SKIP_SUFFIXES):
            continue
        out.append(rel.as_posix())
    return out


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1 or not (Path(args[0]) / "index.html").is_file():
        print(__doc__)
        return 2
    app = Path(args[0]).resolve()
    files = publish_files(app)
    if "--list" in sys.argv:
        print("\n".join(files))
    elif "--call" in sys.argv:
        call = {"file_path": str(app / "index.html"), "root": str(app), "files": [{"path": f} for f in files]}
        caps = app / "capabilities.json"
        if caps.is_file():
            call["capabilities"] = json.loads(caps.read_text(encoding="utf-8"))
        print(json.dumps(call, indent=2))
        print("\n# First publish: add icon and description. Republish of an existing artifact: read it first, then add url.",
              file=sys.stderr)
    else:
        print(json.dumps([{"path": f} for f in files]))
    if "preflight.js" in files:
        print("# note: preflight.js is a reserved name; see references/patterns/publishing.md", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
