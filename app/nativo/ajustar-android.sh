#!/usr/bin/env bash
# Ajustes no projeto Android gerado pelo Capacitor (app/android não é versionado).
# Rodado pelo pipeline depois de "npx cap sync android". Mudanças nesta pasta (app/nativo/)
# marcam a versão como "exige APK" na auditoria, porque só valem num APK novo.
set -euo pipefail
cd "$(dirname "$0")/.."

MANIFESTO=android/app/src/main/AndroidManifest.xml

# 1. Permite http sem criptografia também na parte nativa. O servidor local (notebook na rede)
#    responde em http://IP:porta; sem isto, o Android recusa o download das atualizações pela
#    rede local ("CLEARTEXT communication ... not permitted"). A sincronização já funcionava
#    porque passa pela WebView. Com servidor na nuvem (HTTPS), este ajuste não é necessário.
if ! grep -q 'android:usesCleartextTraffic' "$MANIFESTO"; then
  sed -i -E '0,/<application/s//<application android:usesCleartextTraffic="true"/' "$MANIFESTO"
fi
grep -q 'android:usesCleartextTraffic="true"' "$MANIFESTO"
echo "AndroidManifest: usesCleartextTraffic=true"

# 2. Permissões para o nome do Wi-Fi e o sinal (plugin WifiInfo; o nome da rede só é revelado
#    com a permissão de localização, pedida pelo app quando a pessoa toca no balão) e para
#    instalar o APK de versões novas pelo próprio app (plugin InstaladorApk).
for p in ACCESS_WIFI_STATE ACCESS_NETWORK_STATE ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION REQUEST_INSTALL_PACKAGES; do
  if ! grep -q "android.permission.$p\"" "$MANIFESTO"; then
    sed -i -E "0,/<application/s//<uses-permission android:name=\"android.permission.$p\" \/>\n    <application/" "$MANIFESTO"
  fi
done
echo "AndroidManifest: permissões de Wi-Fi, localização e instalação de APK"

# 3. Plugin nativo WifiInfo e registro na MainActivity, no pacote do app
ATIVIDADE=$(find android/app/src/main/java -name MainActivity.java | head -n 1)
[ -n "$ATIVIDADE" ] || { echo "MainActivity.java não encontrada"; exit 1; }
PASTA=$(dirname "$ATIVIDADE")
PACOTE=$(sed -n -E 's/^package ([a-zA-Z0-9_.]+);.*/\1/p' "$ATIVIDADE" | head -n 1)
for f in WifiInfoPlugin InstaladorApkPlugin MainActivity; do
  sed "s/__PACOTE__/$PACOTE/" "nativo/android/$f.java" > "$PASTA/$f.java"
done
echo "Plugins WifiInfo e InstaladorApk registrados em $PACOTE"

# 4. O instalador entrega o APK ao Android pelo FileProvider do Capacitor (pasta de cache)
grep -q 'android:name="androidx.core.content.FileProvider"' "$MANIFESTO" || { echo "FileProvider ausente no AndroidManifest"; exit 1; }
CAMINHOS=android/app/src/main/res/xml/file_paths.xml
if [ ! -f "$CAMINHOS" ]; then
  mkdir -p "$(dirname "$CAMINHOS")"
  printf '<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
</paths>
' > "$CAMINHOS"
fi
if ! grep -q '<cache-path' "$CAMINHOS"; then
  sed -i 's#</paths>#    <cache-path name="cache_app" path="." />
</paths>#' "$CAMINHOS"
fi
grep -q '<cache-path' "$CAMINHOS"
echo "FileProvider: pasta de cache liberada para o APK"
