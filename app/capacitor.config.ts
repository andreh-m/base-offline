import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.com.exemplo.estoque', // troque antes de gerar o primeiro APK
  appName: 'Estoque',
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
      statsUrl: ''
    }
  }
};

export default config;
