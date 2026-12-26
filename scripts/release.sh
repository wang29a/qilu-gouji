#!/usr/bin/env bash
# Run from pnpm on the publishing machine. The SSH profile is local and ignored by Git.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-check}
[[ $mode == check || $mode == publish ]] || exit 2
profile=.env.gouji-ssh
[[ -s $profile ]] || { echo "本机缺少 $profile，请使用已配置的发布机。" >&2; exit 1; }
host=$(ssh -TG -F "$profile" gouji-prod | awk '$1=="hostname" {print $2}')
[[ $host =~ ^[a-zA-Z0-9.-]+$ && $host != gouji-prod ]] || exit 1
remote() { ssh -T -F "$profile" gouji-prod "$@"; }
status=$(remote bash -s -- check "$host" <scripts/release-host.sh)
echo "$status"
old=$(echo "$status" | awk '/^CURRENT / {print $2}')
[[ $old =~ ^gouji-[a-zA-Z0-9.-]+$ ]] || exit 1
echo "https://$host/"
curl --fail --silent --show-error --max-time 12 "https://$host/health"
echo
[[ $mode == publish ]] || exit 0
echo "$status" | grep -qx 'IDLE' || { echo '存在房间或连接，未发布。' >&2; exit 1; }

tmp=$(mktemp -d "${TMPDIR:-/tmp}/gouji-release.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
stage=$tmp/stage
mkdir "$stage"
# Include uncommitted code, new files and workspace dependencies in the source fingerprint.
fingerprint() {
  git ls-files -co --exclude-standard -z -- apps packages scripts package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json |
    python3 -c 'import hashlib,os,sys
h=hashlib.sha256()
for name in sorted(sys.stdin.buffer.read().split(b"\0")):
    if os.path.isfile(name):
        h.update(name+b"\0"+hashlib.sha256(open(name,"rb").read()).digest())
print(h.hexdigest())'
}
source_id=$(fingerprint)
commit=$(git rev-parse HEAD)
pnpm qa
cp -R apps/web/dist "$stage/web"
test -s "$stage/web/index.html"
test ! -e "$stage/web/large.html"
pnpm exec esbuild apps/server/src/index.ts --bundle --platform=node --target=node24 --format=esm \
  --banner:js="import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" \
  --outfile="$stage/server.mjs"
node --check "$stage/server.mjs"
verify_source() {
  [[ $(fingerprint) == "$source_id" && $(git rev-parse HEAD) == "$commit" ]] ||
    { echo '验收期间源码发生变化，停止发布。' >&2; exit 1; }
}
verify_source
tag="gouji-$(date -u +%Y%m%d-%H%M%S)-${source_id:0:12}"
echo "$commit+workspace.$source_id" >"$stage/revision"
(
  cd "$stage"
  # The public web directory must never contain links into the workstation.
  test -z "$(find web -type l -print -quit)"
  find web -type f -exec shasum -a 256 {} + >expected
  shasum -a 256 server.mjs revision >>expected
  COPYFILE_DISABLE=1 tar -czf "$tmp/package.tgz" server.mjs revision expected web
)
digest=$(shasum -a 256 "$tmp/package.tgz" | awk '{print $1}')
echo "上传 $tag"
remote "umask 077; set -C; cat > $tag.tgz" <"$tmp/package.tgz"
verify_source
remote bash -s -- publish "$host" "$old" "$tag" "$digest" <scripts/release-host.sh
echo '正在从公网复核版本'
for file in index.html rules.html $(grep -Eo 'assets/main-[A-Za-z0-9_-]+\.(js|css)' "$stage/web/index.html"); do
  curl --fail --silent --show-error --max-time 20 --retry 2 "https://$host/$file" | cmp - "$stage/web/$file"
done
curl -fsS --max-time 15 --retry 2 "https://$host/health" | grep '"ok":true'
echo "已验证 https://$host/ $tag"
