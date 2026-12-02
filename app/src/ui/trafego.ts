/**
 * Tela Tráfego (#/trafego): todo o volume de dados do app, separado por categoria, com o
 * histórico de sincronização dentro da categoria Sincronização e o total por dia.
 */
import { fmtBytes, trafegoTotal, CATEGORIAS, ORDEM_CATEGORIAS, type Categoria } from '../trafego';
import { detalheDesde, horasTrafego } from '../trafegoDetalhe';
import { historicoSync, aoMudarHistoricoSync } from '../historicoSync';
import { historicosHora } from './conexao';
import { esc, fmtData, $, definirTopo, type Tela } from './base';

type Periodo = 'hoje' | '7d' | '30d' | 'tudo';
const NOMES: Record<Periodo, string> = { hoje: 'Hoje', '7d': '7 dias', '30d': '30 dias', tudo: 'Desde o início' };
let periodo: Periodo = 'hoje';

const inicioDoDia = (diasAtras: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - diasAtras).getTime();
};
const desdeMs = (p: Periodo) => (p === 'hoje' ? inicioDoDia(0) : p === '7d' ? inicioDoDia(6) : p === '30d' ? inicioDoDia(29) : 0);

type Soma = Partial<Record<Categoria | 'antes', [number, number]>>;

function somaDoPeriodo(p: Periodo): Soma {
  if (p !== 'tudo') return detalheDesde(desdeMs(p));
  const r: Soma = { ...trafegoTotal.categorias };
  // O que foi contado antes desta versão não tem categoria
  let d = trafegoTotal.recebidos;
  let u = trafegoTotal.enviados;
  for (const [k, v] of Object.entries(trafegoTotal.categorias)) {
    if (!v || k === 'antes') continue;
    d -= v[0];
    u -= v[1];
  }
  if (d > 0 || u > 0) r.antes = [Math.max(d, 0), Math.max(u, 0)];
  return r;
}

const linhaSync = (e: (typeof historicoSync)[number]) => `<li class="log-${e.tipo}"><span class="log-seta" aria-hidden="true">${e.tipo === 'enviado' ? '↑' : '↓'}</span>
  <span class="log-txt">${
    e.tipo === 'enviado'
      ? `Enviou ${e.ops ?? 0} ${e.ops === 1 ? 'alteração' : 'alterações'}${e.recusadas ? ` (${e.recusadas} recusada${e.recusadas > 1 ? 's' : ''})` : ''}`
      : 'Recebeu dados do servidor'
  }<small>${esc(fmtData.format(new Date(e.t)))}</small></span><b>${fmtBytes(e.bytes)}</b></li>`;

export const telaTrafego: Tela = (signal) => {
  definirTopo('Tráfego', { voltar: true });
  const tela = $('#tela');
  tela.innerHTML = `
    <section class="cartao">
      <div class="cartao-cabecalho">
        <h2 class="cartao-titulo">Tráfego do app</h2>
        <select class="seletor-periodo" id="t-periodo" aria-label="Período">
          ${(Object.keys(NOMES) as Periodo[]).map((p) => `<option value="${p}"${p === periodo ? ' selected' : ''}>${NOMES[p]}</option>`).join('')}
        </select>
      </div>
      <div id="t-resumo"></div>
      <ul class="trafego-lista" id="t-categorias"></ul>
    </section>
    <section class="cartao"><h2 class="cartao-titulo">Por dia</h2><div id="t-dias"></div></section>
    <section class="cartao">
      <h2 class="cartao-titulo">Fora da contagem</h2>
      <ul class="trafego-fora">
        <li><b>Rede e criptografia</b> TCP, IP e TLS (HTTPS): de 5% a 15% a mais, conforme o tamanho das mensagens.</li>
        <li><b>Cabeçalhos do sistema</b> Os que o Android/WebView acrescenta sozinho (user-agent, idioma…); os do app entram.</li>
        <li><b>Resposta do ping da internet</b> Opaca para o app: entra só o pedido.</li>
        <li><b>Verificação em segundo plano</b> Feita pelo Android com o app fechado (manifesto, poucos KB).</li>
        <li><b>Versão web no navegador</b> A sincronização roda num worker e não é contada (no app instalado é).</li>
      </ul>
    </section>`;
  // Seção Sincronização aberta ou fechada entre repinturas
  let syncAberta = false;

  const pintar = () => {
    const soma = somaDoPeriodo(periodo);
    const chaves = [...ORDEM_CATEGORIAS, 'antes'] as (Categoria | 'antes')[];
    const total = chaves.reduce((a, k) => a + (soma[k]?.[0] ?? 0) + (soma[k]?.[1] ?? 0), 0);
    const down = chaves.reduce((a, k) => a + (soma[k]?.[0] ?? 0), 0);
    const up = chaves.reduce((a, k) => a + (soma[k]?.[1] ?? 0), 0);
    $('#t-resumo', tela).innerHTML = `<div class="minicards minicards-3">
      <div class="minicard"><span class="minicard-nome">Total</span><b class="minicard-atual">${fmtBytes(total)}</b><span class="minicard-media">${esc(NOMES[periodo].toLowerCase())}</span></div>
      <div class="minicard"><span class="minicard-nome"><i class="bs-cor-1"></i>Download</span><b class="minicard-atual">${fmtBytes(down)}</b><span class="minicard-media">recebido</span></div>
      <div class="minicard"><span class="minicard-nome"><i class="bs-cor-2"></i>Upload</span><b class="minicard-atual">${fmtBytes(up)}</b><span class="minicard-media">enviado</span></div>
    </div>`;

    const eventos = historicoSync.filter((e) => e.t >= desdeMs(periodo));
    const somaLog = (tipo: string) => eventos.filter((e) => e.tipo === tipo).reduce((a, e) => a + e.bytes, 0);
    const ordenadas = chaves.filter((k) => k === 'sync' || soma[k]).sort((a, b) => {
      if (a === 'sync') return -1; // Sincronização sempre primeiro (tem o histórico)
      if (b === 'sync') return 1;
      return (soma[b]![0] + soma[b]![1]) - (soma[a]![0] + soma[a]![1]);
    });
    const linha = (k: Categoria | 'antes') => {
      const [d, u] = soma[k] ?? [0, 0];
      const pct = total ? ((d + u) / total) * 100 : 0;
      const info = k === 'antes' ? { nome: 'Sem categoria', detalhe: 'Contado antes do detalhamento' } : CATEGORIAS[k];
      const corpo = `<span class="trafego-nome">${esc(info.nome)}<small>${esc(info.detalhe)}</small></span>
        <span class="trafego-valor"><b>${fmtBytes(d + u)}</b><small>↓ ${fmtBytes(d)} · ↑ ${fmtBytes(u)}</small></span>
        <span class="trafego-barra" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span>`;
      if (k !== 'sync') return `<li class="trafego-item">${corpo}</li>`;
      return `<li class="trafego-item trafego-sync"><details id="t-sync"${syncAberta ? ' open' : ''}>
        <summary>${corpo}</summary>
        <p class="nota">Histórico: ${eventos.length} ${eventos.length === 1 ? 'evento' : 'eventos'} · ↓ ${fmtBytes(somaLog('recebido'))} · ↑ ${fmtBytes(somaLog('enviado'))}.
          O histórico conta só o conteúdo de cada envio e recebimento; a categoria soma também cabeçalhos, tokens de controle e a conexão aberta com o servidor.</p>
        <ul class="log-sync-lista">${eventos.length ? eventos.map(linhaSync).join('') : '<li class="log-vazio">Nenhuma sincronização no período.</li>'}</ul>
      </details></li>`;
    };
    $('#t-categorias', tela).innerHTML = ordenadas.map(linha).join('');
    $('#t-sync', tela)?.addEventListener('toggle', (e) => (syncAberta = (e.target as HTMLDetailsElement).open));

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
    const dias = [...porDia.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const fmtDia = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    $('#t-dias', tela).innerHTML = `<div class="tabela-rolagem"><table class="tabela-dados tabela-volume">
      <thead><tr><th>Dia</th><th>Download</th><th>Upload</th><th>Sincronização</th><th>Total</th></tr></thead>
      <tbody>${
        dias.length
          ? dias
              .map(([k, d]) => `<tr><td>${esc(fmtDia(k))}</td><td>${fmtBytes(d.down)}</td><td>${fmtBytes(d.up)}</td><td>${d.sync == null ? '—' : fmtBytes(d.sync)}</td><td><b>${fmtBytes(d.down + d.up)}</b></td></tr>`)
              .join('')
          : '<tr><td colspan="5">Sem tráfego registrado ainda.</td></tr>'
      }</tbody>
    </table></div>
    <p class="nota">Últimos 31 dias. Sincronização: “—” nos dias anteriores ao detalhamento por categoria.</p>`;
  };

  $<HTMLSelectElement>('#t-periodo', tela).addEventListener('change', (e) => {
    periodo = (e.target as HTMLSelectElement).value as Periodo;
    pintar();
  });
  pintar();
  const timer = setInterval(pintar, 5000);
  const pararLog = aoMudarHistoricoSync(pintar);
  signal.addEventListener('abort', () => {
    clearInterval(timer);
    pararLog();
  });
};
