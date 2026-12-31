#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dir=$(mktemp -d build/check.XXXXXX)
echo "$dir"
ditto -x -k "${1:-dist/Qilu-Metal-$(uname -m).zip}" "$dir"
apps=("$dir"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app="${apps[0]}"
codesign --verify --strict --deep "$app"
plutil -lint "$app/Contents/Info.plist"
cmp "$app/Contents/Resources/assets/game.js" build/assets/game.js
node --import tsx bench/pairs.mjs "$app" "$dir"
node --import tsx bench/cold.mjs "$app" "$dir"
bash bench/reference.sh
node bench/menus.mjs
node bench/events.mjs "$dir"
touch "$dir/smoke"
"$app/Contents/MacOS/qilu-metal" --bench "$dir" > "$dir/rust-frames.json"
build/AppKit --bench "$dir" > "$dir/swift-frames.json"
python3 - "$dir" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1])
def trace(mode):
    return [(row[0], row[3]) for row in json.loads((p/(mode+'-frames.json')).read_text())]
assert trace('rust') == trace('swift')
print('OK',len(trace('rust')),'matching command counts')
rows = json.loads((p/'rust-frames.json').read_text())
hand = [r for r in rows if r[0] in ('pick','drag')]
assert hand and all(0 < r[4] < r[3] for r in hand)
print('OK', len(hand), 'pick/drag frames batched')
PY
