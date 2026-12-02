/**
 * Módulo Resumo (Sincronização › Status): um mini card por módulo, com o valor de agora, que leva
 * ao módulo: ping do servidor, tráfego de hoje, envios e recebimentos de hoje.
 */
import { fmtBytes } from '../../trafego';
import { detalheDesde } from '../../trafegoDetalhe';
import { historicoSync, aoMudarHistoricoSync } from '../../historicoSync';
import { $, enquantoAberta, aoIndicadores } from '../base';
import { valorAtual } from '../conexao';

const inicioHoje = () => new Date(new Date().toDateString()).getTime();

export function moduloResumo(tela: HTMLElement, signal: AbortSignal) {
  tela.insertAdjacentHTML('beforeend', `<div class="minicards resumo-sync" id="r-resumo"></div>`);
  const pintar = () => {
    const ping = valorAtual('servidor');
    const trafego = Object.values(detalheDesde(inicioHoje())).reduce((a, v) => a + (v ? v[0] + v[1] : 0), 0);
    const hoje = historicoSync.filter((e) => e.t >= inicioHoje());
    const soma = (tipo: string) => hoje.filter((e) => e.tipo === tipo);
    const env = soma('enviado'), rec = soma('recebido');
    const bytes = (l: typeof hoje) => fmtBytes(l.reduce((a, e) => a + e.bytes, 0));
    const card = (href: string, nome: string, valor: string, sub: string, nivel = '') =>
      `<a class="minicard minicard-link" href="${href}"><span class="minicard-nome">${nome}</span><b class="minicard-atual${nivel ? ` nv-${nivel}` : ''}">${valor}</b><span class="minicard-media">${sub}</span></a>`;
    $('#r-resumo', tela).innerHTML =
      card('#/sync/conexao', 'Ping', ping.texto, 'servidor, agora', ping.nivel) +
      card('#/sync/trafego', 'Tráfego', fmtBytes(trafego), 'hoje') +
      card('#/sync/historico', 'Enviado', bytes(env), `${env.length} envios hoje`) +
      card('#/sync/historico', 'Recebido', bytes(rec), `${rec.length} recebimentos hoje`);
  };
  enquantoAberta(signal, aoIndicadores, pintar);
  const timer = setInterval(pintar, 2000);
  const parar = aoMudarHistoricoSync(pintar);
  signal.addEventListener('abort', () => {
    clearInterval(timer);
    parar();
  });
}
