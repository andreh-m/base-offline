/**
 * Detalhamento da categoria Sincronização (aba Tráfego): envios e recebimentos de dados.
 * "Este aparelho" lê o log local (funciona offline); "Todos" e cada aparelho leem o histórico
 * guardado no servidor.
 */
import { consultarApi } from '../../db/database';
import { fmtBytes } from '../../trafego';
import { historicoSync, aoMudarHistoricoSync, type EventoSync } from '../../historicoSync';
import { config } from '../../config';
import { esc, fmtData, $ } from '../base';
import { enviarHistoricoSync } from './enviarHistorico';
import { janelaSelecionada, EVENTO_PERIODO } from '../conexao';

interface RegistroSincronizacao {
  id: string;
  dispositivo: string;
  tipo: 'enviado' | 'recebido';
  bytes: number;
  ops: number | null;
  recusadas: number | null;
  ocorrido_em: string;
}

type Linha = { tipo: 'enviado' | 'recebido'; bytes: number; ops: number | null; recusadas: number | null; t: number; dispositivo: string };

const ESTE = '__este';

const linhaHtml = (r: Linha, comAparelho: boolean) => `<li class="log-${r.tipo}"><span class="log-seta" aria-hidden="true">${r.tipo === 'enviado' ? '↑' : '↓'}</span>
  <span class="log-txt">${
    r.tipo === 'enviado'
      ? `Enviou ${r.ops ?? 0} ${r.ops === 1 ? 'alteração' : 'alterações'}${r.recusadas ? ` (${r.recusadas} recusada${r.recusadas > 1 ? 's' : ''})` : ''}`
      : 'Recebeu dados do servidor'
  }<small>${comAparelho ? `${esc(config.nomeAparelho(r.dispositivo))} · ` : ''}${esc(fmtData.format(new Date(r.t)))}</small></span><b>${fmtBytes(r.bytes)}</b></li>`;

const doLog = (e: EventoSync): Linha => ({ tipo: e.tipo, bytes: e.bytes, ops: e.ops ?? null, recusadas: e.recusadas ?? null, t: e.t, dispositivo: config.dispositivo });

export function moduloHistorico(tela: HTMLElement, signal: AbortSignal, embutido = false) {
  tela.insertAdjacentHTML(
    'beforeend',
    `<section class="${embutido ? 'historico-embutido' : 'cartao'}">
      <div class="cartao-cabecalho">
        <h2 class="cartao-titulo">Envios e recebimentos</h2>
        <select class="seletor-periodo" id="h-aparelho" aria-label="Aparelho">
          <option value="${ESTE}">Este aparelho</option>
          <option value="">Todos os aparelhos</option>
        </select>
      </div>
      <div class="minicards minicards-2" id="h-totais"></div>
      <p class="nota" id="h-estado"></p>
      <ul class="log-sync-lista log-sync-historico" id="h-lista"></ul>
    </section>`
  );
  const sel = $<HTMLSelectElement>('#h-aparelho', tela);
  const aparelhos = new Set<string>();

  const pintar = (linhas: Linha[], totais: { env: [number, number]; rec: [number, number] }, comAparelho: boolean, estado: string) => {
    $('#h-totais', tela).innerHTML = `
      <div class="minicard"><span class="minicard-nome"><i class="bs-cor-1"></i>Recebido</span><b class="minicard-atual">${fmtBytes(totais.rec[1])}</b><span class="minicard-media">${totais.rec[0]} recebimentos</span></div>
      <div class="minicard"><span class="minicard-nome"><i class="bs-cor-2"></i>Enviado</span><b class="minicard-atual">${fmtBytes(totais.env[1])}</b><span class="minicard-media">${totais.env[0]} envios</span></div>`;
    $('#h-estado', tela).textContent = estado;
    $('#h-lista', tela).innerHTML = linhas.length ? linhas.map((l) => linhaHtml(l, comAparelho)).join('') : '<li class="log-vazio">Nenhuma sincronização registrada ainda.</li>';
  };

  const somar = (linhas: Linha[], tipo: string): [number, number] => {
    const d = linhas.filter((l) => l.tipo === tipo);
    return [d.length, d.reduce((a, l) => a + l.bytes, 0)];
  };

  const carregar = async () => {
    // Mesmo período do topo do Monitor (botões, datas ou zoom do gráfico)
    const j = janelaSelecionada();
    if (sel.value === ESTE) {
      const linhas = historicoSync.filter((e) => e.t >= j.inicio && e.t <= j.fim).map(doLog);
      pintar(linhas, { env: somar(linhas, 'enviado'), rec: somar(linhas, 'recebido') }, false, `${linhas.length} neste aparelho em ${j.nome} (funciona offline).`);
      return;
    }
    if (!config.completa) return pintar([], { env: [0, 0], rec: [0, 0] }, true, 'Sem servidor configurado.');
    $('#h-estado', tela).textContent = 'Carregando do servidor…';
    await enviarHistoricoSync(); // o que este aparelho ainda não mandou entra na lista
    const q = new URLSearchParams({ limite: '300' });
    if (sel.value) q.set('dispositivo', sel.value);
    q.set('desde', new Date(j.inicio).toISOString());
    q.set('ate', new Date(j.fim).toISOString());
    try {
      const { registros, totais } = await consultarApi<{ registros: RegistroSincronizacao[]; totais: { tipo: string; n: number; bytes: number }[] }>(`/api/sincronizacoes?${q}`);
      if (signal.aborted) return;
      registros.forEach((r) => aparelhos.add(r.dispositivo));
      const atual = sel.value;
      sel.innerHTML =
        `<option value="${ESTE}">Este aparelho</option><option value="">Todos os aparelhos</option>` +
        [...aparelhos].map((d) => `<option value="${esc(d)}">${esc(config.nomeAparelho(d))}</option>`).join('');
      sel.value = atual;
      const tot = (tipo: string): [number, number] => {
        const t = totais.find((x) => x.tipo === tipo);
        return [t?.n ?? 0, t?.bytes ?? 0];
      };
      const linhas = registros.map((r) => ({ ...r, t: new Date(r.ocorrido_em).getTime() }));
      pintar(linhas, { env: tot('enviado'), rec: tot('recebido') }, !sel.value, registros.length ? `${registros.length} mais recentes em ${j.nome} (servidor).` : 'Nenhuma sincronização no período (servidor).');
    } catch {
      if (!signal.aborted) $('#h-estado', tela).textContent = 'Sem conexão com o servidor.';
    }
  };
  sel.addEventListener('change', carregar);
  carregar();
  const parar = aoMudarHistoricoSync(() => {
    if (sel.value === ESTE) carregar();
  });
  // Mudou o período: recarrega (espera o zoom parar, para não consultar o servidor a cada passo)
  let espera: ReturnType<typeof setTimeout> | undefined;
  const mudouPeriodo = () => {
    clearTimeout(espera);
    espera = setTimeout(carregar, 400);
  };
  document.addEventListener(EVENTO_PERIODO, mudouPeriodo);
  signal.addEventListener('abort', () => {
    parar();
    clearTimeout(espera);
    document.removeEventListener(EVENTO_PERIODO, mudouPeriodo);
  });
}
