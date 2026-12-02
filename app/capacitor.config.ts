import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.com.exemplo.estoque', // troque antes de gerar o primeiro APK
  appName: 'Auto Sync',
  webDir: 'dist',
  server: {
    // O app roda em http://localhost para poder falar com um servidor http na rede local.
    // Se o servidor tiver HTTPS (nuvem com domínio), pode voltar para 'https'.
    androidScheme: 'http',
    cleartext: true
  },
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: false
    },
    CapacitorUpdater: {
      // Modo manual: o próprio app verifica atualizações (ver src/atualizacao.ts)
      autoUpdate: false,
      statsUrl: '',
      // O servidor local é http (rede local, sem certificado). Por padrão o plugin só baixa por
      // https e recusava os pacotes do servidor local; a integridade segue garantida pelo SHA-256.
      httpsOnly: false
    }
  }
};

export default config;
