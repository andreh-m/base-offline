import { postarApi } from '../../db/database';
import { pendentesServidor, marcarNoServidor } from '../../historicoSync';
import { config } from '../../config';
import { conexao } from '../../conexao';

/** Grava no servidor os eventos do log de sincronização que ainda não foram (em lotes de 200). */
let enviandoHistorico = false;
export async function enviarHistoricoSync() {
  if (enviandoHistorico || !config.completa || !conexao.online) return;
  const lote = pendentesServidor().slice(0, 200);
  if (!lote.length) return;
  enviandoHistorico = true;
  try {
    await postarApi('/api/sincronizacoes', {
      eventos: lote.map(({ id, t, tipo, bytes, ops, recusadas }) => ({ id, t, tipo, bytes, ops: ops ?? null, recusadas: recusadas ?? null }))
    });
    marcarNoServidor(lote.map((e) => e.id));
  } catch {
    /* servidor fora ou versão antiga da API: tenta de novo depois */
  } finally {
    enviandoHistorico = false;
  }
}
