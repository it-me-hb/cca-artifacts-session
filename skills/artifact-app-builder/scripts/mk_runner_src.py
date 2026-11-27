#!/usr/bin/env python3
"""
mk_runner_src.py - turn js/runner.js into js/runner-src.js (the same code as an exported string).

Why: the sandbox ladder needs the runner as a STRING for its Blob-worker and iframe rungs, and a
multi-file artifact has no build step. Run this after every edit to runner.js.

Usage:
    python3 mk_runner_src.py <app-dir>            # writes <app-dir>/js/runner-src.js
    python3 mk_runner_src.py <app-dir> --check    # exit 1 if runner-src.js is missing or stale
    python3 mk_runner_src.py path/to/runner.js    # a runner.js anywhere; writes next to it
"""
import json
import re
import sys
from pathlib import Path

BANNER = "// GENERATED from runner.js by scripts/mk_runner_src.py. Do not edit; re-run the script.\n"


def render(src: str) -> str:
    return BANNER + "export const RUNNER_SOURCE = " + json.dumps(src) + ";\n"


def problems(src: str) -> list:
    out = []
    bad = sorted({c for c in src if ord(c) > 127})
    if bad:
        out.append("runner.js must be ASCII; found: " + " ".join(repr(c) for c in bad[:8]))
    if "</script" in src.lower():
        out.append('runner.js contains "</script": it would end the iframe srcdoc early')
    if re.search(r"^\s*(import|export)\s", src, re.M):
        out.append("runner.js must not use import or export: it runs as a classic script")
    return out


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    if len(args) != 1:
        print(__doc__)
        return 2
    target = Path(args[0])
    runner = target if target.is_file() else target / "js" / "runner.js"
    if not runner.is_file():
        print("not found: %s" % runner)
        return 2
    src = runner.read_text(encoding="utf-8")
    errs = problems(src)
    for e in errs:
        print("ERROR  " + e)
    if errs:
        return 1
    out = runner.with_name("runner-src.js")
    want = render(src)
    if check:
        if not out.is_file() or out.read_text(encoding="utf-8") != want:
            print("STALE  %s does not match %s; re-run without --check" % (out.name, runner.name))
            return 1
        print("ok     %s matches %s" % (out.name, runner.name))
        return 0
    out.write_text(want, encoding="utf-8")
    print("wrote  %s (%d bytes)" % (out, len(want)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
