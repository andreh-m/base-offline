package __PACOTE__;

import android.app.ActivityManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/**
 * Resultado das instalações de APK (InstalacaoApk) e aviso depois que o app foi substituído.
 * - Pedido de confirmação: com o app na tela, abre a tela do Android; senão, notificação para tocar.
 * - Falha: notificação com o motivo.
 * - MY_PACKAGE_REPLACED: "Auto Sync atualizado" com o que mudou (o Android fecha o app ao instalar).
 */
public class ResultadoInstalacaoReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            aposSubstituir(ctx);
            return;
        }
        String versao = intent.getStringExtra("versao");
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmar = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmar == null) return;
            confirmar.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (intent.getBooleanExtra("primeiroPlano", false) && naTela()) {
                ctx.startActivity(confirmar);
            } else {
                PendingIntent pi = PendingIntent.getActivity(ctx, 4, confirmar, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                notificar(ctx, "Instalar a versão v" + versao, "Toque para confirmar a instalação.", pi);
            }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            notificar(ctx, "Falha ao instalar a v" + versao, msg == null ? "Tente de novo pelo app." : msg, null);
        }
    }

    private static boolean naTela() {
        ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(info);
        return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }

    private static void aposSubstituir(Context ctx) {
        String notas = ctx.getSharedPreferences(AtualizacaoFundoPlugin.PREFS, Context.MODE_PRIVATE).getString("notasInstalando", "");
        String versao = "";
        try {
            versao = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (Exception ignorado) { /* sem versão */ }
        NotificationManagerCompat.from(ctx).cancel(AtualizacaoFundoPlugin.ID_DISPONIVEL);
        String texto = "Versão v" + versao + " instalada. Toque para abrir." + (notas.isEmpty() ? "" : "\n" + notas);
        // Mesmo id da notificação de progresso: o app, ao abrir, só a substitui
        AtualizacaoFundoPlugin.mostrar(ctx, "Auto Sync atualizado", texto, AtualizacaoFundoPlugin.ID_PROGRESSO);
    }

    private static void notificar(Context ctx, String titulo, String texto, PendingIntent acao) {
        if (acao == null) {
            AtualizacaoFundoPlugin.mostrar(ctx, titulo, texto, 5);
            return;
        }
        // Toque abre a confirmação de instalação do Android (canal já criado pelo plugin)
        AtualizacaoFundoPlugin.mostrar(ctx, titulo, texto, 5);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, AtualizacaoFundoPlugin.CANAL)
            .setSmallIcon(ctx.getApplicationInfo().icon)
            .setContentTitle(titulo)
            .setContentText(texto)
            .setContentIntent(acao)
            .setAutoCancel(true);
        try {
            NotificationManagerCompat.from(ctx).notify(5, b.build());
        } catch (SecurityException semPermissao) {
            // sem permissão de notificação
        }
    }
}
