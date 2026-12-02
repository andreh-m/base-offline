package __PACOTE__;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Tarefa periódica do Android: consulta o manifesto (GitHub e servidor local) com o app
 * fechado e notifica quando há versão nova (a notificação fica até atualizar e acende o badge
 * no ícone do app). Versão que exige APK: baixa e instala sozinho quando o Android permite
 * (InstalacaoApk); versão só web: aplicada ao abrir o app (src/atualizacao.ts).
 * Versões podem ter decimal (34.6, publicadas só no servidor local): comparadas por partes.
 */
public class VerificadorWorker extends Worker {

    public VerificadorWorker(@NonNull Context ctx, @NonNull WorkerParameters params) {
        super(ctx, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        SharedPreferences p = getApplicationContext().getSharedPreferences(AtualizacaoFundoPlugin.PREFS, Context.MODE_PRIVATE);
        String instalada = p.getString("versao", "");
        JSONObject github = manifesto(p.getString("manifesto", ""));
        JSONObject local = manifesto(urlLocal(p.getString("servidor", "")));
        JSONObject novo = comparar(versao(local), versao(github)) > 0 ? local : github;
        String maior = versao(novo);
        // APK novo: com o app fechado, baixa (Wi-Fi) e instala sozinho quando o Android permite
        if (instalarApkSozinho(p, github, local)) return Result.success();
        String avisada = p.getString("avisadaVersao", "");
        if (!instalada.isEmpty() && comparar(maior, instalada) > 0 && comparar(maior, avisada) > 0) {
            AtualizacaoFundoPlugin.avisarDisponivel(getApplicationContext(), maior, notas(novo));
            p.edit().putString("avisadaVersao", maior).apply();
        }
        return Result.success();
    }

    /**
     * Versão que exige APK, mais nova que o APK instalado: baixa, confere o SHA-256 e instala pelo
     * PackageInstaller sem confirmação (InstalacaoApk). Só quando o Android permite (Android 12+ e
     * o próprio app instalou a versão atual) e em rede sem cobrança; até 3 tentativas por versão.
     */
    private boolean instalarApkSozinho(SharedPreferences p, JSONObject github, JSONObject local) {
        Context ctx = getApplicationContext();
        if (github == null || !github.optBoolean("exige_apk", false)) return false;
        String versao = versao(github);
        String sha = github.optString("apk_sha256", "");
        if (sha.isEmpty() || comparar(versao, apkInstalado(ctx)) <= 0) return false;
        if (!InstalacaoApk.silenciosaPossivel(ctx) || !InstalacaoApk.redeLivre(ctx)) return false;
        String chaveTentativas = "tentativasApk:" + versao;
        int tentativas = p.getInt(chaveTentativas, 0);
        if (tentativas >= 3) return false;
        p.edit().putInt(chaveTentativas, tentativas + 1).apply();

        String[] urls = new String[2];
        String servidor = p.getString("servidor", "");
        if (local != null && versao.equals(versao(local)) && !local.optString("apk_local", "").isEmpty()) {
            try {
                urls[0] = new URL(new URL(urlLocal(servidor)), local.optString("apk_local")).toString();
            } catch (Exception ignorado) { /* sem servidor local */ }
        }
        urls[1] = github.optString("apk_url", "https://github.com/andreh-m/base-offline/releases/download/v" + versao + "/estoque.apk");
        File pasta = new File(ctx.getCacheDir(), "apk");
        pasta.mkdirs();
        File apk = new File(pasta, "estoque-" + versao.replaceAll("[^0-9A-Za-z._-]", "") + ".apk");
        for (String url : urls) {
            if (url == null || url.isEmpty()) continue;
            try {
                if (!(apk.exists() && sha.equalsIgnoreCase(hash(apk)))) baixar(url, apk);
                if (!sha.equalsIgnoreCase(hash(apk))) {
                    apk.delete();
                    continue;
                }
                p.edit().putString("notasInstalando", notas(github)).apply();
                InstalacaoApk.instalar(ctx, apk, versao, false);
                return true;
            } catch (Exception e) {
                // tenta a próxima origem
            }
        }
        return false;
    }

    private static String apkInstalado(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "";
        }
    }

    private static void baixar(String endereco, File destino) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(endereco).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true); // GitHub redireciona para o armazenamento dos releases
        try {
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            File tmp = new File(destino.getPath() + ".tmp");
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            if (destino.exists()) destino.delete();
            if (!tmp.renameTo(destino)) throw new Exception("não foi possível salvar o APK");
        } finally {
            c.disconnect();
        }
    }

    private static String hash(File f) throws Exception {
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

    private static String urlLocal(String servidor) {
        return servidor == null || servidor.isEmpty() ? "" : servidor.replaceAll("/+$", "") + "/api/atualizacoes/latest.json";
    }

    private static String versao(JSONObject m) {
        return m == null ? "" : m.optString("version", "");
    }

    /** O que mudou, uma nota por linha ("• ..."). */
    private static String notas(JSONObject m) {
        JSONArray a = m == null ? null : m.optJSONArray("notas");
        if (a == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < a.length(); i++) {
            if (sb.length() > 0) sb.append('\n');
            sb.append("• ").append(a.optString(i));
        }
        return sb.toString();
    }

    private static JSONObject manifesto(String endereco) {
        if (endereco == null || endereco.isEmpty()) return null;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(endereco + (endereco.contains("?") ? "&" : "?") + "t=" + System.currentTimeMillis()).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setUseCaches(false);
            if (c.getResponseCode() != 200) return null;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
                String linha;
                while ((linha = r.readLine()) != null) sb.append(linha);
            }
            return new JSONObject(sb.toString());
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Compara versões por partes ("34.10" > "34.9" > "34"); vazia é a menor. */
    static int comparar(String a, String b) {
        String[] x = a == null || a.trim().isEmpty() ? new String[0] : a.trim().split("\\.");
        String[] y = b == null || b.trim().isEmpty() ? new String[0] : b.trim().split("\\.");
        if (x.length == 0 || y.length == 0) return Integer.compare(x.length, y.length);
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long u = i < x.length ? numero(x[i]) : 0, v = i < y.length ? numero(y[i]) : 0;
            if (u != v) return Long.compare(u, v);
        }
        return 0;
    }

    private static long numero(String s) {
        try {
            return Long.parseLong(s.trim());
        } catch (Exception e) {
            return 0;
        }
    }
}
