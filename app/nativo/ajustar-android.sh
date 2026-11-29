#!/usr/bin/env bash
# Ajustes no projeto Android gerado pelo Capacitor (app/android não é versionado).
# Rodado pelo pipeline depois de "npx cap sync android". Mudanças nesta pasta (app/nativo/)
# marcam a versão como "exige APK" na auditoria, porque só valem num APK novo.
set -euo pipefail
cd "$(dirname "$0")/.."

MANIFESTO=android/app/src/main/AndroidManifest.xml

# Permite http sem criptografia também na parte nativa. O servidor local (notebook na rede)
# responde em http://IP:porta; sem isto, o Android recusa o download das atualizações pela
# rede local ("CLEARTEXT communication ... not permitted"). A sincronização já funcionava
# porque passa pela WebView. Com servidor na nuvem (HTTPS), este ajuste não é necessário.
if ! grep -q 'android:usesCleartextTraffic' "$MANIFESTO"; then
  sed -i -E '0,/<application/s//<application android:usesCleartextTraffic="true"/' "$MANIFESTO"
fi
grep -q 'android:usesCleartextTraffic="true"' "$MANIFESTO"
echo "AndroidManifest: usesCleartextTraffic=true"
