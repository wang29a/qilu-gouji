#!/usr/bin/env bash
# Run over SSH with bash -s. Only the publish action may write to the release tree.
set -Eeuo pipefail
mode=$1
host=$2
root=/opt/gouji
cd "$root"
old=$(readlink -f current)
[[ $old == "$root/releases/gouji-"* ]]
echo "CURRENT ${old##*/}"
cat "$old/revision"
systemctl is-active gouji
(cd "$old" && sha256sum --quiet -c manifest)
sudo -n nginx -t
sudo -n test -s /var/lib/gouji/data/gouji.db
# The health endpoint counts only public rooms. Include established WebSockets as well.
idle_status() {
  local health connections
  connections=$(ss -Htn state established '( sport = :3001 )' | wc -l)
  health=$(curl -fsS --max-time 3 http://127.0.0.1:3001/health)
  echo "HEALTH $health CONNECTIONS $connections"
  if [[ $health == '{"ok":true,"rooms":0}' && $connections -eq 0 ]]; then echo IDLE; else echo BUSY; fi
}
check_idle() {
  local state
  state=$(idle_status)
  echo "$state"
  [[ $state == *IDLE ]] || { echo '存在房间或连接，未切换。' >&2; exit 1; }
}
if [[ $mode == check ]]; then idle_status; exit 0; fi
[[ $mode == publish && $3 == "${old##*/}" ]]
tag=$4
digest=$5
[[ $tag =~ ^gouji-[0-9]{8}-[0-9]{6}-[a-f0-9]{12}$ && $digest =~ ^[a-f0-9]{64}$ ]]
new="$root/releases/$tag"
backup="$root/backups/before-$tag.db"
archive="$HOME/$tag.tgz"
exec 9<"$root/releases"
flock -n 9
trap 'rm -f -- "$archive"' EXIT
echo "$digest  $archive" | sha256sum -c -
check_idle
test "$(readlink -f current)" = "$old"
sudo -n mkdir -m 755 "$new"
cd "$new"
sudo -n tar --no-same-owner -xzf "$archive" -C "$new"
# Keep older lazy chunks for browsers that loaded the preceding HTML.
sudo -n cp -an "$old/web/assets/." web/assets/
sudo -n chmod -R u=rwX,go=rX .
sha256sum --quiet -c expected
"$root/bin/node" --check server.mjs
{ find web -type f -exec sha256sum {} +; sha256sum server.mjs revision; } | sudo -n tee manifest >/dev/null
sha256sum --quiet -c manifest
sudo -n python3 - "$backup" <<'PY'
import os,sqlite3,sys
os.umask(0o077)
db=sqlite3.connect("file:/var/lib/gouji/data/gouji.db?mode=ro",uri=True)
assert not os.path.exists(sys.argv[1])
dest=sqlite3.connect(sys.argv[1])
db.backup(dest)
assert dest.execute("pragma integrity_check").fetchone()==("ok",)
dest.close()
print("已校验数据库备份",sys.argv[1])
PY

# Exercise the production Node binary and an isolated copy of the database before switching.
sudo -n cat "$backup" | sudo -n systemd-run --quiet --wait --pipe --collect \
  -p DynamicUser=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes \
  -p NoNewPrivileges=yes -p RuntimeMaxSec=35 -p UMask=0077 \
  -E NODE_ENV=production -E HOST=127.0.0.1 -E PORT=43172 /bin/bash -ec '
  cd "$(mktemp -d)"
  mkdir data
  cat >data/gouji.db
  /opt/gouji/bin/node "$1/server.mjs" >run.log 2>&1 &
  pid=$!
  trap "kill $pid 2>/dev/null || true" EXIT
  for i in {1..40}; do
    kill -0 "$pid" 2>/dev/null || { tail -15 run.log; exit 1; }
    if curl -fs --max-time 2 http://127.0.0.1:43172/health | grep -q "\"ok\":true"; then break; fi
    sleep .25
  done
  kill -0 "$pid"
  curl -fsS http://127.0.0.1:43172/api/presets >/dev/null
  test "$(curl -sS -o /dev/null -w "%{http_code}" http://127.0.0.1:43172/api/replays)" = 401
' _ "$new"

switch_to() {
  sudo -n ln -s "$1" "$root/.$tag-link"
  sudo -n mv -Tf "$root/.$tag-link" "$root/current"
  sudo -n systemctl restart gouji
}
restore() {
  trap - ERR HUP INT TERM
  if [[ $(readlink -f "$root/current") == "$new" ]]; then
    echo "检查失败，回切 $old" >&2
    switch_to "$old"
  fi
  exit 1
}
origin() { curl -sS --max-time 8 --resolve "$host:443:127.0.0.1" "$@"; }
test "$(readlink -f "$root/current")" = "$old"
check_idle
trap restore ERR HUP INT TERM
switch_to "$new"
for i in {1..40}; do
  if curl -fs --max-time 2 http://127.0.0.1:3001/health | grep -q '"ok":true'; then break; fi
  sleep .25
done
systemctl is-active gouji
test "$(readlink -f "$root/current")" = "$new"
origin -f "https://$host/health" | grep '"ok":true'
origin -f "https://$host/" | cmp - web/index.html
for file in $(grep -Eo 'assets/main-[A-Za-z0-9_-]+\.(js|css)' web/index.html); do
  origin -f "https://$host/$file" | cmp - "web/$file"
done
test "$(origin -o /dev/null -w '%{http_code}' "https://$host/api/replays")" = 401
sudo -n python3 - "$backup" <<'PY'
import sqlite3,sys
db=sqlite3.connect("file:/var/lib/gouji/data/gouji.db?mode=ro",uri=True)
before=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
assert db.execute("pragma quick_check").fetchone()==("ok",)
for table in ["users","matches","match_events","replays","replay_players","solo_saves"]:
    sql="select count(*) from "+table
    assert db.execute(sql).fetchone()[0]>=before.execute(sql).fetchone()[0]
print("数据库与存档检查通过")
PY
trap - ERR HUP INT TERM
echo "PUBLISHED $tag"
