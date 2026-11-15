#!/bin/sh
# 从分发入口把产物拉回来验一遍（CI smoke 步骤用）。
# 独立成脚本的原因：yml 的 commands 里出现 ": " 形态会被 YAML 当 map 解析。
set -eu

BASE="${1:-http://172.17.0.1:8088}"
DIR="/res/handscroll"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

apk add --no-cache curl unzip >/dev/null 2>&1 || true

echo "== 下载分发包 =="
curl -fsS --noproxy '*' -o "$TMP/hs.zip" "$BASE$DIR/handscroll-release.zip"
test -s "$TMP/hs.zip"

echo "== 校验 sha256 与分发区记录一致 =="
curl -fsS --noproxy '*' -o "$TMP/hs.sha" "$BASE$DIR/handscroll-release.zip.sha256"
EXPECT=$(cut -d' ' -f1 < "$TMP/hs.sha")
ACTUAL=$(sha256sum "$TMP/hs.zip" | cut -d' ' -f1)
[ "$EXPECT" = "$ACTUAL" ] || { echo "sha256 不一致 expect=$EXPECT actual=$ACTUAL"; exit 1; }

echo "== 校验 zip 内容 =="
mkdir -p "$TMP/hs"
unzip -o -q "$TMP/hs.zip" -d "$TMP/hs"
test -f "$TMP/hs/manifest.json"
grep -q '"manifest_version": *3' "$TMP/hs/manifest.json"
test -f "$TMP/hs/background.js"
test -f "$TMP/hs/popup.html"
test -f "$TMP/hs/options.html"
test -f "$TMP/hs/result.html"

echo "== 校验版本查询接口 =="
PKG_VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$TMP/hs/manifest.json" | head -1)
test -n "$PKG_VERSION"
curl -fsS --noproxy '*' -o "$TMP/v.json" "$BASE$DIR/version.json"
grep -q "\"version\": \"v$PKG_VERSION\"" "$TMP/v.json"
grep -q "\"url\": \"/res/handscroll/handscroll-release.zip\"" "$TMP/v.json"
grep -q '"command":' "$TMP/v.json"
curl -fsS --noproxy '*' -o "$TMP/v.txt" "$BASE$DIR/version.txt"
printf 'v%s\n' "$PKG_VERSION" > "$TMP/v.expected"
cmp "$TMP/v.expected" "$TMP/v.txt"
echo "version endpoint OK -> v$PKG_VERSION"

echo "== 校验首页清单已收录 =="
curl -fsS --noproxy '*' "$BASE/res/manifest.json" | grep -q '"id": "handscroll"'

echo "smoke OK -> $(wc -c < "$TMP/hs.zip") bytes"
