package __PACOTE__;

import android.Manifest;
import android.content.Context;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Nome do Wi-Fi conectado e qualidade do sinal, para o balão do sinal no app (src/rede.ts).
 * O Android só revela o nome da rede (SSID) com a permissão de localização concedida
 * e a localização do aparelho ligada; sem isso, devolve o sinal sem o nome.
 * Copiado para o projeto Android pelo pipeline (app/nativo/ajustar-android.sh).
 */
@CapacitorPlugin(
    name = "WifiInfo",
    permissions = {
        @Permission(alias = "localizacao", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION })
    }
)
public class WifiInfoPlugin extends Plugin {

    @PluginMethod
    public void obter(PluginCall call) {
        call.resolve(ler());
    }

    @PluginMethod
    public void pedirPermissao(PluginCall call) {
        if (getPermissionState("localizacao") == PermissionState.GRANTED) {
            call.resolve(ler());
        } else {
            requestPermissionForAlias("localizacao", call, "aposPermissao");
        }
    }

    @PermissionCallback
    private void aposPermissao(PluginCall call) {
        call.resolve(ler());
    }

    @SuppressWarnings("deprecation")
    private JSObject ler() {
        JSObject r = new JSObject();
        r.put("permissaoLocalizacao", getPermissionState("localizacao") == PermissionState.GRANTED);
        WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm == null) return r;
        r.put("ligado", wm.isWifiEnabled());
        WifiInfo info = wm.getConnectionInfo();
        if (info == null || info.getNetworkId() == -1) return r;

        String ssid = info.getSSID();
        if (ssid != null) ssid = ssid.replaceAll("^\"|\"$", "");
        if (ssid == null || ssid.isEmpty() || "<unknown ssid>".equals(ssid)) ssid = null;
        r.put("ssid", ssid);

        int rssi = info.getRssi();
        r.put("rssi", rssi);
        if (Build.VERSION.SDK_INT >= 30) {
            r.put("nivel", wm.calculateSignalLevel(rssi));
            r.put("niveis", wm.getMaxSignalLevel() + 1);
        } else {
            r.put("nivel", WifiManager.calculateSignalLevel(rssi, 5));
            r.put("niveis", 5);
        }
        r.put("velocidadeMbps", info.getLinkSpeed());
        r.put("frequenciaMHz", info.getFrequency());
        // IP do aparelho na rede Wi-Fi (a descoberta do servidor varre só esta sub-rede)
        int ip = info.getIpAddress();
        if (ip != 0) {
            r.put("ip", (ip & 0xff) + "." + ((ip >> 8) & 0xff) + "." + ((ip >> 16) & 0xff) + "." + ((ip >> 24) & 0xff));
        }
        return r;
    }
}
