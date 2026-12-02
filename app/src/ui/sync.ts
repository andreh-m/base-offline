/**
 * Tela Sincronização, em duas abas (módulos em ui/sync/):
 *
 *   Monitor   #/sync            uma tela só, num período escolhido no topo: gráfico de pings e
 *                               tráfego, tráfego por categoria (a Sincronização abre os envios e
 *                               recebimentos) e o total por dia
 *   Servidor  #/sync/servidor   estado da sincronização e configuração do servidor
 */
import { $, definirTopo, type Tela } from './base';
import { moduloServidor } from './sync/servidor';
import { moduloMonitor } from './sync/monitor';

export { enviarHistoricoSync } from './sync/enviarHistorico';

const ABAS = {
  monitor: { nome: 'Monitor', rota: '#/sync', montar: moduloMonitor },
  servidor: { nome: 'Servidor', rota: '#/sync/servidor', montar: moduloServidor }
} as const;
type Aba = keyof typeof ABAS;

export const telaSync: Tela = (signal, aba = '') => {
  definirTopo('Sincronização', { aba: 'sync' });
  // conexao, trafego, historico: endereços antigos, agora tudo no Monitor
  const atual: Aba = aba === 'servidor' ? 'servidor' : 'monitor';
  const tela = $('#tela');
  tela.innerHTML = `<nav class="segmentos segmentos-2" aria-label="Sincronização">${(Object.keys(ABAS) as Aba[])
    .map((k) => `<a href="${ABAS[k].rota}"${k === atual ? ' aria-current="page"' : ''}>${ABAS[k].nome}</a>`)
    .join('')}</nav><div class="sync-compacta" id="sync-modulos"></div>`;
  ABAS[atual].montar($('#sync-modulos', tela), signal);
  if (aba === 'historico') ($('#t-sync', tela) as HTMLDetailsElement | null)?.setAttribute('open', '');
};
