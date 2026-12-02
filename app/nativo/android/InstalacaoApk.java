package __PACOTE__;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.ConnectivityManager;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Instala o APK pelo PackageInstaller do Android (sessão), e não pela tela de instalação padrão.
 *
 * Android 12+: quando o próprio app instalou a versão atual (é o "instalador" dele), a sessão
 * pede USER_ACTION_NOT_REQUIRED e o Android instala sem confirmação, inclusive com o app
 * fechado (VerificadorWorker). Na primeira vez, ou em Android mais antigo, o Android pede a
 * confirmação (ResultadoInstalacaoReceiver mostra a tela ou uma notificação para tocar).
 * A assinatura do APK tem de ser a mesma do app instalado: um APK de outra origem é recusado.
 */
final class InstalacaoApk {
    static final String ACAO_RESULTADO = "instalacao_apk_resultado";

    private InstalacaoApk() {}

    /** O Android deixa este app se atualizar sem confirmação? */
    static boolean silenciosaPossivel(Context ctx) {
        if (Build.VERSION.SDK_INT < 31) return false;
        try {
            if (!ctx.getPackageManager().canRequestPackageInstalls()) return false;
            String instalador = ctx.getPackageManager().getInstallSourceInfo(ctx.getPackageName()).getInstallingPackageName();
            return ctx.getPackageName().equals(instalador);
        } catch (Exception e) {
            return false;
        }
    }

    /** Wi-Fi ou rede sem cobrança por dados (APK tem ~18 MB). */
    static boolean redeLivre(Context ctx) {
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        return cm != null && !cm.isActiveNetworkMetered();
    }

    /**
     * Abre uma sessão, copia o APK e confirma. O resultado chega em ResultadoInstalacaoReceiver.
     * primeiroPlano: com o app na tela, um pedido de confirmação abre direto; senão, vira notificação.
     */
    static void instalar(Context ctx, File apk, String versao, boolean primeiroPlano) throws IOException {
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(params);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("app.apk", 0, apk.length())) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                s.fsync(out);
            }
            Intent resultado = new Intent(ctx, ResultadoInstalacaoReceiver.class)
                .setAction(ACAO_RESULTADO)
                .putExtra("versao", versao)
                .putExtra("primeiroPlano", primeiroPlano);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(ctx, id, resultado, flags).getIntentSender());
        } catch (IOException | RuntimeException e) {
            try { pi.abandonSession(id); } catch (Exception ignorado) { /* já fechada */ }
            throw e;
        }
    }
}
