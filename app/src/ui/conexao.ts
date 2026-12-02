import type { SyncStatus } from '@powersync/web';
import { conectar, testarServidor } from '../db/database';
import { fmtBytes } from '../trafego';
import { procurarServidor, lembrarServidor } from '../descoberta';
import { lerArmazem, gravarArmazem } from '../armazem';
import { config, lerLocal } from '../config';
import { conexao, textoConexao } from '../conexao';
import { estado as atualizacao } from '../atualizacao';
import * as repo from '../repo';
import { rede, lerWifi, estimativaConexao } from '../rede';
import { $, toast, iconeBarras, barrasPing } from './base';

// ── indicadores: internet e sincronização ──────────────────────────────
export let ultimoStatus: SyncStatus | null = null;
export const definirUltimoStatus = (s: SyncStatus) => {
  ultimoStatus = s;
};
export let qtdPendentes = 0;

export type EstadoSync = 'local' | 'pausada' | 'offline' | 'ativo' | 'ok' | 'erro';

export function estadoSync(): { estado: EstadoSync; texto: string } {
  const pend = qtdPendentes ? ` (${qtdPendentes} pendente${qtdPendentes > 1 ? 's' : ''})` : '';
  if (!config.completa) return { estado: 'local', texto: 'Sincronização desativada: dados só neste aparelho' };
  if (config.pausada) return { estado: 'pausada', texto: `Sincronização pausada${pend}` };
  const s = ultimoStatus;
  if (s?.dataFlowStatus.downloadError || s?.dataFlowStatus.uploadError) return { estado: 'erro', texto: `Erro na sincronização${pend}` };
  if (!s?.connected) return { estado: 'offline', texto: `Sem conexão com o servidor${pend}` };
  if (s.dataFlowStatus.uploading || s.dataFlowStatus.downloading || qtdPendentes) return { estado: 'ativo', texto: `Sincronizando${pend}` };
  return { estado: 'ok', texto: 'Sincronizado' };
}

/**
 * Ping do servidor: mede o tempo de resposta de /api/health a cada 5 s enquanto o app
 * estiver visível. Aparece no topo, no lugar do ícone de internet, e na aba Sincronização.
 */
/** Opções do intervalo do ping, em segundos (ajustável por aparelho na aba Sincronização). */
export const OPCOES_PING_SEG = [1, 2, 5, 10, 15, 30, 60];
export const intervaloPing = () => config.intervaloPingSeg * 1000;
/** Reagenda a medição de Wi-Fi e internet; a função é definida em iniciarUI (ui.ts). */
export let reagendarRede = () => {};
export const definirReagendarRede = (fn: () => void) => {
  reagendarRede = fn;
};
export const MAX_PING = 60;
/** medicoes: só os valores ok (média); serie: cada medição, null = sem resposta (gráfico). */
export const ping = { ms: null as number | null, media: null as number | null, falhou: false, medicoes: [] as number[], serie: [] as (number | null)[], tempos: [] as number[] };
let timerPing: ReturnType<typeof setTimeout> | undefined;
let medindo = false;

export const pingAtivo = () => Boolean(config.servidor) && !config.pausada && conexao.online;
export const nivelPing = (ms: number) => (ms < 150 ? 'bom' : ms < 500 ? 'lento' : 'ruim');

export interface MinutoPing { t: number; n: number; f: number; soma: number; min: number; max: number }
export type Metrica = 'servidor' | 'internet' | 'wifi' | 'download' | 'upload';
/** Unidade e o que é "pior": maior ping (ms) ou sinal mais fraco (dBm). Download/upload: bytes trafegados pelo app (B, somados). */
export const METRICAS: Record<Metrica, { nome: string; chave: string; unidade: string; piorMaior: boolean }> = {
  servidor: { nome: 'Servidor', chave: 'historicoPing', unidade: 'ms', piorMaior: true },
  wifi: { nome: 'Wi-Fi', chave: 'historicoWifi', unidade: 'dBm', piorMaior: false },
  internet: { nome: 'Internet', chave: 'historicoInternet', unidade: 'ms', piorMaior: true },
  download: { nome: 'Download', chave: 'historicoRecebido', unidade: 'B', piorMaior: true },
  upload: { nome: 'Upload', chave: 'historicoEnviado', unidade: 'B', piorMaior: true }
};
export const ORDEM_METRICAS = Object.keys(METRICAS) as Metrica[];
export const MINUTOS_HIST = 24 * 60;
/** Históricos guardados no IndexedDB (armazem.ts), carregados antes de iniciarUI. */
export const lerHist = (chave: string): MinutoPing[] => {
  const h = lerArmazem<unknown>(chave, []);
  return Array.isArray(h) ? (h as MinutoPing[]) : [];
};
/** Chaves dos históricos, para main.ts carregar do armazém antes de abrir a interface. */
export const chavesHistorico = () => (Object.keys(METRICAS) as Metrica[]).flatMap((m) => [METRICAS[m].chave, METRICAS[m].chave + 'Hora']);
/** Resumos por minuto (guardados, 24 h) e medições soltas (memória, 15 min), por métrica. */
export const porMetrica = <T,>(f: (m: Metrica) => T) => Object.fromEntries(ORDEM_METRICAS.map((m) => [m, f(m)])) as Record<Metrica, T>;
export const historicos = porMetrica((m) => lerHist(METRICAS[m].chave));
export const segundos = porMetrica(() => [] as { t: number; v: number | null }[]);
/** Resumos por hora (guardados, 31 dias), para semana e mês. */
export const HORAS_HIST = 31 * 24;
export const historicosHora = porMetrica((m) => lerHist(METRICAS[m].chave + 'Hora'));

export function somarResumo(lista: MinutoPing[], t: number, v: number | null, limite: number): MinutoPing[] {
  let u = lista[lista.length - 1];
  if (!u || u.t !== t) {
    u = { t, n: 0, f: 0, soma: 0, min: 0, max: 0 };
    lista.push(u);
    lista = lista.filter((m) => m.t > t - limite);
  }
  if (v == null) u.f++;
  else {
    u.min = u.n ? Math.min(u.min, v) : v;
    u.max = u.n ? Math.max(u.max, v) : v;
    u.n++;
    u.soma += v;
  }
  return lista;
}
let gravacaoPendente: ReturnType<typeof setTimeout> | undefined;

/** Soma a medição no minuto atual e guarda (no máximo a cada 10 s) as últimas 24 h. */
export function registrar(metrica: Metrica, v: number | null) {
  const agora = Date.now();
  const seg = segundos[metrica];
  seg.push({ t: agora, v });
  if (seg[0].t < agora - 15 * 60e3) segundos[metrica] = seg.filter((p) => p.t >= agora - 15 * 60e3);
  historicos[metrica] = somarResumo(historicos[metrica], Math.floor(agora / 60000), v, MINUTOS_HIST);
  historicosHora[metrica] = somarResumo(historicosHora[metrica], Math.floor(agora / 3600000), v, HORAS_HIST);
  gravacaoPendente ??= setTimeout(() => {
    gravacaoPendente = undefined;
    for (const m of Object.keys(METRICAS) as Metrica[]) {
      gravarArmazem(METRICAS[m].chave, historicos[m]);
      gravarArmazem(METRICAS[m].chave + 'Hora', historicosHora[m]);
    }
  }, 10000);
}


/** Períodos do gráfico de Conexão: minuto, hora, dia, semana e mês. */
export const PERIODOS = {
  m: { rotulo: 'm', nome: 'último minuto', janela: 60e3, passo: 1e3, fonte: 'seg' },
  h: { rotulo: 'h', nome: 'última hora', janela: 3600e3, passo: 60e3, fonte: 'min' },
  d: { rotulo: 'd', nome: 'últimas 24 h', janela: 86400e3, passo: 15 * 60e3, fonte: 'min' },
  s: { rotulo: 's', nome: 'últimos 7 dias', janela: 7 * 86400e3, passo: 2 * 3600e3, fonte: 'hora' },
  me: { rotulo: 'M', nome: 'últimos 30 dias', janela: 30 * 86400e3, passo: 12 * 3600e3, fonte: 'hora' }
} as const;
export type Periodo = keyof typeof PERIODOS;
export type TipoGrafico = 'linha' | 'barras' | 'blocos';
export const periodoGrafico = (): Periodo => {
  const p = lerLocal('periodoGrafico');
  return p in PERIODOS ? (p as Periodo) : 'm';
};
export const tipoGrafico = (): TipoGrafico => {
  const t = lerLocal('tipoGrafico');
  return t === 'linha' || t === 'blocos' ? t : 'barras';
};

/** Qualidade de um valor: ping (ms) ou sinal do Wi-Fi (dBm). */
export function nivelMetrica(m: Metrica, v: number): 'bom' | 'lento' | 'ruim' {
  if (m === 'wifi') return v >= -60 ? 'bom' : v >= -72 ? 'lento' : 'ruim';
  return v < 150 ? 'bom' : v < (m === 'internet' ? 400 : 500) ? 'lento' : 'ruim';
}

export const fmtNum = (v: number, _unidade: string) => String(Math.round(v));

/** Agrupa as medições de uma métrica nas colunas do período. */
export function agruparMetrica(metrica: Metrica, inicio: number, fim: number, passo: number, fonte: string) {
  const { piorMaior } = METRICAS[metrica];
  const grupos = Array.from({ length: Math.round((fim - inicio) / passo) }, () => ({ n: 0, f: 0, soma: 0, pior: NaN }));
  const somar = (t: number, n: number, f: number, soma: number, pior: number) => {
    if (t < inicio || t >= fim) return;
    const g = grupos[Math.floor((t - inicio) / passo)];
    g.n += n; g.f += f; g.soma += soma;
    if (n) g.pior = Number.isNaN(g.pior) ? pior : piorMaior ? Math.max(g.pior, pior) : Math.min(g.pior, pior);
  };
  if (fonte === 'seg') for (const p of segundos[metrica]) somar(p.t, p.v == null ? 0 : 1, p.v == null ? 1 : 0, p.v ?? 0, p.v ?? 0);
  else for (const r of fonte === 'min' ? historicos[metrica] : historicosHora[metrica]) somar(r.t * (fonte === 'min' ? 60e3 : 3600e3), r.n, r.f, r.soma, piorMaior ? r.max : r.min);
  const tot = grupos.reduce((a, g) => ({ n: a.n + g.n, f: a.f + g.f, soma: a.soma + g.soma }), { n: 0, f: 0, soma: 0 });
  return { grupos, tot };
}

/** Faixas do gráfico de Conexão: pings juntos (ms) e dados trafegados juntos (download/upload). */
export const FAIXAS: Metrica[][] = [['servidor', 'internet'], ['download', 'upload']];

/** Valor atual de uma métrica (ou o motivo de não ter), para a direita da faixa. */
export function valorAtual(m: Metrica): { texto: string; nivel: string } {
  const val = (v: number) => ({ texto: `${fmtNum(v, METRICAS[m].unidade)} ${METRICAS[m].unidade}`, nivel: nivelMetrica(m, v) });
  const aviso = (texto: string, nivel = '') => ({ texto, nivel });
  if (m === 'servidor') {
    if (!config.servidor) return aviso('sem servidor');
    if (!pingAtivo()) return aviso(conexao.online ? 'pausado' : 'offline', 'ruim');
    return ping.falhou ? aviso('falha', 'ruim') : ping.ms == null ? aviso('…') : val(ping.ms);
  }
  if (m === 'internet') {
    const i = rede.internet;
    return !conexao.online ? aviso('offline', 'ruim') : i.falhou ? aviso('falha', 'ruim') : i.ms == null ? aviso('…') : val(i.ms);
  }
  if (m === 'wifi') {
    const w = rede.wifi;
    if (w && w.rssi != null && w.rssi > -127) return val(w.rssi);
    if (w && w.ligado === false) return aviso('desligado');
    if (conexao.tipo === 'cellular') return aviso((estimativaConexao()?.tipo ?? 'dados').toUpperCase());
    if (w && !w.permissaoLocalizacao) return aviso('sem permissão');
    return aviso(rede.wifiIndisponivel ? 'só no app' : '…');
  }
  return aviso('—');
}

/**
 * Gráfico único de Conexão: faixas de Ping (servidor e internet), Wi-Fi e Dados (download e upload
 * trafegados pelo app) no mesmo eixo de tempo, cada faixa na sua escala. À direita, o valor atual
 * de cada série; nos dados, o total do período.
 */
/** Colunas no modo blocos: 3 s, 3 min, 1 h, 6 h e 1 dia. */
export const BLOCOS_POR_PERIODO: Record<Periodo, number> = { m: 20, h: 20, d: 24, s: 28, me: 30 };

/**
 * Zoom do gráfico: janela de tempo escolhida com pinça/roda/arrastar (null = período inteiro,
 * acompanhando o agora). A resolução se ajusta à janela, usando a fonte mais fina disponível.
 */
let zoomGrafico: { inicio: number; fim: number } | null = null;
export const definirZoomGrafico = (z: { inicio: number; fim: number } | null) => {
  zoomGrafico = z;
  avisarPeriodo();
};
/**
 * O período do gráfico (botões, datas ou zoom) é o período da tela Monitor inteira: tráfego e
 * histórico escutam este evento para acompanhar (ui/sync/monitor.ts).
 */
export const EVENTO_PERIODO = 'periodo-monitor';
const avisarPeriodo = () => document.dispatchEvent(new CustomEvent(EVENTO_PERIODO));
/** Janela selecionada agora: início, fim e um nome para mostrar ("última hora", "02/12 10:00–12:00"). */
export function janelaSelecionada() {
  const j = janelaGrafico(periodoGrafico(), tipoGrafico());
  const p = periodoGrafico();
  const ate = Math.min(j.fim, Date.now());
  const fmt = (t: number) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return { inicio: j.inicio, fim: ate, zoom: j.zoom, nome: j.zoom ? `${fmt(j.inicio)} – ${ate >= Date.now() - 2000 ? 'agora' : fmt(ate)}` : PERIODOS[p].nome };
}
/** Última janela desenhada (para converter a posição do dedo em horário). */
let janelaDesenhada = { inicio: 0, fim: 1 };
export const ZOOM_MIN = 10e3, ZOOM_MAX = 31 * 86400e3;
// Sem rótulos à esquerda (os mini cards ficam ao lado): o gráfico ocupa toda a largura
export const GX0 = 0, GX1 = 300, GL = 300;

/** Bytes por segundo nos últimos 5 s (valor "atual" de download/upload). */
export function taxaRecente(m: Metrica) {
  const desde = Date.now() - 5000;
  return segundos[m].reduce((a, p) => a + (p.t >= desde ? (p.v ?? 0) : 0), 0) / 5;
}

export function janelaGrafico(periodo: Periodo, tipo: TipoGrafico) {
  const agora = Date.now();
  if (!zoomGrafico) {
    const { janela, fonte } = PERIODOS[periodo];
    // Blocos são quadrados: menos colunas, para cada quadrado ter tamanho visível
    const passo = tipo === 'blocos' ? janela / BLOCOS_POR_PERIODO[periodo] : PERIODOS[periodo].passo;
    const fim = Math.floor(agora / passo) * passo + passo;
    return { inicio: fim - janela, fim, passo, fonte: fonte as string, zoom: false };
  }
  const { inicio: i0, fim: f0 } = zoomGrafico;
  const dur = f0 - i0;
  // Fonte mais fina que ainda cobre a janela: segundos (15 min), minutos (24 h) ou horas (31 dias)
  const fonte = i0 >= agora - 15 * 60e3 ? 'seg' : i0 >= agora - 86400e3 ? 'min' : 'hora';
  const base = fonte === 'seg' ? 1e3 : fonte === 'min' ? 60e3 : 3600e3;
  const alvo = tipo === 'blocos' ? 24 : 60;
  const passo = Math.max(base, Math.ceil(dur / alvo / base) * base);
  const inicio = Math.floor(i0 / passo) * passo;
  const fim = inicio + Math.max(1, Math.ceil((f0 - inicio) / passo)) * passo;
  return { inicio, fim, passo, fonte, zoom: true };
}

export function graficoConexao(periodo: Periodo, tipo: TipoGrafico) {
  const { inicio, fim, passo, fonte, zoom } = janelaGrafico(periodo, tipo);
  janelaDesenhada = { inicio, fim };
  const janela = fim - inicio;
  const nome = zoom ? 'trecho ampliado' : PERIODOS[periodo].nome;
  const L = GL, xi = GX0, xf = GX1, colunas = Math.round(janela / passo);
  const larg = (xf - xi) / colunas;
  const w = Math.max(larg - (larg > 3 ? 1 : 0.3), 0.6);
  // Blocos: lado do quadrado = largura da coluna; linhas a no mínimo 10 de distância (cabe o rótulo)
  const passoLinha = Math.max(w + 1, 10);
  const hFaixa = tipo === 'blocos' ? 2 * passoLinha - (passoLinha - w) : 170;
  const x = (i: number) => xi + i * larg;
  const faixas = FAIXAS.map((series) => {
    const resumos: string[] = [];
    const cartoes: { m: Metrica; cor: number; atual: { texto: string; nivel: string }; media: string; total: string }[] = [];
    const topo = 2;
    const base = topo + hFaixa;
    const dados = series.map((m) => ({ m, ...agruparMetrica(m, inicio, fim, passo, fonte) }));
    const unidade = METRICAS[series[0]].unidade;
    const vol = unidade === 'B';
    // Valor de cada coluna: média (ping, sinal) ou soma (bytes trafegados)
    const vg = (g: { n: number; soma: number }) => (vol ? g.soma : g.soma / g.n);
    const medias = dados.flatMap((d) => d.grupos.filter((g) => g.n).map(vg));
    const escala = unidade === 'dBm' ? 70 : vol ? Math.max(1024, ...medias) * 1.15 : Math.max(50, ...medias) * 1.1;
    const totais: Partial<Record<Metrica, number>> = {};
    const valor = (v: number) => (unidade === 'dBm' ? Math.min(Math.max(v + 100, 0), 70) : Math.min(v, escala));
    const y = (v: number) => base - (valor(v) / escala) * (hFaixa - 2);
    const falha = (i: number, y0: number, s: number) => `<rect x="${x(i).toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="2.5" class="bs-falha-barra bs-s-${s + 1}"/>`;
    let corpo = '';
    dados.forEach(({ m, grupos, tot }, s) => {
      const media = tot.n ? tot.soma / tot.n : NaN;
      const pct = tot.n + tot.f ? Math.round((tot.f * 100) / (tot.n + tot.f)) : 0;
      totais[m] = tot.soma;
      if (vol) resumos.push(`${METRICAS[m].nome}: ${fmtBytes(tot.soma)} no período`);
      else resumos.push(`${METRICAS[m].nome}: agora ${valorAtual(m).texto}${Number.isNaN(media) ? '' : `, média ${fmtNum(media, unidade)} ${unidade}`}${pct ? `, ${pct}% sem resposta` : ''}`);
      if (tipo === 'blocos') {
        const h = w;
        const y0 = topo + s * passoLinha;
        corpo += grupos
          .map((g, i) => {
            if (vol) {
              const op = g.soma ? (0.2 + (0.8 * g.soma) / escala).toFixed(2) : '';
              return `<rect x="${x(i).toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1" class="${op ? `bs-bloco bs-vol bs-s-${s + 1}` : 'bs-bloco bs-bloco-vazio'}"${op ? ` style="opacity:${op}"` : ''}/>`;
            }
            const cls = g.n ? `bs-bloco nv-${nivelMetrica(m, g.soma / g.n)}` : g.f ? 'bs-bloco nv-ruim' : 'bs-bloco bs-bloco-vazio';
            return `<rect x="${x(i).toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1" class="${cls}"/>`;
          })
          .join('');
      } else if (tipo === 'linha') {
        const trechos: string[] = [];
        let atual: string[] = [];
        grupos.forEach((g, i) => {
          if (!g.n) {
            if (atual.length) trechos.push(atual.join(' '));
            atual = [];
          } else atual.push(`${(x(i) + larg / 2).toFixed(1)},${y(vg(g)).toFixed(1)}`);
        });
        if (atual.length) trechos.push(atual.join(' '));
        corpo +=
          trechos.map((t) => (t.includes(' ') ? `<polyline points="${t}" class="bs-serie bs-s-${s + 1}"/>` : `<circle cx="${t.split(',')[0]}" cy="${t.split(',')[1]}" r="1.4" class="bs-ponto bs-s-${s + 1}"/>`)).join('') +
          grupos.map((g, i) => (g.f && !g.n ? falha(i, base - 2.5 - s * 3, s) : '')).join('');
      } else {
        // Barras lado a lado: cada série ocupa uma parte da coluna
        const wb = w / series.length;
        corpo += grupos
          .map((g, i) => {
            const xb = x(i) + s * wb;
            if (!g.n) return g.f ? `<rect x="${xb.toFixed(2)}" y="${(base - 2.5).toFixed(1)}" width="${wb.toFixed(2)}" height="2.5" class="bs-falha-barra"/>` : '';
            if (vol && !g.soma) return '';
            const t = Math.min(y(vg(g)), base - 1);
            return `<rect x="${xb.toFixed(2)}" y="${t.toFixed(1)}" width="${wb.toFixed(2)}" height="${(base - t).toFixed(1)}" class="bs-barra bs-s-${s + 1}"/>`;
          })
          .join('');
      }
    });
    // Valores atual e médio de cada série vão para os mini cards ao lado
    series.forEach((m, s) => {
        const atual = vol ? { texto: `${fmtBytes(taxaRecente(m))}/s`, nivel: '' } : valorAtual(m);
        const tot = dados[s].tot;
        const media = vol
          ? `${fmtBytes((totais[m] ?? 0) / Math.max((Math.min(fim, Date.now()) - inicio) / 1000, 1))}/s`
          : tot.n ? `${fmtNum(tot.soma / tot.n, unidade)} ${unidade}` : '—';
        cartoes.push({ m, cor: series.length > 1 ? s + 1 : 1, atual, media, total: vol ? fmtBytes(totais[m] ?? 0) : '' });
    });
    const A = topo + hFaixa + 2;
    const grafico = `<svg class="bs-grafico bs-grafico-unico" viewBox="0 0 ${L} ${A}" role="img" aria-label="${series.map((m) => METRICAS[m].nome).join(' e ')}, ${nome}. ${resumos.join('. ')}. Pinça ou roda do mouse para ampliar, arraste para mover, toque duplo para voltar.">${tipo === 'blocos' ? '' : `<line x1="${xi}" x2="${xf}" y1="${base}" y2="${base}" class="bs-eixo"/>`}${corpo}</svg>`;
    // Mini cards: valor atual (na cor da qualidade) e média do período de cada série
    const cards = cartoes
      .map(
        (c) => `<div class="minicard"><span class="minicard-nome"><i class="bs-cor-${c.cor}"></i>${METRICAS[c.m].nome}</span>
          <b class="minicard-atual${c.atual.nivel ? ` nv-${c.atual.nivel}` : ''}">${c.atual.texto}</b>
          <span class="minicard-media">média ${c.media}${c.total ? ` · ${c.total}` : ''}</span></div>`
      )
      .join('');
    return `<div class="cx-faixa">${grafico}<div class="cx-cards">${cards}</div></div>`;
  }).join('');
  const hora = (t: number) =>
    new Date(t).toLocaleString('pt-BR', passo < 60e3 ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : passo < 3600e3 ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit' });
  const fimTxt = !zoom || fim >= Date.now() ? 'agora' : hora(fim);
  const avisoZoom = zoom ? `<button type="button" class="bs-zoom" data-acao="zoom-reset" title="Voltar ao período inteiro">Ampliado · ${hora(inicio)}–${fimTxt} <b aria-hidden="true">✕</b></button>` : '';
  return `${avisoZoom}<div class="cx-faixas">${faixas}
    <p class="bs-legenda bs-eixo-tempo bs-eixo-unico"><span>${hora(inicio)}</span><span>${fimTxt}</span></p></div>`;
}

export const NOME_PERIODO: Record<Periodo, string> = { m: 'Minuto', h: 'Hora', d: 'Dia', s: 'Semana', me: 'Mês' };

/**
 * Zoom do gráfico de Conexão: pinça (dois dedos) ou roda do mouse amplia em torno do ponto,
 * arrastar move no tempo, toque duplo volta ao período inteiro.
 */
export function ativarZoomGrafico(painel: HTMLElement, signal: AbortSignal) {
  let quadro = 0;
  const repintar = () => {
    cancelAnimationFrame(quadro);
    quadro = requestAnimationFrame(pintarIndicadores);
  };
  const medida = () => {
    const svg = painel.querySelector('svg.bs-grafico-unico');
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    return { esq: r.left + (r.width * GX0) / GL, larg: (r.width * (GX1 - GX0)) / GL };
  };
  // Fração (0–1) do eixo de tempo sob o ponto da tela
  const fracao = (clientX: number) => {
    const m = medida();
    return m ? Math.min(Math.max((clientX - m.esq) / m.larg, 0), 1) : 0.5;
  };
  const definir = (inicio: number, dur: number) => {
    const agora = Date.now();
    dur = Math.min(Math.max(dur, ZOOM_MIN), ZOOM_MAX);
    let fim = Math.min(inicio + dur, agora);
    inicio = Math.max(fim - dur, agora - ZOOM_MAX);
    fim = inicio + dur;
    // Afastou até o período inteiro, encostado no agora: volta a acompanhar o período
    zoomGrafico = dur >= PERIODOS[periodoGrafico()].janela && fim >= agora - 1000 ? null : { inicio, fim };
    repintar();
    avisarPeriodo();
  };
  const ampliar = (f: number, fator: number, base = janelaDesenhada) => {
    const dur = base.fim - base.inicio;
    const t = base.inicio + f * dur;
    const nova = Math.min(Math.max(dur * fator, ZOOM_MIN), ZOOM_MAX);
    definir(t - f * nova, nova);
  };
  const noGrafico = (e: Event) => (e.target as Element).closest?.('svg.bs-grafico-unico');

  painel.addEventListener(
    'wheel',
    (e) => {
      if (!noGrafico(e)) return;
      e.preventDefault();
      ampliar(fracao(e.clientX), e.deltaY > 0 ? 1.25 : 0.8);
    },
    { passive: false, signal }
  );

  const dedos = new Map<number, number>();
  let inicioGesto: { janela: { inicio: number; fim: number }; x: number; dist: number; f: number } | null = null;
  const comecar = () => {
    const xs = [...dedos.values()];
    const x = xs.reduce((a, b) => a + b, 0) / xs.length;
    inicioGesto = { janela: { ...janelaDesenhada }, x, dist: xs.length > 1 ? Math.abs(xs[0] - xs[1]) : 0, f: fracao(x) };
  };
  painel.addEventListener(
    'pointerdown',
    (e) => {
      if (!noGrafico(e) || dedos.size >= 2) return;
      dedos.set(e.pointerId, e.clientX);
      painel.setPointerCapture(e.pointerId);
      comecar();
    },
    { signal }
  );
  painel.addEventListener(
    'pointermove',
    (e) => {
      if (!dedos.has(e.pointerId) || !inicioGesto) return;
      dedos.set(e.pointerId, e.clientX);
      const xs = [...dedos.values()];
      const { janela, x, dist, f } = inicioGesto;
      const dur = janela.fim - janela.inicio;
      if (xs.length > 1) {
        const d = Math.abs(xs[0] - xs[1]);
        if (dist > 10 && d > 10) ampliar(f, dist / d, janela);
      } else {
        const m = medida();
        const dx = xs[0] - x;
        if (m && Math.abs(dx) > 3) definir(janela.inicio - (dx / m.larg) * dur, dur);
      }
    },
    { signal }
  );
  const soltar = (e: PointerEvent) => {
    if (!dedos.delete(e.pointerId)) return;
    if (dedos.size) comecar();
    else inicioGesto = null;
  };
  painel.addEventListener('pointerup', soltar, { signal });
  painel.addEventListener('pointercancel', soltar, { signal });
  painel.addEventListener(
    'dblclick',
    (e) => {
      if (!noGrafico(e)) return;
      zoomGrafico = null;
      repintar();
    },
    { signal }
  );
}

export function conteudoBalao() {
  // Os valores atuais ficam no próprio gráfico (Ping e Dados); o sinal do Wi-Fi só no ícone do topo
  return graficoConexao(periodoGrafico(), tipoGrafico());
}

let falhasSeguidas = 0;
let servidorLembrado = false;
let ultimaDescoberta = 0;
/** Progresso da busca, para o botão "Procurar servidor" (null = parada). */
export let progressoDescoberta: { feitos: number; total: number } | null = null;

/**
 * Procura o servidor na rede local (ver descoberta.ts) e, se achar em outro endereço, passa a
 * usá-lo. Automática no máximo a cada 2 min; `manual` ignora esse limite e avisa o resultado.
 */
export async function descobrirServidor(manual = false) {
  if (config.simulado || !conexao.online || progressoDescoberta) return;
  if (!manual && Date.now() - ultimaDescoberta < 2 * 60e3) return;
  // Servidor na internet (nuvem ou túnel, https): falha de ping é falta de internet, não troca de
  // rede. Não troca por um servidor local, que pede outra autenticação (chave em vez de login).
  if (!manual && config.servidor.startsWith('https:')) return;
  ultimaDescoberta = Date.now();
  progressoDescoberta = { feitos: 0, total: 1 };
  aoProgressoDescoberta();
  if (conexao.tipo === 'wifi') await lerWifi(); // IP do aparelho, quando o APK informa
  const achado = await procurarServidor(
    config.servidor,
    (feitos, total) => {
      progressoDescoberta = { feitos, total };
      aoProgressoDescoberta();
    },
    rede.wifi?.ip ?? ''
  );
  progressoDescoberta = null;
  aoProgressoDescoberta();
  if (!achado) {
    if (manual) toast('Nenhum servidor encontrado na rede', 'erro');
    return;
  }
  if (achado === config.servidor) {
    if (manual) toast(`Servidor responde em ${new URL(achado).host}`);
    return;
  }
  config.definirServidor(achado);
  falhasSeguidas = 0;
  toast(`Servidor encontrado em ${new URL(achado).host}${config.completa ? '' : '. Falta entrar (chave do app ou usuário)'}`);
  const campo = document.querySelector<HTMLInputElement>('#form-config [name="servidor"]');
  if (campo) campo.value = achado;
  await conectar();
  atualizarPendentes();
  reiniciarPing();
}
let aoProgressoDescoberta = () => {};
export const definirAoProgressoDescoberta = (fn: () => void) => {
  aoProgressoDescoberta = fn;
};

export async function medirPing() {
  clearTimeout(timerPing);
  if (medindo) return;
  if (pingAtivo() && !document.hidden) {
    medindo = true;
    const r = await testarServidor();
    medindo = false;
    ping.serie.push(r.ok ? r.ms : null);
    ping.tempos.push(Date.now());
    if (ping.tempos.length > MAX_PING) ping.tempos.shift();
    registrar('servidor', r.ok ? r.ms : null);
    // Servidor some (rede trocou, IP mudou): depois de 3 falhas seguidas, procura na rede
    if (r.ok) {
      if (falhasSeguidas || !servidorLembrado) lembrarServidor(config.servidor);
      servidorLembrado = true;
      falhasSeguidas = 0;
    } else if (++falhasSeguidas >= 3) descobrirServidor();
    if (ping.serie.length > MAX_PING) ping.serie.shift();
    if (r.ok) {
      ping.medicoes.push(r.ms);
      if (ping.medicoes.length > MAX_PING) ping.medicoes.shift();
      ping.ms = r.ms;
      ping.media = Math.round(ping.medicoes.reduce((a, b) => a + b, 0) / ping.medicoes.length);
      ping.falhou = false;
    } else {
      ping.ms = null;
      ping.falhou = true;
    }
    pintarIndicadores();
  }
  if (!document.hidden) timerPing = setTimeout(medirPing, intervaloPing());
}

/** Recomeça a medição do zero (servidor trocado, pausa, internet voltou). */
export function reiniciarPing() {
  Object.assign(ping, { ms: null, media: null, falhou: false, medicoes: [], serie: [], tempos: [] });
  pintarIndicadores();
  medirPing();
}

export function textoPing() {
  if (!config.servidor) return '— (sem servidor)';
  if (config.pausada) return '— (sincronização pausada)';
  if (!conexao.online) return '— (sem internet)';
  if (ping.falhou) return 'sem resposta';
  if (ping.ms == null) return 'medindo…';
  return `${ping.ms} ms${ping.medicoes.length > 1 ? ` · média ${ping.media} ms` : ''}`;
}

export function pintarIndicadores() {
  // Topo: um ícone só — servidor na cor do estado da sincronização e o ping ao lado
  const ind = $('.ind-conexao');
  const comPing = conexao.online && pingAtivo() && (ping.ms != null || ping.falhou);
  ind.dataset.nivel = !conexao.online || ping.falhou ? 'ruim' : comPing ? nivelPing(ping.ms!) : '';
  // Sem servidor ou ainda medindo: barras apagadas, sem cor
  const acesas = !conexao.online || !pingAtivo() || ping.falhou || ping.ms == null ? 0 : barrasPing(ping.ms);
  const icone = $('.icone-conexao', ind);
  if (icone.dataset.barras !== String(acesas)) {
    icone.innerHTML = iconeBarras(acesas);
    icone.dataset.barras = String(acesas);
  }
  const painel = document.querySelector<HTMLElement>('#painel-conexao');
  if (painel) painel.innerHTML = conteudoBalao();

  const { estado, texto } = estadoSync();
  const sync = $('.ind-conexao');
  sync.dataset.estado = estado;
  const rotulo = `${texto} · Internet: ${textoConexao()}${pingAtivo() ? ` · Ping do servidor: ${textoPing()}` : ''}`;
  sync.setAttribute('aria-label', `${rotulo}. Abrir Sincronização`);
  sync.title = rotulo;
  const selo = $('.selo', sync);
  selo.hidden = !qtdPendentes;
  selo.textContent = qtdPendentes > 99 ? '99+' : String(qtdPendentes);

  const novidade = ['disponivel', 'pronta', 'exige_apk', 'apk_pronto'].includes(atualizacao.status);
  document.querySelectorAll<HTMLElement>('.ponto-aviso').forEach((p) => (p.hidden = !novidade));
  document.dispatchEvent(new CustomEvent('indicadores'));
}

export async function atualizarPendentes() {
  try {
    qtdPendentes = await repo.pendentes();
  } catch {
    /* banco ainda iniciando */
  }
  pintarIndicadores();
}
