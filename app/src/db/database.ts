import { PowerSyncDatabase } from '@powersync/capacitor';
import { AppSchema } from './schema';
import { Connector, type Rejeicao } from './connector';
import { config } from '../config';

/**
 * Banco local. No Android usa SQLite nativo; no navegador, SQLite em WebAssembly.
 * Cada aparelho simulado na versão web tem seu próprio arquivo de banco.
 */
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: config.simulado ? `estoque-${config.simulado}.sqlite` : 'estoque.sqlite' }
});

const ouvintesRejeicao = new Set<(r: Rejeicao[]) => void>();
export function aoRejeitar(fn: (r: Rejeicao[]) => void) {
  ouvintesRejeicao.add(fn);
  return () => ouvintesRejeicao.delete(fn);
}

const connector = new Connector((r) => ouvintesRejeicao.forEach((fn) => fn(r)));

/** Conecta (ou reconecta) ao servidor. Sem conexão, o app segue funcionando com o banco local. */
export async function conectar() {
  await db.disconnect();
  if (!config.completa || config.pausada) return;
  db.connect(connector);
}

/** Consulta autenticada à API do servidor (precisa de conexão). */
export function consultarApi<T>(caminho: string): Promise<T> {
  return connector.consultar<T>(caminho);
}

/**
 * Velocidade de download e upload com o servidor, em Mbps. null = servidor sem o teste
 * (versão antiga da API); lança erro se o servidor não respondeu.
 */
export async function medirVelocidade(bytes: number): Promise<{ down: number; up: number } | null> {
  const mbps = (b: number, ms: number) => Math.round(((b * 8) / Math.max(ms, 1) / 1000) * 10) / 10;
  let inicio = performance.now();
  const r = await fetch(`${config.servidor}/api/velocidade?bytes=${bytes}&t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Servidor respondeu ${r.status}`);
  const baixados = (await r.arrayBuffer()).byteLength;
  const down = mbps(baixados, performance.now() - inicio);
  const envio = Math.max(Math.round(bytes / 2), 1024);
  inicio = performance.now();
  const u = await fetch(`${config.servidor}/api/velocidade`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: new Uint8Array(envio),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000)
  });
  if (!u.ok) throw new Error(`Servidor respondeu ${u.status}`);
  await u.json();
  return { down, up: mbps(envio, performance.now() - inicio) };
}

/** Testa se o servidor responde, sem depender da sincronização. */
export async function testarServidor(): Promise<{ ok: boolean; ms: number; erro?: string }> {
  const inicio = performance.now();
  try {
    const res = await fetch(`${config.servidor}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const ms = Math.round(performance.now() - inicio);
    return res.ok ? { ok: true, ms } : { ok: false, ms, erro: `Servidor respondeu ${res.status}` };
  } catch (err) {
    return { ok: false, ms: Math.round(performance.now() - inicio), erro: err instanceof Error ? err.message : String(err) };
  }
}
