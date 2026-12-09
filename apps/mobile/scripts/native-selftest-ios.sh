#!/usr/bin/env bash
# Autodiagnòstic de l'app al simulador d'iOS (ADR-080). Cal `App.app` construït per al simulador amb
# ER_SELFTEST=true. Arrenca un iPhone disponible, hi instal·la l'app, la llança i espera l'informe.
#
#   bash scripts/native-selftest-ios.sh [App.app]
set -euo pipefail

APP="${1:-ios/App/build/Build/Products/Debug-iphonesimulator/App.app}"
BUNDLE=cat.erehab.app
TIMEOUT="${SELFTEST_TIMEOUT:-150}"

udid=$(xcrun simctl list devices available -j |
  jq -r '[.devices[][] | select(.name | startswith("iPhone"))][0].udid // empty')
if [ -z "$udid" ]; then
  echo "No hi ha cap simulador d'iPhone disponible:"
  xcrun simctl list devices available
  exit 1
fi
echo "Simulador: $udid"
xcrun simctl boot "$udid" 2>/dev/null || true
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$APP"

# Capacitor escriu la consola del WebView a la sortida del procés a les versions de depuració.
log=$(mktemp)
xcrun simctl launch --console-pty --terminate-running-process "$udid" "$BUNDLE" > "$log" 2>&1 &
launcher=$!

line=""
deadline=$((SECONDS + TIMEOUT))
while [ "$SECONDS" -lt "$deadline" ]; do
  line=$(grep -ao 'ER_SELFTEST {.*}' "$log" | tail -1 || true)
  [ -n "$line" ] && break
  sleep 3
done
kill "$launcher" 2>/dev/null || true
xcrun simctl terminate "$udid" "$BUNDLE" 2>/dev/null || true

if [ -z "$line" ]; then
  echo "No ha arribat cap línia ER_SELFTEST en ${TIMEOUT} s. Sortida de l'app:"
  tail -150 "$log"
  exit 1
fi

json="${line#ER_SELFTEST }"
echo "$json" | jq .
test "$(echo "$json" | jq -r .ok)" = "true"
