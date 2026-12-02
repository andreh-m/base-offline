package __PACOTE__;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.concurrent.TimeUnit;

/**
 * Verificação de atualizações com o app fechado ou em segundo plano (WorkManager, a cada
 * 15 min no mínimo, regra do Android) e notificações de atualização. Ver VerificadorWorker
 * e src/atualizacao.ts. Copiado para o projeto Android pelo pipeline (app/nativo/).
 */
@CapacitorPlugin(
    name = "AtualizacaoFundo",
    permissions = { @Permission(alias = "notificacoes", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class AtualizacaoFundoPlugin extends Plugin {
    static final String PREFS = "atualizacao_fundo";
    static final String CANAL = "atualizacoes";
    static final String TRABALHO = "verificar_atualizacao";

    @PluginMethod
    public void configurar(PluginCall call) {
        SharedPreferences.Editor ed = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        ed.putString("versao", call.getString("versao", ""));
        ed.putString("manifesto", call.getString("manifesto", ""));
        ed.putString("servidor", call.getString("servidor", ""));
        ed.apply();
        long minutos = Math.max(15, call.getInt("intervaloMin", 15));
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(VerificadorWorker.class, minutos, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork(TRABALHO, ExistingPeriodicWorkPolicy.UPDATE, req);
        JSObject r = new JSObject();
        r.put("intervaloMin", minutos);
        call.resolve(r);
    }

    @PluginMethod
    public void pedirPermissao(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notificacoes") == PermissionState.GRANTED) {
            resolverPermissao(call);
        } else {
            requestPermissionForAlias("notificacoes", call, "aposPermissao");
        }
    }

    @PermissionCallback
    private void aposPermissao(PluginCall call) {
        resolverPermissao(call);
    }

    private void resolverPermissao(PluginCall call) {
        JSObject r = new JSObject();
        r.put("permitido", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(r);
    }

    @PluginMethod
    public void notificar(PluginCall call) {
        mostrar(getContext(), call.getString("titulo", "Auto Sync"), call.getString("texto", ""), 2);
        call.resolve();
    }

    static final int ID_DISPONIVEL = 1;

    /** Avisa versão nova (id 1): a notificação fica até atualizar e acende o badge do ícone. */
    @PluginMethod
    public void avisarDisponivel(PluginCall call) {
        avisarDisponivel(getContext(), call.getString("versao", ""), call.getString("notas", ""));
        call.resolve();
    }

    /** Tira o aviso (e o badge): chamado quando o app já está na versão mais nova. */
    @PluginMethod
    public void limparAviso(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancel(ID_DISPONIVEL);
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("avisadaVersao").apply();
        call.resolve();
    }

    /** notas: o que mudou, uma por linha ("• ..."); aparece ao expandir a notificação. */
    static void avisarDisponivel(Context ctx, String versao, String notas) {
        String texto = "Versão v" + versao + " do Auto Sync. Atualiza sozinha ao abrir.";
        mostrar(ctx, "Atualização disponível", notas == null || notas.isEmpty() ? texto : texto + "\n" + notas, ID_DISPONIVEL);
    }

    static final String CANAL_PROGRESSO = "atualizacoes_progresso";
    static final int ID_PROGRESSO = 3;

    /**
     * Notificação de progresso da atualização (download e instalação), sempre a mesma (id 3),
     * atualizada no lugar e sem som. percent: 0–100, ou -1 para "em andamento" sem porcentagem.
     * fim = true: tira a barra, deixa de ser fixa e pode ser dispensada (concluída ou falhou).
     */
    @PluginMethod
    public void progresso(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CANAL_PROGRESSO) == null) {
                NotificationChannel canal = new NotificationChannel(CANAL_PROGRESSO, "Progresso das atualizações", NotificationManager.IMPORTANCE_LOW);
                canal.setShowBadge(false);
                nm.createNotificationChannel(canal);
            }
        }
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) {
            call.resolve();
            return;
        }
        boolean fim = Boolean.TRUE.equals(call.getBoolean("fim", false));
        int percent = call.getInt("percent", -1);
        Intent abrir = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent pi = abrir == null ? null : PendingIntent.getActivity(ctx, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CANAL_PROGRESSO)
            .setSmallIcon(fim ? ctx.getApplicationInfo().icon : android.R.drawable.stat_sys_download)
            .setContentTitle(call.getString("titulo", "Atualização"))
            .setContentText(primeiraLinha(call.getString("texto", "")))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(call.getString("texto", "")))
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setOngoing(!fim)
            .setAutoCancel(fim)
            .setPriority(NotificationCompat.PRIORITY_LOW);
        if (!fim) {
            if (percent >= 0) b.setProgress(100, Math.min(percent, 100), false).setSubText(percent + "%");
            else b.setProgress(0, 0, true);
        }
        if (pi != null) b.setContentIntent(pi);
        try {
            NotificationManagerCompat.from(ctx).notify(ID_PROGRESSO, b.build());
        } catch (SecurityException semPermissao) {
            // sem permissão de notificação: ignora
        }
        call.resolve();
    }

    /** Tira a notificação de progresso. */
    @PluginMethod
    public void limparProgresso(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancel(ID_PROGRESSO);
        call.resolve();
    }

    /** Linha da notificação recolhida; o resto (o que mudou) aparece ao expandir. */
    static String primeiraLinha(String texto) {
        int i = texto == null ? -1 : texto.indexOf('\n');
        return i < 0 ? texto : texto.substring(0, i);
    }

    /** Mostra uma notificação que abre o app ao tocar. */
    static void mostrar(Context ctx, String titulo, String texto, int id) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CANAL) == null) {
                nm.createNotificationChannel(new NotificationChannel(CANAL, "Atualizações", NotificationManager.IMPORTANCE_DEFAULT));
            }
        }
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
        Intent abrir = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent pi = abrir == null ? null : PendingIntent.getActivity(ctx, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CANAL)
            .setSmallIcon(ctx.getApplicationInfo().icon)
            .setContentTitle(titulo)
            .setContentText(primeiraLinha(texto))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(texto)) // texto completo ao expandir
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        // Badge no ícone do app (ponto ou número, conforme o launcher) enquanto houver versão nova
        if (id == ID_DISPONIVEL) b.setNumber(1).setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL).setOnlyAlertOnce(true);
        if (pi != null) b.setContentIntent(pi);
        try {
            NotificationManagerCompat.from(ctx).notify(id, b.build());
        } catch (SecurityException semPermissao) {
            // sem permissão de notificação: ignora
        }
    }
}
