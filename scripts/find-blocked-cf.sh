#!/usr/bin/env bash
# Lists popular CurseForge mods that block downloads by other apps, to test the
# blocked-mods list in Export → Prism (mixed).
#   scripts/find-blocked-cf.sh [mc version] [loader] [how many popular mods to check]
#   e.g. scripts/find-blocked-cf.sh 1.21.1 neoforge 300
# Reads the CurseForge key saved in the app (macOS may ask whether this tool
# may read it), or CURSEFORGE_API_KEY if set. Only talks to api.curseforge.com.
set -euo pipefail
cd "$(dirname "$0")/../src-tauri"
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
export PATH="$HOME/.cargo/bin:$PATH"
exec cargo run -q --release --example find_blocked_cf -- "$@"
