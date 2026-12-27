#!/bin/sh
# Builds or runs the app for one brand.
# Usage: ./app.sh run|apk|aab|ipa|test [brand folder, brands/default when left out] [more Flutter options]
set -eu
cd "$(dirname "$0")"
do="${1:-}"; [ $# -gt 0 ] && shift
brand=brands/default; case "${1:-}" in ""|-*) ;; *) brand="$1"; shift ;; esac
flutter pub get >/dev/null
dart run tool/brand.dart "$brand"
set -- --dart-define-from-file=.brand/defines.json "$@"
case "$do" in
  run) flutter run "$@" ;;
  apk) flutter build apk --release "$@" ;;
  aab) flutter build appbundle --release "$@" ;;
  ipa) flutter build ipa --release "$@" ;;
  test) flutter analyze && flutter test ;;
  *) sed -n '3p' "$0" | cut -c3-; exit 1 ;;
esac
