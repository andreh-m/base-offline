package __PACOTE__;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

/** Atividade principal: registra os plugins nativos próprios do app (ver app/nativo/). */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WifiInfoPlugin.class);
        registerPlugin(InstaladorApkPlugin.class);
        registerPlugin(AtualizacaoFundoPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
