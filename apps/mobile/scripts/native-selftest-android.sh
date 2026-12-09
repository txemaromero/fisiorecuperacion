#!/usr/bin/env bash
# Autodiagnòstic de l'app a l'emulador d'Android (ADR-080). Cal l'APK de depuració construït amb
# ER_SELFTEST=true i un emulador en marxa. Mostra l'informe i acaba amb 0 només si `ok` és cert.
#
#   bash scripts/native-selftest-android.sh [apk]
set -euo pipefail

APK="${1:-android/app/build/outputs/apk/debug/app-debug.apk}"
PACKAGE=cat.erehab.app
TIMEOUT="${SELFTEST_TIMEOUT:-150}"

adb wait-for-device
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$PACKAGE/.MainActivity"

# Capacitor envia la consola del WebView a logcat (etiqueta Capacitor/Console) a les versions de depuració.
line=""
deadline=$((SECONDS + TIMEOUT))
while [ "$SECONDS" -lt "$deadline" ]; do
  line=$(adb logcat -d | grep -o 'ER_SELFTEST {.*}' | tail -1 || true)
  [ -n "$line" ] && break
  sleep 3
done

if [ -z "$line" ]; then
  echo "No ha arribat cap línia ER_SELFTEST en ${TIMEOUT} s. Registre de l'app:"
  adb logcat -d | grep -E 'Capacitor|chromium|AndroidRuntime|FATAL' | tail -150 || true
  exit 1
fi

json="${line#ER_SELFTEST }"
echo "$json" | jq .
test "$(echo "$json" | jq -r .ok)" = "true"
