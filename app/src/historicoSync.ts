/**
 * Log de sincronização deste aparelho: cada envio (alterações para o servidor) e cada
 * recebimento (dados do servidor) com os bytes transferidos. Guarda os 200 mais recentes aqui e
 * envia cada evento ao servidor (/api/sincronizacoes), que guarda o histórico completo de todos
 * os aparelhos (Auditoria > Sincronizações).
 */
export interface EventoSync {
  /** Gerado no aparelho: o servidor ignora repetidos. */
  id: string;
  t: number;
  tipo: 'enviado' | 'recebido';
  bytes: number;
  /** Envio: quantas alterações foram no lote e quantas o servidor recusou. */
  ops?: number;
  recusadas?: number;
  /** Já gravado no servidor. */
  noServidor?: boolean;
}

const CHAVE = 'historicoSync';
const MAX = 200;

const novoId = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

export const historicoSync: EventoSync[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    // Eventos antigos (sem id) ganham um, para irem ao servidor também
    return Array.isArray(v) ? v.map((e) => ({ ...e, id: e.id ?? novoId() })) : [];
  } catch {
    return [];
  }
})();

const ouvintes = new Set<() => void>();
export function aoMudarHistoricoSync(fn: () => void) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function gravar() {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(historicoSync));
  } catch {
    /* sem armazenamento */
  }
}

export function registrarSync(e: Omit<EventoSync, 't' | 'id'>) {
  historicoSync.unshift({ id: novoId(), t: Date.now(), ...e });
  historicoSync.length = Math.min(historicoSync.length, MAX);
  gravar();
  ouvintes.forEach((fn) => fn());
}

/** Eventos ainda não gravados no servidor (mais antigos primeiro). */
export const pendentesServidor = () => historicoSync.filter((e) => !e.noServidor).reverse();

/** Marca como gravados no servidor. */
export function marcarNoServidor(ids: string[]) {
  const s = new Set(ids);
  for (const e of historicoSync) if (s.has(e.id)) e.noServidor = true;
  gravar();
}
