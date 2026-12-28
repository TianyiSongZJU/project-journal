#!/bin/sh
set -eu
JOURNAL_ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
JOURNAL_GO=${JOURNAL_GO:-go}
JOURNAL_TARGET="${JOURNAL_OUTPUT_DIR:-$JOURNAL_ROOT}/项目手记.app"
# A fixed local identity keeps the host's designated requirement stable.
# The preference contains only the public leaf certificate fingerprint.
JOURNAL_SIGN_FILE="$HOME/Library/Application Support/ProjectJournal/signing-identity"
JOURNAL_KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
JOURNAL_ID=${JOURNAL_SIGN_IDENTITY:-}
if [ -z "$JOURNAL_ID" ] && [ -e "$JOURNAL_SIGN_FILE" ]; then
 JOURNAL_ID=$(cat "$JOURNAL_SIGN_FILE")
 if [ -z "$JOURNAL_ID" ]; then echo "本机签名配置为空，已停止构建" >&2; exit 1; fi
fi
if [ -n "$JOURNAL_ID" ]; then
 case "$JOURNAL_ID" in *[!0-9a-fA-F]*) echo "请使用签名证书的完整 SHA-1 指纹" >&2; exit 1;; esac
 # A local self-signed development certificate is intentionally not a
 # trusted identity, so `security find-identity` reports zero valid identities
 # even though codesign can use the matching certificate and private key.
 # Check the certificate directly and let the real signing steps below prove
 # that the private key is usable.
 if [ "${#JOURNAL_ID}" -ne 40 ] || ! security find-certificate -a -Z "$JOURNAL_KEYCHAIN" 2>/dev/null | grep -Fiq "SHA-1 hash: $JOURNAL_ID"; then
  echo "本机签名身份不可用，请检查钥匙串，未替换原应用" >&2; exit 1
 fi
else
 if [ -e "$JOURNAL_TARGET" ] && ! codesign -dv "$JOURNAL_TARGET" 2>&1 | grep -q '^Signature=adhoc$'; then
  echo "不能以临时签名覆盖已有签名的应用，请配置 JOURNAL_SIGN_IDENTITY" >&2; exit 1
 fi
 JOURNAL_ID=-
fi
JOURNAL_TMP=$(mktemp -d "${JOURNAL_TARGET%/*}/.journal-build.XXXXXX")
JOURNAL_APP="$JOURNAL_TMP/项目手记.app"
trap 'if [ ! -e "$JOURNAL_TMP/previous.app" ]; then rm -rf "$JOURNAL_TMP"; fi' EXIT
cd "$JOURNAL_ROOT/src"
for JOURNAL_ARCH in arm64 amd64; do
 GOOS=darwin GOARCH="$JOURNAL_ARCH" CGO_ENABLED=0 "$JOURNAL_GO" build -mod=vendor -trimpath -ldflags='-s -w' -o "$JOURNAL_TMP/core-$JOURNAL_ARCH" .
done
swiftc -O -module-cache-path "$JOURNAL_TMP/swift-arm64" -target arm64-apple-macos13.0 macos.swift AutoObserver.swift VisionCapture.swift -o "$JOURNAL_TMP/window-arm64"
swiftc -O -module-cache-path "$JOURNAL_TMP/swift-amd64" -target x86_64-apple-macos13.0 macos.swift AutoObserver.swift VisionCapture.swift -o "$JOURNAL_TMP/window-amd64"
mkdir -p "$JOURNAL_APP/Contents/MacOS" "$JOURNAL_APP/Contents/Resources"
cp "$JOURNAL_ROOT/assets/Info.plist" "$JOURNAL_APP/Contents/Info.plist"
cp "$JOURNAL_ROOT/assets/icons/AppIcon.icns" "$JOURNAL_APP/Contents/Resources/AppIcon.icns"
lipo -create "$JOURNAL_TMP/core-arm64" "$JOURNAL_TMP/core-amd64" -output "$JOURNAL_TMP/journal-core"
lipo -create "$JOURNAL_TMP/window-arm64" "$JOURNAL_TMP/window-amd64" -output "$JOURNAL_TMP/ProjectJournal"
codesign --force --timestamp=none --sign "$JOURNAL_ID" "$JOURNAL_TMP/journal-core"
codesign --verify --strict "$JOURNAL_TMP/journal-core"
cp "$JOURNAL_TMP/journal-core" "$JOURNAL_APP/Contents/Resources/journal-core.next"
mv -f "$JOURNAL_APP/Contents/Resources/journal-core.next" "$JOURNAL_APP/Contents/Resources/journal-core"
cp "$JOURNAL_TMP/ProjectJournal" "$JOURNAL_APP/Contents/MacOS/ProjectJournal.next"
mv -f "$JOURNAL_APP/Contents/MacOS/ProjectJournal.next" "$JOURNAL_APP/Contents/MacOS/ProjectJournal"
JOURNAL_GO="$JOURNAL_GO" sh "$JOURNAL_ROOT/scripts/copy-release-licenses.sh" "$JOURNAL_APP/Contents/Resources/licenses"
codesign --force --timestamp=none --sign "$JOURNAL_ID" "$JOURNAL_APP"
codesign --verify --deep --strict "$JOURNAL_APP"

if [ "$JOURNAL_ID" != "-" ]; then
 codesign --verify --strict -R="identifier \"local.projectjournal.desktop\" and certificate leaf = H\"$JOURNAL_ID\"" "$JOURNAL_APP"
 codesign --verify --strict -R="certificate leaf = H\"$JOURNAL_ID\"" "$JOURNAL_APP/Contents/Resources/journal-core"
fi

# Keep the previous app intact until both binaries and the bundle have passed verification.
codesign --verify --strict "$JOURNAL_APP/Contents/Resources/journal-core"
if [ -e "$JOURNAL_TARGET" ]; then mv "$JOURNAL_TARGET" "$JOURNAL_TMP/previous.app"; fi
if ! mv "$JOURNAL_APP" "$JOURNAL_TARGET"; then
 if [ -e "$JOURNAL_TMP/previous.app" ]; then mv "$JOURNAL_TMP/previous.app" "$JOURNAL_TARGET"; fi
 exit 1
fi
rm -rf "$JOURNAL_TMP/previous.app"
