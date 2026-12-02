package __PACOTE__;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Baixa o APK de uma versão nova (servidor local primeiro, GitHub como plano B), confere o
 * SHA-256 e instala pelo PackageInstaller (InstalacaoApk): sem confirmação quando o Android
 * permite, senão com a confirmação da pessoa. Usado quando a versão exige APK novo (src/atualizacao.ts).
 * Copiado para o projeto Android pelo pipeline (app/nativo/ajustar-android.sh).
 */
@CapacitorPlugin(name = "InstaladorApk")
public class InstaladorApkPlugin extends Plugin {

    private File arquivo(String versao) {
        File pasta = new File(getContext().getCacheDir(), "apk");
        pasta.mkdirs();
        return new File(pasta, "estoque-" + versao.replaceAll("[^0-9A-Za-z._-]", "") + ".apk");
    }

    @PluginMethod
    public void baixar(PluginCall call) {
        JSArray urls = call.getArray("urls");
        String sha = call.getString("sha256");
        String versao = call.getString("versao", "novo");
        if (urls == null || urls.length() == 0) {
            call.reject("Sem endereço do APK");
            return;
        }
        new Thread(() -> {
            File destino = arquivo(versao);
            try {
                if (destino.exists() && sha != null && !sha.isEmpty() && sha.equalsIgnoreCase(hash(destino))) {
                    JSObject r = new JSObject();
                    r.put("origem", "cache");
                    r.put("bytes", destino.length());
                    call.resolve(r);
                    return;
                }
            } catch (Exception ignorado) {
                // baixa de novo
            }
            String ultimoErro = "";
            for (int i = 0; i < urls.length(); i++) {
                String url;
                try {
                    url = urls.getString(i);
                } catch (Exception e) {
                    continue;
                }
                if (url == null || url.isEmpty()) continue;
                try {
                    baixarDe(url, destino, 0);
                    if (sha != null && !sha.isEmpty() && !sha.equalsIgnoreCase(hash(destino))) {
                        destino.delete();
                        throw new IOException("checksum do APK não confere");
                    }
                    JSObject r = new JSObject();
                    r.put("origem", url);
                    r.put("bytes", destino.length());
                    call.resolve(r);
                    return;
                } catch (Exception e) {
                    ultimoErro = e.getMessage();
                }
            }
            call.reject("Falha ao baixar o APK: " + ultimoErro);
        }).start();
    }

    private void baixarDe(String endereco, File destino, int redirecionamentos) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(endereco).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(false);
        int codigo = c.getResponseCode();
        if (codigo >= 300 && codigo < 400) {
            String destinoRedir = c.getHeaderField("Location");
            c.disconnect();
            if (destinoRedir == null || redirecionamentos > 5) throw new IOException("redirecionamento inválido");
            baixarDe(new URL(new URL(endereco), destinoRedir).toString(), destino, redirecionamentos + 1);
            return;
        }
        if (codigo != 200) {
            c.disconnect();
            throw new IOException("HTTP " + codigo);
        }
        long total = c.getContentLengthLong();
        File tmp = new File(destino.getPath() + ".tmp");
        try (InputStream in = new BufferedInputStream(c.getInputStream()); OutputStream out = new FileOutputStream(tmp)) {
            byte[] buf = new byte[64 * 1024];
            long lido = 0;
            int n;
            int ultimo = -1;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                lido += n;
                if (total > 0) {
                    int p = (int) (lido * 100 / total);
                    if (p != ultimo) {
                        ultimo = p;
                        JSObject ev = new JSObject();
                        ev.put("percent", p);
                        ev.put("bytes", lido);
                        ev.put("total", total);
                        notifyListeners("progresso", ev);
                    }
                }
            }
        } finally {
            c.disconnect();
        }
        if (destino.exists()) destino.delete();
        if (!tmp.renameTo(destino)) throw new IOException("não foi possível salvar o APK");
    }

    private String hash(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[64 * 1024];
            int n;
            while ((n = in.read(b)) != -1) md.update(b, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte x : md.digest()) sb.append(String.format("%02x", x));
        return sb.toString();
    }

    @PluginMethod
    public void baixado(PluginCall call) {
        JSObject r = new JSObject();
        r.put("baixado", arquivo(call.getString("versao", "novo")).exists());
        call.resolve(r);
    }

    @PluginMethod
    public void instalar(PluginCall call) {
        File f = arquivo(call.getString("versao", "novo"));
        if (!f.exists()) {
            call.reject("APK não baixado");
            return;
        }
        JSObject r = new JSObject();
        boolean primeiroPlano = Boolean.TRUE.equals(call.getBoolean("primeiroPlano", true));
        // Android 8+: a pessoa precisa permitir que este app instale apps (uma vez)
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            r.put("status", "permissao");
            if (!primeiroPlano) {
                call.resolve(r);
                return;
            }
            Intent permissao = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            permissao.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(permissao);
            call.resolve(r);
            return;
        }
        // Notas da versão para a notificação "Auto Sync atualizado" (ResultadoInstalacaoReceiver)
        getContext().getSharedPreferences(AtualizacaoFundoPlugin.PREFS, android.content.Context.MODE_PRIVATE)
            .edit().putString("notasInstalando", call.getString("notas", "")).apply();
        r.put("status", "instalador");
        // PackageInstaller: sem confirmação quando o Android permite (Android 12+, app é o instalador)
        try {
            InstalacaoApk.instalar(getContext(), f, call.getString("versao", ""), primeiroPlano);
            call.resolve(r);
            return;
        } catch (Exception e) {
            if (!primeiroPlano) {
                call.reject("Falha ao instalar: " + e.getMessage());
                return;
            }
            // cai na tela de instalação padrão
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
        Intent instalar = new Intent(Intent.ACTION_VIEW);
        instalar.setDataAndType(uri, "application/vnd.android.package-archive");
        instalar.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(instalar);
        call.resolve(r);
    }
}
