package __PACOTE__;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Tarefa periódica do Android: consulta o manifesto (GitHub e servidor local) com o app
 * fechado e notifica quando há versão nova. Não baixa nem instala: ao tocar na notificação,
 * o app abre e faz isso sozinho (src/atualizacao.ts).
 */
public class VerificadorWorker extends Worker {

    public VerificadorWorker(@NonNull Context ctx, @NonNull WorkerParameters params) {
        super(ctx, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        SharedPreferences p = getApplicationContext().getSharedPreferences(AtualizacaoFundoPlugin.PREFS, Context.MODE_PRIVATE);
        long instalada = numero(p.getString("versao", ""));
        long maior = Math.max(versaoDe(p.getString("manifesto", "")), versaoDe(urlLocal(p.getString("servidor", ""))));
        long avisada = p.getLong("avisada", 0);
        if (instalada > 0 && maior > instalada && maior > avisada) {
            AtualizacaoFundoPlugin.mostrar(getApplicationContext(), "Atualização disponível", "Versão v" + maior + " do Estoque. Toque para atualizar.", 1);
            p.edit().putLong("avisada", maior).apply();
        }
        return Result.success();
    }

    private static String urlLocal(String servidor) {
        return servidor == null || servidor.isEmpty() ? "" : servidor.replaceAll("/+$", "") + "/api/atualizacoes/latest.json";
    }

    private static long versaoDe(String endereco) {
        if (endereco == null || endereco.isEmpty()) return 0;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(endereco + (endereco.contains("?") ? "&" : "?") + "t=" + System.currentTimeMillis()).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setUseCaches(false);
            if (c.getResponseCode() != 200) return 0;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
                String linha;
                while ((linha = r.readLine()) != null) sb.append(linha);
            }
            return numero(new JSONObject(sb.toString()).optString("version", "0"));
        } catch (Exception e) {
            return 0;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static long numero(String s) {
        try {
            return Long.parseLong(s.trim());
        } catch (Exception e) {
            return 0;
        }
    }
}
