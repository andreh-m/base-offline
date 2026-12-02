/**
 * Tela Sincronização: tudo sobre a troca de dados deste aparelho com o servidor, em módulos
 * independentes (ui/sync/), um por aba:
 *
 *   Status     #/sync            resumo (ping, tráfego, envios e recebimentos) + servidor
 *   Conexão    #/sync/conexao    gráfico de ping e de dados
 *   Tráfego    #/sync/trafego    volume por categoria e por dia
 *   Histórico  #/sync/historico  envios e recebimentos (este aparelho ou todos, pelo servidor)
 */
import { $, definirTopo, type Tela } from './base';
import { moduloResumo } from './sync/resumo';
import { moduloServidor } from './sync/servidor';
import { moduloConexao } from './sync/conexao';
import { moduloTrafego } from './sync/trafego';
import { moduloHistorico } from './sync/historico';

export { enviarHistoricoSync } from './sync/enviarHistorico';

const ABAS = {
  status: { nome: 'Status', rota: '#/sync', montar: [moduloResumo, moduloServidor] },
  conexao: { nome: 'Conexão', rota: '#/sync/conexao', montar: [moduloConexao] },
  trafego: { nome: 'Tráfego', rota: '#/sync/trafego', montar: [moduloTrafego] },
  historico: { nome: 'Histórico', rota: '#/sync/historico', montar: [moduloHistorico] }
} as const;
type Aba = keyof typeof ABAS;

export const telaSync: Tela = (signal, aba = '') => {
  definirTopo('Sincronização', { aba: 'sync' });
  const atual: Aba = aba in ABAS ? (aba as Aba) : 'status';
  const tela = $('#tela');
  tela.innerHTML = `<nav class="segmentos segmentos-4" aria-label="Sincronização">${(Object.keys(ABAS) as Aba[])
    .map((k) => `<a href="${ABAS[k].rota}"${k === atual ? ' aria-current="page"' : ''}>${ABAS[k].nome}</a>`)
    .join('')}</nav><div class="sync-compacta" id="sync-modulos"></div>`;
  const area = $('#sync-modulos', tela);
  for (const montar of ABAS[atual].montar) montar(area, signal);
};
