/**
 * Tela Sincronização: tudo sobre a troca de dados deste aparelho com o servidor, em módulos
 * independentes (ui/sync/), um por aba:
 *
 *   Servidor  #/sync           estado da sincronização e configuração do servidor
 *   Conexão   #/sync/conexao   pings e tráfego em tempo real (gráfico)
 *   Tráfego   #/sync/trafego   volume trafegado por categoria e por dia; a Sincronização abre
 *                              o detalhamento com os envios e recebimentos
 */
import { $, definirTopo, type Tela } from './base';
import { moduloServidor } from './sync/servidor';
import { moduloConexao } from './sync/conexao';
import { moduloTrafego } from './sync/trafego';

export { enviarHistoricoSync } from './sync/enviarHistorico';

const ABAS = {
  servidor: { nome: 'Servidor', rota: '#/sync', montar: moduloServidor },
  conexao: { nome: 'Conexão', rota: '#/sync/conexao', montar: moduloConexao },
  trafego: { nome: 'Tráfego', rota: '#/sync/trafego', montar: moduloTrafego }
} as const;
type Aba = keyof typeof ABAS;

export const telaSync: Tela = (signal, aba = '') => {
  definirTopo('Sincronização', { aba: 'sync' });
  // historico: endereço antigo, agora dentro do Tráfego
  const atual: Aba = aba === 'historico' ? 'trafego' : aba in ABAS ? (aba as Aba) : 'servidor';
  const tela = $('#tela');
  tela.innerHTML = `<nav class="segmentos segmentos-3" aria-label="Sincronização">${(Object.keys(ABAS) as Aba[])
    .map((k) => `<a href="${ABAS[k].rota}"${k === atual ? ' aria-current="page"' : ''}>${ABAS[k].nome}</a>`)
    .join('')}</nav><div class="sync-compacta" id="sync-modulos"></div>`;
  ABAS[atual].montar($('#sync-modulos', tela), signal);
  if (aba === 'historico') ($('#t-sync', tela) as HTMLDetailsElement | null)?.setAttribute('open', '');
};
