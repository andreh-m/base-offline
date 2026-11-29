import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

/**
 * Atualização automática das funcionalidades, sem reinstalar o APK.
 * Ao abrir com internet, o app consulta latest.json (publicado pelo GitHub Pages a cada build).
 * Se houver versão nova, baixa em segundo plano e aplica quando o app for para segundo plano
 * ou for reaberto. Sem internet, segue com a última versão baixada.
 */
const MANIFESTO = 'https://andreh-m.github.io/base-offline/latest.json';

/** Número do build que gerou esta versão (definido pelo GitHub Actions). */
export const VERSAO = String(import.meta.env.VITE_BUILD ?? 'dev');

export async function verificarAtualizacao() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    // Confirma que esta versão abriu bem; sem isso o plugin volta para a anterior
    await CapacitorUpdater.notifyAppReady();
    const res = await fetch(`${MANIFESTO}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version, url } = (await res.json()) as { version: string; url: string };
    if (!(Number(version) > Number(VERSAO))) return;
    const bundle = await CapacitorUpdater.download({ url, version: String(version) });
    await CapacitorUpdater.next({ id: bundle.id });
  } catch (err) {
    console.warn('[atualização]', err);
  }
}
