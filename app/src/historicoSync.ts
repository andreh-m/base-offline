/**
 * Log de sincronização deste aparelho: cada envio (alterações para o servidor) e cada
 * recebimento (dados do servidor) com os bytes transferidos. Guarda os 100 mais recentes.
 */
export interface EventoSync {
  t: number;
  tipo: 'enviado' | 'recebido';
  bytes: number;
  /** Envio: quantas alterações foram no lote e quantas o servidor recusou. */
  ops?: number;
  recusadas?: number;
}

const CHAVE = 'historicoSync';
const MAX = 100;

export const historicoSync: EventoSync[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
})();

const ouvintes = new Set<() => void>();
export function aoMudarHistoricoSync(fn: () => void) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

export function registrarSync(e: Omit<EventoSync, 't'>) {
  historicoSync.unshift({ t: Date.now(), ...e });
  historicoSync.length = Math.min(historicoSync.length, MAX);
  try {
    localStorage.setItem(CHAVE, JSON.stringify(historicoSync));
  } catch {
    /* sem armazenamento */
  }
  ouvintes.forEach((fn) => fn());
}
