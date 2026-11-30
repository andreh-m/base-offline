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

/** Login no servidor (modo usuário). */
export function entrar(usuario: string, senha: string) {
  return connector.entrar(usuario, senha);
}

/** Como o servidor autentica: 'chave' (APP_KEY, rede local) ou 'usuario' (login, nuvem). */
export async function modoAutenticacao(servidor: string): Promise<'chave' | 'usuario' | null> {
  try {
    const r = await fetch(`${servidor.replace(/\/+$/, '')}/api/descoberta`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    const j = (await r.json()) as { servico?: string; autenticacao?: string };
    if (j.servico !== 'base-offline') return null;
    return j.autenticacao === 'usuario' ? 'usuario' : 'chave';
  } catch {
    return null;
  }
}

/** POST autenticado na API do servidor (precisa de conexão). */
export function postarApi<T>(caminho: string, corpo: unknown): Promise<T> {
  return connector.postar<T>(caminho, corpo);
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
