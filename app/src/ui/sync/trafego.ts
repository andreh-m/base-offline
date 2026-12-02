/**
 * Módulo Tráfego (Monitor): todo o volume de dados do app no período escolhido no topo, separado
 * por categoria, o total por dia e o que fica fora da contagem. A categoria Sincronização abre o detalhamento: os envios
 * e recebimentos (módulo historico.ts), que são parte do que foi trafegado.
 */
import { fmtBytes, trafegoTotal, CATEGORIAS, ORDEM_CATEGORIAS, type Categoria } from '../../trafego';
import { detalheEntre, horasTrafego } from '../../trafegoDetalhe';
import { historicoSync, aoMudarHistoricoSync } from '../../historicoSync';
import { historicosHora, janelaSelecionada, EVENTO_PERIODO } from '../conexao';
import { esc, $ } from '../base';
import { moduloHistorico } from './historico';

const inicioDoDia = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const fmtHora = (t: number) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function moduloTrafego(tela: HTMLElement, signal: AbortSignal) {
  tela.insertAdjacentHTML('beforeend', `
    <section class="cartao">
      <div class="cartao-cabecalho">
        <h2 class="cartao-titulo">Tráfego do app</h2>
      </div>
      <div id="t-resumo"></div>
      <ul class="trafego-lista">
        <li class="trafego-item trafego-sync"><details id="t-sync">
          <summary id="t-sync-resumo"></summary>
          <div id="t-historico"></div>
        </details></li>
      </ul>
      <ul class="trafego-lista" id="t-categorias"></ul>
    </section>
    <section class="cartao"><h2 class="cartao-titulo">Por dia</h2><div id="t-dias"></div></section>
    <section class="cartao">
      <details><summary class="cartao-titulo">Fora da contagem</summary>
      <ul class="trafego-fora">
        <li><b>Rede e criptografia</b> TCP, IP e TLS (HTTPS): de 5% a 15% a mais, conforme o tamanho das mensagens.</li>
        <li><b>Cabeçalhos do sistema</b> Os que o Android/WebView acrescenta sozinho (user-agent, idioma…); os do app entram.</li>
        <li><b>Resposta do ping da internet</b> Opaca para o app: entra só o pedido.</li>
        <li><b>Verificação em segundo plano</b> Feita pelo Android com o app fechado (manifesto, poucos KB).</li>
        <li><b>Versão web no navegador</b> A sincronização roda num worker e não é contada (no app instalado é).</li>
      </ul></details>
    </section>`);

  const pintar = () => {
    const j = janelaSelecionada();
    const soma: Partial<Record<Categoria | 'antes', [number, number]>> = detalheEntre(j.inicio, j.fim);
    const chaves = [...ORDEM_CATEGORIAS] as (Categoria | 'antes')[];
    const total = chaves.reduce((a, k) => a + (soma[k]?.[0] ?? 0) + (soma[k]?.[1] ?? 0), 0);
    const down = chaves.reduce((a, k) => a + (soma[k]?.[0] ?? 0), 0);
    const up = chaves.reduce((a, k) => a + (soma[k]?.[1] ?? 0), 0);
    $('#t-resumo', tela).innerHTML = `<div class="minicards minicards-3">
      <div class="minicard"><span class="minicard-nome">Total</span><b class="minicard-atual">${fmtBytes(total)}</b><span class="minicard-media">${esc(j.nome)}</span></div>
      <div class="minicard"><span class="minicard-nome"><i class="bs-cor-1"></i>Download</span><b class="minicard-atual">${fmtBytes(down)}</b><span class="minicard-media">recebido</span></div>
      <div class="minicard"><span class="minicard-nome"><i class="bs-cor-2"></i>Upload</span><b class="minicard-atual">${fmtBytes(up)}</b><span class="minicard-media">enviado</span></div>
    </div>
    <p class="nota">${
      j.fim - j.inicio < 2 * 3600e3
        ? `Por categoria em horas cheias: ${esc(fmtHora(Math.floor(j.inicio / 3600e3) * 3600e3))} a ${esc(fmtHora(Math.floor(j.fim / 3600e3) * 3600e3 + 3600e3))}. `
        : ''
    }Desde a instalação: ${fmtBytes(trafegoTotal.recebidos + trafegoTotal.enviados)}.</p>`;

    const eventos = historicoSync.filter((e) => e.t >= j.inicio && e.t <= j.fim);
    const somaLog = (tipo: string) => eventos.filter((e) => e.tipo === tipo).reduce((a, e) => a + e.bytes, 0);
    // Sincronização fica fixa no topo (abre o detalhamento); as outras por volume
    const ordenadas = chaves.filter((k) => k !== 'sync' && soma[k]).sort((a, b) => soma[b]![0] + soma[b]![1] - (soma[a]![0] + soma[a]![1]));
    const linha = (k: Categoria | 'antes') => {
      const [d, u] = soma[k] ?? [0, 0];
      const pct = total ? ((d + u) / total) * 100 : 0;
      const info = k === 'antes' ? { nome: 'Sem categoria', detalhe: 'Contado antes do detalhamento' } : CATEGORIAS[k];
      const corpo = `<span class="trafego-nome">${esc(info.nome)}<small>${esc(info.detalhe)}</small></span>
        <span class="trafego-valor"><b>${fmtBytes(d + u)}</b><small>↓ ${fmtBytes(d)} · ↑ ${fmtBytes(u)}</small></span>
        <span class="trafego-barra" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span>`;
      if (k !== 'sync') return `<li class="trafego-item">${corpo}</li>`;
      return `${corpo}<span class="trafego-atalho">${eventos.length} ${eventos.length === 1 ? 'envio ou recebimento' : 'envios e recebimentos'} · ↓ ${fmtBytes(somaLog('recebido'))} · ↑ ${fmtBytes(somaLog('enviado'))}</span>`;
    };
    $('#t-sync-resumo', tela).innerHTML = linha('sync');
    $('#t-categorias', tela).innerHTML = ordenadas.map(linha).join('');

    // Por dia: total (resumos por hora do Conexão, 31 dias) e a parte da sincronização
    const porDia = new Map<string, { down: number; up: number; sync: number | null }>();
    const dia = (h: number) => new Date(h * 3600e3).toLocaleDateString('sv-SE');
    for (const [m, i] of [['download', 0], ['upload', 1]] as const) {
      for (const r of historicosHora[m]) {
        const k = dia(r.t);
        const v = porDia.get(k) ?? { down: 0, up: 0, sync: null };
        if (i === 0) v.down += r.soma;
        else v.up += r.soma;
        porDia.set(k, v);
      }
    }
    for (const l of horasTrafego()) {
      const s = l.c.sync;
      if (!s) continue;
      const v = porDia.get(dia(l.h)) ?? { down: 0, up: 0, sync: null };
      v.sync = (v.sync ?? 0) + s[0] + s[1];
      porDia.set(dia(l.h), v);
    }
    const de = new Date(inicioDoDia(j.inicio)).toLocaleDateString('sv-SE');
    const ate = new Date(j.fim).toLocaleDateString('sv-SE');
    const dias = [...porDia.entries()].filter(([k]) => k >= de && k <= ate).sort((a, b) => b[0].localeCompare(a[0]));
    const fmtDia = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    $('#t-dias', tela).innerHTML = `<div class="tabela-rolagem"><table class="tabela-dados tabela-volume">
      <thead><tr><th>Dia</th><th>Download</th><th>Upload</th><th>Sincronização</th><th>Total</th></tr></thead>
      <tbody>${
        dias.length
          ? dias
              .map(([k, d]) => `<tr><td>${esc(fmtDia(k))}</td><td>${fmtBytes(d.down)}</td><td>${fmtBytes(d.up)}</td><td>${d.sync == null ? '—' : fmtBytes(d.sync)}</td><td><b>${fmtBytes(d.down + d.up)}</b></td></tr>`)
              .join('')
          : '<tr><td colspan="5">Sem tráfego registrado no período.</td></tr>'
      }</tbody>
    </table></div>
    <p class="nota">Dias do período (guardados por 31 dias). Sincronização: “—” nos dias anteriores ao detalhamento por categoria.</p>`;
  };

  pintar();
  document.addEventListener(EVENTO_PERIODO, pintar);
  // Detalhamento da Sincronização: montado uma vez (não é redesenhado a cada 5 s)
  moduloHistorico($('#t-historico', tela), signal, true);
  const timer = setInterval(pintar, 5000);
  const pararLog = aoMudarHistoricoSync(pintar);
  signal.addEventListener('abort', () => {
    clearInterval(timer);
    pararLog();
    document.removeEventListener(EVENTO_PERIODO, pintar);
  });
}
