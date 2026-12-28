#!/bin/bash
set -euo pipefail
set +x
cd "$(dirname "$0")"
source toolchain.sh
umask 077
dir="$HOME/.local/share/qilu-gouji/android"
backup="$HOME/Library/Application Support/QiluGoujiAndroid/backup"
service=com.qilugouji.offline.release
key="$dir/qilu-release.p12"
if [[ -e release-cert.sha256 || -e "$key" || -e "$backup/qilu-release.p12" ]] ||
    /usr/bin/security find-generic-password -s "$service" -a qilu >/dev/null 2>&1; then
  echo "已有签名记录，禁止覆盖。请恢复原密钥和钥匙串。" >&2
  exit 1
fi
mkdir -p "$dir" "$backup"
password=$(openssl rand -hex 32)
printf 'add-generic-password -a qilu -s %s -w %s\n' "$service" "$password" | /usr/bin/security -i >/dev/null 2>&1
[[ "$(/usr/bin/security find-generic-password -s "$service" -a qilu -w)" == "$password" ]]
QILU_PASSWORD="$password" keytool -genkeypair -storetype PKCS12 -keystore "$key" \
  -alias qilu -dname 'CN=Qilu Gouji Android' -keyalg RSA -keysize 3072 -validity 15000 -storepass:env QILU_PASSWORD
cp "$key" "$backup/"
cmp "$key" "$backup/qilu-release.p12"
cert=$(QILU_PASSWORD="$password" keytool -exportcert -keystore "$key" -alias qilu -storepass:env QILU_PASSWORD | shasum -a 256 | awk '{print $1}')
unset password
printf '%s\n' "$cert" >release-cert.sha256
