package __PACOTE__;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Tarefa periódica do Android: consulta o manifesto (GitHub e servidor local) com o app
 * fechado e notifica quando há versão nova (a notificação fica até atualizar e acende o badge
 * no ícone do app). Não baixa nem instala: ao abrir, o app faz isso sozinho (src/atualizacao.ts).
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
        String avisada = p.getString("avisadaVersao", "");
        if (!instalada.isEmpty() && comparar(maior, instalada) > 0 && comparar(maior, avisada) > 0) {
            AtualizacaoFundoPlugin.avisarDisponivel(getApplicationContext(), maior, notas(novo));
            p.edit().putString("avisadaVersao", maior).apply();
        }
        return Result.success();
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
