#!/usr/bin/env bash
# Install Godot, its export templates, the supporting tools and the gdcli wrapper.
# Safe to re-run: every step is skipped when already done.
#
#   bash install/install.sh [--no-android] [--no-web] [--no-apt]
#
# Environment:
#   GODOT_VERSION  release tag to install        (default 4.7-stable)
#   GDCLI_HOME     where Godot and gdcli live    (default ~/.local/share/gdcli)
#   BIN_DIR        where the gdcli command goes  (default /usr/local/bin, else ~/.local/bin)
set -euo pipefail

GODOT_VERSION="${GODOT_VERSION:-4.7-stable}"
GDCLI_HOME="${GDCLI_HOME:-$HOME/.local/share/gdcli}"
WANT_ANDROID=1; WANT_WEB=1; WANT_APT=1
for arg in "$@"; do
  case "$arg" in
    --no-android) WANT_ANDROID=0 ;;
    --no-web) WANT_WEB=0 ;;
    --no-apt) WANT_APT=0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(dirname "$HERE")"
BASE="https://github.com/godotengine/godot/releases/download/${GODOT_VERSION}"
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64) GODOT_ARCH="x86_64" ;;
  aarch64|arm64) GODOT_ARCH="arm64" ;;
  *) echo "unsupported CPU: $ARCH" >&2; exit 1 ;;
esac
[ "$(uname -s)" = "Linux" ] || { echo "this installer supports Linux only" >&2; exit 1; }

say()  { printf '\n== %s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
WARNINGS=()
note() { WARNINGS+=("$*"); warn "$*"; }

if [ -n "${BIN_DIR:-}" ]; then :
elif [ -w /usr/local/bin ]; then BIN_DIR=/usr/local/bin
else BIN_DIR="$HOME/.local/bin"; fi
mkdir -p "$GDCLI_HOME" "$BIN_DIR"

# ---------------------------------------------------------------- system packages
SUDO=""
if [ "$(id -u)" != "0" ]; then
  if command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then SUDO="sudo"; else WANT_APT=0; note "not root and no passwordless sudo: skipping system packages"; fi
fi

apt_install() {
  local missing=()
  for pkg in "$@"; do dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg"); done
  [ ${#missing[@]} -eq 0 ] && return 0
  if [ -z "${APT_UPDATED:-}" ]; then $SUDO apt-get update -qq >/dev/null 2>&1 || true; APT_UPDATED=1; fi
  echo "  installing: ${missing[*]}"
  DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y -qq "${missing[@]}" >/dev/null 2>&1
}

if [ "$WANT_APT" = 1 ] && command -v apt-get >/dev/null 2>&1; then
  say "System packages"
  apt_install curl unzip python3 ca-certificates || note "could not install base tools"
  # Virtual display plus Mesa software rendering, for screenshots without a GPU.
  apt_install xvfb libgl1-mesa-dri libglx-mesa0 libxcursor1 libxinerama1 libxrandr2 libxi6 libfontconfig1 \
    || note "could not install xvfb/mesa: 'gdcli run --shot' will not work"
  if [ "$WANT_ANDROID" = 1 ]; then
    command -v java >/dev/null 2>&1 || apt_install default-jdk-headless || note "could not install Java"
    apt_install android-sdk apksigner zipalign || note "could not install Android tools: 'gdcli export apk' will not work"
  fi
elif [ "$WANT_APT" = 1 ]; then
  note "apt-get not found: install xvfb, Mesa, Java and the Android SDK build tools yourself"
fi

# -------------------------------------------------------------------------- Godot
say "Godot ${GODOT_VERSION}"
STAMP="$GDCLI_HOME/godot.version"
if [ -x "$GDCLI_HOME/godot" ] && [ "$(cat "$STAMP" 2>/dev/null)" = "$GODOT_VERSION" ]; then
  echo "  already installed"
else
  TMP="$(mktemp -d)"
  ZIP="Godot_v${GODOT_VERSION}_linux.${GODOT_ARCH}.zip"
  echo "  downloading $ZIP"
  curl -fsSL --retry 3 -o "$TMP/godot.zip" "$BASE/$ZIP"
  unzip -q -o "$TMP/godot.zip" -d "$TMP"
  mv "$TMP/Godot_v${GODOT_VERSION}_linux.${GODOT_ARCH}" "$GDCLI_HOME/godot"
  chmod +x "$GDCLI_HOME/godot"
  echo "$GODOT_VERSION" > "$STAMP"
  rm -rf "$TMP"
fi
GODOT_FULL="$("$GDCLI_HOME/godot" --headless --version | tail -1)"
echo "  $GODOT_FULL"
ln -sf "$GDCLI_HOME/godot" "$BIN_DIR/godot"

# --------------------------------------------------------------- export templates
# Template folder name is the version up to the release channel: 4.7.stable, 4.6.1.stable
TPL_NAME="$(echo "$GODOT_FULL" | sed -E 's/^([0-9.]+\.[a-z]+[0-9]*)\..*/\1/')"
TPL_DIR="$HOME/.local/share/godot/export_templates/$TPL_NAME"
MEMBERS=()
if [ "$WANT_WEB" = 1 ]; then MEMBERS+=(web_nothreads_release.zip web_nothreads_debug.zip); fi
if [ "$WANT_ANDROID" = 1 ]; then MEMBERS+=(android_debug.apk android_release.apk); fi
NEED=()
for m in "${MEMBERS[@]}"; do [ -s "$TPL_DIR/$m" ] || NEED+=("$m"); done
if [ ${#NEED[@]} -gt 0 ]; then
  say "Export templates (${NEED[*]})"
  mkdir -p "$TPL_DIR"
  TPZ_URL="$BASE/Godot_v${GODOT_VERSION}_export_templates.tpz"
  if python3 "$HERE/fetch_templates.py" "$TPZ_URL" "$TPL_DIR" version.txt "${NEED[@]}"; then :
  else
    warn "partial download failed; fetching the full archive (about 1.3 GB)"
    TMP="$(mktemp -d)"
    curl -fsSL --retry 3 -o "$TMP/templates.tpz" "$TPZ_URL"
    for m in version.txt "${NEED[@]}"; do unzip -q -o -j "$TMP/templates.tpz" "templates/$m" -d "$TPL_DIR"; done
    rm -rf "$TMP"
  fi
else
  say "Export templates"; echo "  already installed"
fi

# --------------------------------------------------------------- Android signing
if [ "$WANT_ANDROID" = 1 ]; then
  say "Android debug signing key"
  KS="$GDCLI_HOME/debug.keystore"
  if [ -s "$KS" ]; then echo "  already present"
  elif command -v keytool >/dev/null 2>&1; then
    keytool -genkeypair -keystore "$KS" -storepass android -alias androiddebugkey -keypass android \
      -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
    echo "  created $KS"
  else note "keytool not found: cannot create a signing key, 'gdcli export apk' will not work"; fi
fi

# -------------------------------------------------------------------------- gdcli
say "gdcli"
mkdir -p "$GDCLI_HOME/src"
cp "$SKILL_DIR/src/gdcli" "$SKILL_DIR/src/harness.gd" "$GDCLI_HOME/src/"
chmod +x "$GDCLI_HOME/src/gdcli"
ln -sf "$GDCLI_HOME/src/gdcli" "$BIN_DIR/gdcli"
echo "  installed to $BIN_DIR/gdcli"
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) note "$BIN_DIR is not on PATH; run: export PATH=\"$BIN_DIR:\$PATH\"" ;; esac

# Optional: browser smoke test of web builds needs Chrome plus playwright.
if command -v google-chrome >/dev/null 2>&1 || command -v chromium >/dev/null 2>&1 || command -v chromium-browser >/dev/null 2>&1; then
  python3 -c "import playwright" 2>/dev/null || python3 -m pip install -q --break-system-packages playwright >/dev/null 2>&1 \
    || python3 -m pip install -q playwright >/dev/null 2>&1 || true
fi

say "Result"
GDCLI_HOME="$GDCLI_HOME" "$BIN_DIR/gdcli" doctor
if [ ${#WARNINGS[@]} -gt 0 ]; then
  printf '\n%d warning(s):\n' "${#WARNINGS[@]}"; printf '  - %s\n' "${WARNINGS[@]}"
fi
