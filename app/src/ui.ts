import type { SyncStatus } from '@powersync/web';
import { db, conectar, aoRejeitar, testarServidor, consultarApi, medirVelocidade } from './db/database';
import { config, lerLocal, gravarLocal } from './config';
import { conexao, aoMudarConexao, textoConexao } from './conexao';
import {
  VERSAO,
  PAGINA_APK,
  estado as atualizacao,
  aoMudarAtualizacao,
  verificarAtualizacao,
  baixarAgora,
  aplicarAgora,
  reagendarVerificacao,
  instaladorDisponivel,
  baixarApkAgora,
  instalarApk,
  limparHistoricoAplicadas,
  OPCOES_INTERVALO_MIN,
  type InfoVersao
} from './atualizacao';
import * as repo from './repo';
import { rede, lerWifi, permitirLocalizacaoWifi, medirInternet, estimativaConexao, media } from './rede';
import type { Movimentacao } from './db/schema';

// ── utilidades ─────────────────────────────────────────────────────────
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const fmtQtd = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const fmtData = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const data = (s?: string | null) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? s : fmtData.format(d);
};
const numero = (s: string) => Number(s.replace(',', '.'));
const tamanho = (b?: number | null) =>
  b == null ? '—' : b >= 1 << 20 ? `${(b / (1 << 20)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const duracao = (ms?: number | null) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

/** "v12" para versões numeradas; "web" na versão web e "dev" em desenvolvimento. */
const ROTULO_VERSAO = /^\d+$/.test(VERSAO) ? `v${VERSAO}` : VERSAO;

const $ = <T extends HTMLElement = HTMLElement>(sel: string, raiz: ParentNode = document) => raiz.querySelector(sel) as T;

function toast(msg: string, tipo: 'ok' | 'erro' = 'ok') {
  const el = document.createElement('div');
  el.className = `toast toast-${tipo}`;
  el.setAttribute('role', 'status');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4000);
}

// ── ícones (traço, herdam a cor do texto) ──────────────────────────────
const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONE = {
  wifi: svg('<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M2 9a15 15 0 0 1 20 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>'),
  dados: svg('<path d="M4 20v-3"/><path d="M9 20v-7"/><path d="M14 20v-11"/><path d="M19 20V5"/>'),
  rede: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>'),
  semRede: svg('<path d="M2 9a15 15 0 0 1 6-3.4"/><path d="M5 12.5a10 10 0 0 1 3.5-2.2"/><path d="M16 10.5a10 10 0 0 1 3 2"/><path d="M13.5 6.1A15 15 0 0 1 22 9"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M3 3l18 18"/>'),
  sync: svg('<path d="M20 11a8 8 0 0 0-14.3-4.7L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.7L20 16"/><path d="M20 20v-4h-4"/>'),
  estoque: svg('<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>'),
  atualizacoes: svg('<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
  voltar: svg('<path d="M15 5l-7 7 7 7"/>'),
  avancar: svg('<path d="M9 5l7 7-7 7"/>'),
  mais: svg('<path d="M12 5v14"/><path d="M5 12h14"/>'),
  busca: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  auditoria: svg('<path d="M9 4h6l1 2h3v14H5V6h3z"/><path d="M9 11h6"/><path d="M9 15h4"/>'),
  restaurar: svg('<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/>'),
  temaAuto: svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
  temaClaro: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  temaEscuro: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  perfil: svg('<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="10" r="3.2"/><path d="M6.3 18.4a7.2 7.2 0 0 1 11.4 0"/>'),
  grafLinha: svg('<path d="M3 17l5-6 4 3 5-7 4 4"/>'),
  grafBarras: svg('<path d="M5 20v-6"/><path d="M10 20V9"/><path d="M15 20v-8"/><path d="M20 20V5"/>'),
  grafBlocos: svg('<rect x="3" y="9" width="4" height="6" rx="1"/><rect x="10" y="9" width="4" height="6" rx="1"/><rect x="17" y="9" width="4" height="6" rx="1"/>'),
  info: svg('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".9" fill="currentColor" stroke="none"/>'),
  config: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  lixeira: svg('<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>')
};

/**
 * Ícone de conexão, como o de dados do celular: barras de sinal (ping do servidor) e, ao lado,
 * as setas de envio (↑) e recebimento (↓), que acendem quando a sincronização envia ou recebe.
 */
/** arcosWifi: 0 a 3 acesos pelo nível do sinal; -1 = desconhecido (todos acesos). */
const iconeConexao = (barrasAcesas: number, rede: string, arcosWifi = -1) => {
  const arco = (d: string, n: number) => `<path d="${d}"${arcosWifi >= 0 && n > arcosWifi ? ' opacity=".25"' : ''}/>`;
  const topo =
    rede === 'wifi'
      ? `<g class="rede" stroke-width="1.4">${arco('M0.4 4.9a6.5 6.5 0 0 1 9.2 0', 3)}${arco('M1.9 6.4a4.4 4.4 0 0 1 6.2 0', 2)}${arco('M3.4 7.9a2.3 2.3 0 0 1 3.2 0', 1)}<circle cx="5" cy="9.6" r=".9" fill="currentColor" stroke="none"/></g>`
      : rede
        ? `<text class="rede" x="5" y="8.8" text-anchor="middle" font-size="7.6" font-weight="800" font-family="system-ui, sans-serif" fill="currentColor" stroke="none">${rede}</text>`
        : '';
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    ${topo}
    <g stroke-width="1.7">
      <path class="seta-envio" d="M2.8 21v-6.8M1.2 15.8l1.6-1.6 1.6 1.6"/>
      <path class="seta-recebe" d="M7.2 14.2V21M5.6 19.4l1.6 1.6 1.6-1.6"/>
    </g>
    <g class="barras" stroke-width="2.4">
      ${[['M11 21v-3', 1], ['M14.5 21v-6', 2], ['M18 21v-9', 3], ['M21.5 21v-12', 4]].map(([d, n]) => `<path d="${d}"${Number(n) > barrasAcesas ? ' opacity=".25"' : ''}/>`).join('')}
    </g>
  </svg>`;
};
const barrasConexao = (ms: number) => (ms < 100 ? 4 : ms < 250 ? 3 : ms < 500 ? 2 : 1);


// ── estrutura: topo, conteúdo e abas ───────────────────────────────────
function montarEstrutura() {
  $('#app').innerHTML = `
    <header class="topo">
      <a class="voltar" href="#/" aria-label="Voltar" hidden>${ICONE.voltar}</a>
      <h1 class="titulo">Estoque</h1>
      <a class="ind ind-sync ind-conexao" href="#/sync"><span class="icone-conexao"></span><span class="selo" hidden></span></a>
      <button class="botao-perfil" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Perfil e opções">${ICONE.perfil}<i class="ponto-aviso" hidden></i></button>
      <div class="menu-perfil" role="menu" hidden>
        <a role="menuitem" href="#/atualizacoes">${ICONE.atualizacoes}<span>Atualizações</span><i class="ponto-aviso" hidden></i></a>
        <a role="menuitem" href="#/auditoria">${ICONE.auditoria}<span>Auditoria</span></a>
        <div class="mp-linha">${ICONE.temaAuto}<span>Tema</span>
          <div class="alternador alternador-icones" role="group" aria-label="Tema">
            <button type="button" data-tema="auto" aria-label="Automático" title="Automático">${ICONE.temaAuto}</button>
            <button type="button" data-tema="claro" aria-label="Claro" title="Claro">${ICONE.temaClaro}</button>
            <button type="button" data-tema="escuro" aria-label="Escuro" title="Escuro">${ICONE.temaEscuro}</button>
          </div>
        </div>
        <a role="menuitem" class="mp-versao" href="#/atualizacoes">${ICONE.info}<span>Versão</span><small>${esc(ROTULO_VERSAO)}</small></a>
      </div>
    </header>
    <main id="tela"></main>
    <nav class="abas" aria-label="Seções">
      <a href="#/" data-aba="estoque">${ICONE.estoque}<span>Estoque</span></a>
      <a href="#/sync" data-aba="sync">${ICONE.sync}<span>Sincronização</span></a>
    </nav>
    <div id="toasts" class="toasts"></div>`;
}

function definirTopo(titulo: string, opcoes: { voltar?: boolean; aba?: string } = {}) {
  $('.titulo').textContent = titulo;
  $<HTMLAnchorElement>('.voltar').hidden = !opcoes.voltar;
  document.body.classList.toggle('sem-abas', !opcoes.aba);
  document.querySelectorAll<HTMLAnchorElement>('.abas a').forEach((a) => {
    const ativa = a.dataset.aba === opcoes.aba;
    a.classList.toggle('ativa', ativa);
    if (ativa) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// ── indicadores: internet e sincronização ──────────────────────────────
let ultimoStatus: SyncStatus | null = null;
let qtdPendentes = 0;

type EstadoSync = 'local' | 'pausada' | 'offline' | 'ativo' | 'ok' | 'erro';

function estadoSync(): { estado: EstadoSync; texto: string } {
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
const OPCOES_PING_SEG = [1, 2, 5, 10, 30];
const intervaloPing = () => config.intervaloPingSeg * 1000;
/** Wi-Fi e internet são medidos com o balão aberto, no máximo a cada 5 s (a internet é o GitHub). */
const INTERVALO_REDE = 5000;
const MAX_PING = 60;
/** medicoes: só os valores ok (média); serie: cada medição, null = sem resposta (gráfico). */
const ping = { ms: null as number | null, media: null as number | null, falhou: false, medicoes: [] as number[], serie: [] as (number | null)[], tempos: [] as number[] };
let timerPing: ReturnType<typeof setTimeout> | undefined;
let medindo = false;

const pingAtivo = () => Boolean(config.servidor) && !config.pausada && conexao.online;
const nivelPing = (ms: number) => (ms < 150 ? 'bom' : ms < 500 ? 'lento' : 'ruim');

interface MinutoPing { t: number; n: number; f: number; soma: number; min: number; max: number }
type Metrica = 'servidor' | 'internet' | 'wifi' | 'download' | 'upload';
/** Unidade e o que é "pior": maior ping (ms), sinal mais fraco (dBm) ou menor velocidade (Mbps). */
const METRICAS: Record<Metrica, { nome: string; chave: string; unidade: string; piorMaior: boolean }> = {
  servidor: { nome: 'Servidor', chave: 'historicoPing', unidade: 'ms', piorMaior: true },
  wifi: { nome: 'Wi-Fi', chave: 'historicoWifi', unidade: 'dBm', piorMaior: false },
  internet: { nome: 'Internet', chave: 'historicoInternet', unidade: 'ms', piorMaior: true },
  download: { nome: 'Download', chave: 'historicoDownload', unidade: 'Mbps', piorMaior: false },
  upload: { nome: 'Upload', chave: 'historicoUpload', unidade: 'Mbps', piorMaior: false }
};
const ORDEM_METRICAS = Object.keys(METRICAS) as Metrica[];
const MINUTOS_HIST = 24 * 60;
const lerHist = (chave: string): MinutoPing[] => {
  try {
    const h = JSON.parse(lerLocal(chave) || '[]');
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
};
/** Resumos por minuto (guardados, 24 h) e medições soltas (memória, 15 min), por métrica. */
const porMetrica = <T,>(f: (m: Metrica) => T) => Object.fromEntries(ORDEM_METRICAS.map((m) => [m, f(m)])) as Record<Metrica, T>;
const historicos = porMetrica((m) => lerHist(METRICAS[m].chave));
const segundos = porMetrica(() => [] as { t: number; v: number | null }[]);
/** Resumos por hora (guardados, 31 dias), para semana e mês. */
const HORAS_HIST = 31 * 24;
const historicosHora = porMetrica((m) => lerHist(METRICAS[m].chave + 'Hora'));

function somarResumo(lista: MinutoPing[], t: number, v: number | null, limite: number): MinutoPing[] {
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
function registrar(metrica: Metrica, v: number | null) {
  const agora = Date.now();
  const seg = segundos[metrica];
  seg.push({ t: agora, v });
  if (seg[0].t < agora - 15 * 60e3) segundos[metrica] = seg.filter((p) => p.t >= agora - 15 * 60e3);
  historicos[metrica] = somarResumo(historicos[metrica], Math.floor(agora / 60000), v, MINUTOS_HIST);
  historicosHora[metrica] = somarResumo(historicosHora[metrica], Math.floor(agora / 3600000), v, HORAS_HIST);
  gravacaoPendente ??= setTimeout(() => {
    gravacaoPendente = undefined;
    for (const m of Object.keys(METRICAS) as Metrica[]) {
      gravarLocal(METRICAS[m].chave, JSON.stringify(historicos[m]));
      gravarLocal(METRICAS[m].chave + 'Hora', JSON.stringify(historicosHora[m]));
    }
  }, 10000);
}


/** Períodos do gráfico de Conexão: minuto, hora, dia, semana e mês. */
const PERIODOS = {
  m: { rotulo: 'm', nome: 'último minuto', janela: 60e3, passo: 1e3, fonte: 'seg' },
  h: { rotulo: 'h', nome: 'última hora', janela: 3600e3, passo: 60e3, fonte: 'min' },
  d: { rotulo: 'd', nome: 'últimas 24 h', janela: 86400e3, passo: 15 * 60e3, fonte: 'min' },
  s: { rotulo: 's', nome: 'últimos 7 dias', janela: 7 * 86400e3, passo: 2 * 3600e3, fonte: 'hora' },
  me: { rotulo: 'm', nome: 'últimos 30 dias', janela: 30 * 86400e3, passo: 12 * 3600e3, fonte: 'hora' }
} as const;
type Periodo = keyof typeof PERIODOS;
type TipoGrafico = 'linha' | 'barras' | 'blocos';
const periodoGrafico = (): Periodo => {
  const p = lerLocal('periodoGrafico');
  return p in PERIODOS ? (p as Periodo) : 'm';
};
const tipoGrafico = (): TipoGrafico => {
  const t = lerLocal('tipoGrafico');
  return t === 'linha' || t === 'blocos' ? t : 'barras';
};
/** Velocidade com o servidor (download/upload, Mbps), medida a cada minuto com o app aberto. */
const velocidade = { down: null as number | null, up: null as number | null, falhou: false, indisponivel: false, bytes: 256 * 1024, t: 0 };

/** Qualidade de um valor: ping (ms), sinal do Wi-Fi (dBm) ou velocidade (Mbps). */
function nivelMetrica(m: Metrica, v: number): 'bom' | 'lento' | 'ruim' {
  if (m === 'wifi') return v >= -60 ? 'bom' : v >= -72 ? 'lento' : 'ruim';
  if (m === 'download' || m === 'upload') return v >= 10 ? 'bom' : v >= 2 ? 'lento' : 'ruim';
  return v < 150 ? 'bom' : v < (m === 'internet' ? 400 : 500) ? 'lento' : 'ruim';
}

const fmtNum = (v: number, unidade: string) =>
  unidade === 'Mbps' ? (v < 10 ? v.toFixed(1).replace('.', ',') : String(Math.round(v))) : String(Math.round(v));

/** Agrupa as medições de uma métrica nas colunas do período. */
function agruparMetrica(metrica: Metrica, inicio: number, fim: number, passo: number, fonte: string) {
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

/**
 * Gráfico único de Conexão: uma faixa por métrica (Servidor, Wi-Fi, Internet, Download, Upload)
 * no mesmo eixo de tempo, cada uma na sua escala, com a média do período à direita.
 */
function graficoConexao(periodo: Periodo, tipo: TipoGrafico) {
  const { janela, passo, fonte, nome } = PERIODOS[periodo];
  const fim = Math.floor(Date.now() / passo) * passo + passo;
  const inicio = fim - janela;
  const dados = ORDEM_METRICAS.map((m) => ({ m, ...agruparMetrica(m, inicio, fim, passo, fonte) }));
  if (dados.every((d) => !d.tot.n && !d.tot.f))
    return `<p class="bs-vazio">Sem medições ${nome === 'último minuto' ? 'ainda' : `nos ${nome.replace('últimos ', '').replace('últimas ', '').replace('última ', '')}`}</p>`;

  const L = 300, xi = 50, xf = 252, colunas = Math.round(janela / passo);
  const larg = (xf - xi) / colunas;
  const w = Math.max(larg - (larg > 3 ? 1 : 0.3), 0.6);
  const hFaixa = tipo === 'blocos' ? 12 : 24, gap = 7;
  // Download e upload dividem a escala, para comparar um com o outro
  const maxVel = Math.max(1, ...dados.filter((d) => d.m === 'download' || d.m === 'upload').flatMap((d) => d.grupos.filter((g) => g.n).map((g) => g.soma / g.n))) * 1.15;
  const resumos: string[] = [];
  const faixas = dados
    .map(({ m, grupos, tot }, k) => {
      const { unidade, nome: rotulo } = METRICAS[m];
      const topo = 2 + k * (hFaixa + gap);
      const base = topo + hFaixa;
      const medias = grupos.filter((g) => g.n).map((g) => g.soma / g.n);
      const escala = unidade === 'dBm' ? 70 : unidade === 'Mbps' ? maxVel : Math.max(50, ...medias) * 1.1;
      const valor = (v: number) => (unidade === 'dBm' ? Math.min(Math.max(v + 100, 0), 70) : Math.min(v, escala));
      const y = (v: number) => base - (valor(v) / escala) * (hFaixa - 2);
      const x = (i: number) => xi + i * larg;
      const media = tot.n ? tot.soma / tot.n : NaN;
      const pct = tot.n + tot.f ? Math.round((tot.f * 100) / (tot.n + tot.f)) : 0;
      resumos.push(`${rotulo}: ${Number.isNaN(media) ? 'sem medições' : `média ${fmtNum(media, unidade)} ${unidade}`}${pct ? `, ${pct}% sem resposta` : ''}`);
      const falha = (i: number) => `<rect x="${x(i).toFixed(1)}" y="${(base - 3).toFixed(1)}" width="${w.toFixed(1)}" height="3" class="bs-falha-barra"/>`;
      let corpo = '';
      if (tipo === 'blocos') {
        corpo = grupos
          .map((g, i) => {
            const cls = g.n ? `bs-bloco nv-${nivelMetrica(m, g.soma / g.n)}` : g.f ? 'bs-bloco nv-ruim' : 'bs-bloco bs-bloco-vazio';
            return `<rect x="${x(i).toFixed(1)}" y="${topo}" width="${w.toFixed(1)}" height="${hFaixa}" rx="1" class="${cls}"/>`;
          })
          .join('');
      } else if (tipo === 'linha') {
        const trechos: string[] = [];
        let atual: string[] = [];
        grupos.forEach((g, i) => {
          if (!g.n) {
            if (atual.length) trechos.push(atual.join(' '));
            atual = [];
          } else atual.push(`${(x(i) + larg / 2).toFixed(1)},${y(g.soma / g.n).toFixed(1)}`);
        });
        if (atual.length) trechos.push(atual.join(' '));
        corpo =
          trechos.map((t) => (t.includes(' ') ? `<polyline points="${t}" class="bs-linha-media bs-s-${m}"/>` : `<circle cx="${t.split(',')[0]}" cy="${t.split(',')[1]}" r="1.4" class="bs-ponto bs-s-${m}"/>`)).join('') +
          grupos.map((g, i) => (g.f && !g.n ? falha(i) : '')).join('');
      } else {
        corpo = grupos
          .map((g, i) => {
            if (!g.n) return g.f ? falha(i) : '';
            const t = Math.min(y(g.soma / g.n), base - 1);
            return `<rect x="${x(i).toFixed(1)}" y="${t.toFixed(1)}" width="${w.toFixed(1)}" height="${(base - t).toFixed(1)}" class="bs-barra bs-s-${m}"/>`;
          })
          .join('');
      }
      const meio = topo + hFaixa / 2 + 3;
      const nv = Number.isNaN(media) ? '' : ` nv-${nivelMetrica(m, media)}`;
      return `${tipo === 'blocos' ? '' : `<line x1="${xi}" x2="${xf}" y1="${base}" y2="${base}" class="bs-eixo"/>`}
        <text x="0" y="${meio}" class="bs-rotulo">${rotulo}</text>${corpo}
        <text x="${L}" y="${meio}" class="bs-media-faixa${nv}">${Number.isNaN(media) ? '—' : fmtNum(media, unidade)}<tspan class="bs-unidade"> ${unidade}</tspan></text>
        ${pct ? `<text x="${L}" y="${meio + 8}" class="bs-falha-texto">${pct}% falha</text>` : ''}`;
    })
    .join('');
  const A = 2 + dados.length * (hFaixa + gap);
  const hora = (t: number) =>
    new Date(t).toLocaleString('pt-BR', passo < 60e3 ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : passo < 3600e3 ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit' });
  return `<svg class="bs-grafico bs-grafico-unico" viewBox="0 0 ${L} ${A}" role="img" aria-label="Conexão, ${nome}. ${resumos.join('. ')}">${faixas}</svg>
    <p class="bs-legenda bs-eixo-tempo bs-eixo-unico"><span>${hora(inicio)}</span><span></span><span>agora</span></p>`;
}

/** Mede download e upload com o servidor; o tamanho do teste se ajusta à velocidade. */
async function medirVelocidadeServidor() {
  if (!pingAtivo() || document.hidden || velocidade.indisponivel) return;
  // Em dados móveis o teste fica pequeno para não gastar o plano
  const bytes = conexao.tipo === 'cellular' ? Math.min(velocidade.bytes, 128 * 1024) : velocidade.bytes;
  const inicio = performance.now();
  try {
    const r = await medirVelocidade(bytes);
    if (!r) {
      velocidade.indisponivel = true;
      return;
    }
    Object.assign(velocidade, { down: r.down, up: r.up, falhou: false, t: Date.now() });
    registrar('download', r.down);
    registrar('upload', r.up);
    const ms = performance.now() - inicio;
    velocidade.bytes = ms < 800 ? Math.min(bytes * 2, 4 * 1024 * 1024) : ms > 4000 ? Math.max(bytes / 2, 64 * 1024) : bytes;
  } catch {
    Object.assign(velocidade, { down: null, up: null, falhou: true, t: Date.now() });
    registrar('download', null);
    registrar('upload', null);
  }
  pintarIndicadores();
}

async function medirPing() {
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
function reiniciarPing() {
  Object.assign(ping, { ms: null, media: null, falhou: false, medicoes: [], serie: [], tempos: [] });
  Object.assign(velocidade, { down: null, up: null, falhou: false, indisponivel: false });
  pintarIndicadores();
  medirPing();
}

function textoPing() {
  if (!config.servidor) return '— (sem servidor)';
  if (config.pausada) return '— (sincronização pausada)';
  if (!conexao.online) return '— (sem internet)';
  if (ping.falhou) return 'sem resposta';
  if (ping.ms == null) return 'medindo…';
  return `${ping.ms} ms${ping.medicoes.length > 1 ? ` · média ${ping.media} ms` : ''}`;
}

function conteudoBalao() {
  const coluna = (m: Metrica, nome: string, valor: string, sub: string, nivel: string, extra = '') =>
    `<div class="metrica" data-metrica="${m}"><span class="metrica-nome">${nome}</span><b class="metrica-valor${nivel ? ` nv-${nivel}` : ''}">${valor}</b><span class="metrica-sub">${sub}</span>${extra}</div>`;

  const servidor = !config.servidor
    ? coluna('servidor', 'Servidor', '—', 'sem servidor', '')
    : !pingAtivo()
      ? coluna('servidor', 'Servidor', '—', conexao.online ? 'pausado' : 'sem internet', 'ruim')
      : ping.falhou
        ? coluna('servidor', 'Servidor', '—', 'sem resposta', 'ruim')
        : ping.ms == null
          ? coluna('servidor', 'Servidor', '…', 'medindo', '')
          : coluna('servidor', 'Servidor', `${ping.ms}<small>ms</small>`, `média ${ping.media} ms`, nivelMetrica('servidor', ping.ms));

  const w = rede.wifi;
  let wifi: string;
  if (w && w.rssi != null && w.rssi > -127) {
    const nome = w.ssid ? esc(w.ssid) : w.permissaoLocalizacao ? 'nome oculto' : '';
    const extra = !w.ssid && !w.permissaoLocalizacao ? '<span class="metrica-acao" role="button" data-acao="permitir-wifi">Ver nome</span>' : '';
    wifi = coluna('wifi', 'Wi-Fi', `${w.rssi}<small>dBm</small>`, nome || `${w.velocidadeMbps ?? '—'} Mbps`, nivelMetrica('wifi', w.rssi), extra);
  } else if (w && !w.permissaoLocalizacao) {
    wifi = coluna('wifi', 'Wi-Fi', '—', '', '', '<span class="metrica-acao" role="button" data-acao="permitir-wifi">Permitir</span>');
  } else if (w && w.ligado === false) {
    wifi = coluna('wifi', 'Wi-Fi', '—', 'desligado', '');
  } else if (conexao.tipo === 'cellular') {
    wifi = coluna('wifi', 'Rede', (estimativaConexao()?.tipo ?? 'dados').toUpperCase(), 'dados móveis', '');
  } else {
    wifi = coluna('wifi', 'Wi-Fi', '—', rede.wifiIndisponivel ? 'só no app' : 'lendo', '');
  }

  const i = rede.internet;
  const est = estimativaConexao();
  const internet = !conexao.online
    ? coluna('internet', 'Internet', '—', 'sem internet', 'ruim')
    : i.falhou
      ? coluna('internet', 'Internet', '—', 'sem resposta', 'ruim')
      : i.ms == null
        ? coluna('internet', 'Internet', '…', 'medindo', '')
        : coluna('internet', 'Internet', `${i.ms}<small>ms</small>`, est?.mbps ? `~${String(est.mbps).replace('.', ',')} Mbps` : `média ${media(i.medicoes)} ms`, nivelMetrica('internet', i.ms));

  // Download/upload com o servidor (teste de velocidade a cada minuto)
  const v = velocidade;
  const vel =
    !config.servidor || !pingAtivo()
      ? coluna('download', 'Velocidade', '—', 'sem servidor', '')
      : v.indisponivel
        ? coluna('download', 'Velocidade', '—', 'servidor antigo', '')
        : v.falhou
          ? coluna('download', 'Velocidade', '—', 'falhou', 'ruim')
          : v.down == null || v.up == null
            ? coluna('download', 'Velocidade', '…', 'medindo', '')
            : coluna('download', 'Download', `${fmtNum(v.down, 'Mbps')}<small>Mbps</small>`, `upload ${fmtNum(v.up, 'Mbps')} Mbps`, nivelMetrica('download', Math.min(v.down, v.up)));

  return `<div class="metricas metricas-4">${servidor}${wifi}${internet}${vel}</div>${graficoConexao(periodoGrafico(), tipoGrafico())}`;
}

const wifiComSinal = () => (rede.wifi && rede.wifi.rssi != null && rede.wifi.rssi > -127 ? rede.wifi : null);

function pintarIndicadores() {
  // Topo: um indicador só. O ícone de sincronização mostra o estado da sincronização e as
  // barras no canto mostram o sinal do servidor (ping); tocar leva à aba Sincronização.
  const comPing = conexao.online && pingAtivo() && (ping.ms != null || ping.falhou);
  const barras = !conexao.online || ping.falhou ? 0 : comPing ? barrasConexao(ping.ms!) : 4;
  // Tipo de rede no alto do ícone, como no celular: Wi-Fi, 4G/3G… (estimativa do Android) ou nada
  const est = estimativaConexao();
  const rede = !conexao.online ? '' : conexao.tipo === 'wifi' ? 'wifi' : conexao.tipo === 'cellular' ? (est?.tipo ?? '4g').replace('slow-', '').toUpperCase() : '';
  const icone = $('.ind-conexao .icone-conexao');
  // Arcos do Wi-Fi pelo nível do sinal lido pelo plugin (0 a niveis-1 → 0 a 3 arcos)
  const w = rede === 'wifi' ? wifiComSinal() : null;
  const arcos = w && w.nivel != null && w.niveis ? Math.round((w.nivel / Math.max(w.niveis - 1, 1)) * 3) : -1;
  const chave = `${barras}|${rede}|${arcos}`;
  if (icone.dataset.chave !== chave) {
    icone.innerHTML = iconeConexao(barras, rede, arcos);
    icone.dataset.chave = chave;
  }
  const ind = $('.ind-conexao');
  ind.dataset.nivel = !conexao.online || ping.falhou ? 'ruim' : comPing ? nivelPing(ping.ms!) : '';
  ind.dataset.envio = ultimoStatus?.dataFlowStatus.uploading || qtdPendentes ? '1' : '';
  ind.dataset.recebe = ultimoStatus?.dataFlowStatus.downloading ? '1' : '';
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

async function atualizarPendentes() {
  try {
    qtdPendentes = await repo.pendentes();
  } catch {
    /* banco ainda iniciando */
  }
  pintarIndicadores();
}

/** Abre a instalação do APK; na primeira vez, explica a permissão que o Android pede. */
async function instalarComAviso() {
  try {
    const r = await instalarApk();
    if (r === 'permissao') {
      toast('Permita que o Estoque instale apps e depois toque em Instalar agora de novo');
    }
  } catch (err) {
    toast(`Não foi possível abrir a instalação: ${(err as Error)?.message ?? err}`, 'erro');
  }
}

// ── telas ──────────────────────────────────────────────────────────────
type Tela = (signal: AbortSignal, ...args: string[]) => void;

/** Executa fn sempre que o evento acontecer, até a tela ser trocada. */
function enquantoAberta(signal: AbortSignal, assinar: (fn: () => void) => () => void, fn: () => void) {
  fn();
  const cancelar = assinar(fn);
  signal.addEventListener('abort', () => cancelar());
}
const aoIndicadores = (fn: () => void) => {
  document.addEventListener('indicadores', fn);
  return () => document.removeEventListener('indicadores', fn);
};

const telaEstoque: Tela = (signal) => {
  definirTopo('Meu Estoque', { aba: 'estoque' });
  const tela = $('#tela');
  tela.innerHTML = `
    <div class="aviso-atualizacao" hidden></div>
    <div class="busca">
      ${ICONE.busca}
      <input type="search" placeholder="Buscar por nome ou código" aria-label="Buscar produtos" autocomplete="off" />
    </div>
    <p class="resumo"></p>
    <ul class="lista" aria-label="Produtos"></ul>
    <a class="botao-flutuante" href="#/novo" aria-label="Novo produto">${ICONE.mais}<span>Novo produto</span></a>`;

  const aviso = $('.aviso-atualizacao', tela);
  enquantoAberta(signal, aoMudarAtualizacao, () => {
    const pronta = atualizacao.status === 'pronta';
    const apk = atualizacao.status === 'apk_pronto';
    aviso.hidden = !pronta && !apk;
    if (apk) {
      aviso.innerHTML = `<span>Nova versão <b>v${esc(atualizacao.disponivel?.version)}</b> baixada. Falta instalar o APK.</span><button class="botao botao-primario" type="button">Instalar agora</button>`;
      $('button', aviso).addEventListener('click', instalarComAviso);
    } else if (pronta) {
      aviso.innerHTML = `<span>Nova versão <b>v${esc(atualizacao.disponivel?.version)}</b> pronta para uso.</span><button class="botao botao-primario" type="button">Atualizar agora</button>`;
      $('button', aviso).addEventListener('click', aplicarAgora);
    }
  });

  let todos: repo.ProdutoComSaldo[] = [];
  const campo = $<HTMLInputElement>('input', tela);
  const desenhar = () => {
    const termo = campo.value.trim().toLocaleLowerCase('pt-BR');
    const lista = termo
      ? todos.filter((p) => `${p.nome ?? ''} ${p.sku ?? ''}`.toLocaleLowerCase('pt-BR').includes(termo))
      : todos;
    $('.resumo', tela).textContent = todos.length
      ? termo
        ? `${lista.length} de ${todos.length} produto${todos.length > 1 ? 's' : ''}`
        : `${todos.length} produto${todos.length > 1 ? 's' : ''}`
      : '';
    const ul = $('.lista', tela);
    if (!todos.length) {
      ul.innerHTML = `<li class="vazio">Nenhum produto</li>`;
      return;
    }
    if (!lista.length) {
      ul.innerHTML = `<li class="vazio">Nenhum produto encontrado para “${esc(campo.value.trim())}”.</li>`;
      return;
    }
    ul.innerHTML = lista
      .map(
        (p) => `
        <li><a class="linha" href="#/produto/${esc(p.id)}">
          <span class="linha-nome">${esc(p.nome)}${p.sku ? `<small>${esc(p.sku)}</small>` : ''}</span>
          <span class="saldo-coluna">
            <span class="saldo ${p.saldo < 0 ? 'negativo' : ''}">${fmtQtd.format(p.saldo)}<small>${esc(p.unidade)}</small></span>
            ${p.saldo < 0 ? '<span class="etiqueta etiqueta-saida">negativo</span>' : p.saldo === 0 ? '<span class="etiqueta">sem estoque</span>' : ''}
          </span>
          <span class="chevron" aria-hidden="true">${ICONE.avancar}</span>
        </a></li>`
      )
      .join('');
  };
  campo.addEventListener('input', desenhar);
  repo.observarProdutos((produtos) => {
    todos = produtos;
    desenhar();
  }, signal);
};

const telaNovo: Tela = () => {
  definirTopo('Novo produto', { voltar: true });
  $('#tela').innerHTML = `
    <form class="formulario" id="form-novo">
      <label>Nome<input name="nome" required autocomplete="off" /></label>
      <label>Código (SKU)<input name="sku" autocomplete="off" /></label>
      <label>Unidade<input name="unidade" value="un" autocomplete="off" /></label>
      <button class="botao botao-primario" type="submit">Cadastrar produto</button>
    </form>`;
  $<HTMLFormElement>('#form-novo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    const id = await repo.criarProduto({
      nome: String(f.get('nome')).trim(),
      sku: String(f.get('sku')).trim(),
      unidade: String(f.get('unidade')).trim()
    });
    toast('Produto cadastrado');
    location.replace(`#/produto/${id}`);
  });
};

const telaProduto: Tela = (signal, id) => {
  definirTopo('Produto', { voltar: true });
  const tela = $('#tela');
  tela.innerHTML = `
    <section class="cabecalho-produto">
      <h2 class="produto-nome"></h2>
      <p class="saldo-grande"><span class="saldo-valor"></span><span class="saldo-unidade"></span></p>
    </section>

    <form class="movimento" id="form-mov">
      <label class="campo-qtd">Quantidade
        <input name="qtd" inputmode="decimal" required autocomplete="off" placeholder="0" />
      </label>
      <label>Observação<input name="obs" autocomplete="off" /></label>
      <div class="botoes-mov">
        <button class="botao botao-entrada" type="submit" value="entrada">Registrar entrada</button>
        <button class="botao botao-saida" type="submit" value="saida">Registrar saída</button>
      </div>
    </form>

    <h3 class="secao">Histórico</h3>
    <ul class="historico"></ul>
    <a class="link-auditoria" href="#/auditoria/${esc(id)}">${ICONE.auditoria}<span>Ver quem alterou este produto</span></a>

    <details class="editar">
      <summary>Editar cadastro</summary>
      <form class="formulario" id="form-edit">
        <label>Nome<input name="nome" required autocomplete="off" /></label>
        <label>Código (SKU)<input name="sku" autocomplete="off" /></label>
        <label>Unidade<input name="unidade" autocomplete="off" /></label>
        <button class="botao botao-primario" type="submit">Salvar alterações</button>
        <button class="botao botao-perigo" type="button" id="excluir">Excluir produto</button>
      </form>
    </details>`;

  let produto: repo.ProdutoComSaldo | null = null;
  let formPreenchido = false;

  repo.observarProduto(id, (p) => {
    if (!p || p.excluido_em) {
      tela.innerHTML = `<p class="vazio">Produto não encontrado</p>`;
      return;
    }
    produto = p;
    $('.produto-nome', tela).textContent = p.nome ?? '';
    $('.titulo').textContent = p.nome || 'Produto';
    $('.saldo-valor', tela).textContent = fmtQtd.format(p.saldo);
    $('.saldo-valor', tela).classList.toggle('negativo', p.saldo < 0);
    $('.saldo-unidade', tela).textContent = p.unidade ?? '';
    // Preenche o formulário só uma vez para não apagar o que a pessoa está digitando
    const form = $<HTMLFormElement>('#form-edit', tela);
    if (!formPreenchido && form) {
      (form.elements.namedItem('nome') as HTMLInputElement).value = p.nome ?? '';
      (form.elements.namedItem('sku') as HTMLInputElement).value = p.sku ?? '';
      (form.elements.namedItem('unidade') as HTMLInputElement).value = p.unidade ?? '';
      formPreenchido = true;
    }
  }, signal);

  repo.observarMovimentos(id, (movs: Movimentacao[]) => {
    const ul = $('.historico', tela);
    if (!ul) return;
    ul.innerHTML = movs.length
      ? movs
          .map(
            (m) => `
          <li class="mov">
            <span class="mov-qtd ${(m.quantidade ?? 0) < 0 ? 'negativo' : 'positivo'}">${(m.quantidade ?? 0) > 0 ? '+' : ''}${fmtQtd.format(m.quantidade ?? 0)}</span>
            <span class="mov-info">${esc(data(m.criado_em))}<small>${esc(config.nomeAparelho(m.dispositivo_id))}${m.observacao ? ` · ${esc(m.observacao)}` : ''}</small></span>
            ${m.recebido_em || !config.completa ? '' : '<span class="mov-pendente" title="Ainda não enviado ao servidor">não enviado</span>'}
            <button class="mov-excluir" type="button" data-id="${esc(m.id)}" aria-label="Excluir movimento" title="Excluir movimento">${ICONE.lixeira}</button>
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum movimento</li>`;
  }, signal);

  // Excluir movimento: toque na lixeira de uma linha do histórico
  $('.historico', tela).addEventListener('click', async (e) => {
    const botao = (e.target as HTMLElement).closest<HTMLButtonElement>('.mov-excluir');
    if (!botao?.dataset.id) return;
    const linha = botao.closest('.mov');
    const qtd = linha?.querySelector('.mov-qtd')?.textContent ?? '';
    if (!confirm(`Excluir o movimento de ${qtd} ${produto?.unidade ?? ''}? Ele sai do saldo em todos os aparelhos.`)) return;
    await repo.excluirMovimento(botao.dataset.id);
    toast('Movimento excluído');
  });

  $<HTMLFormElement>('#form-mov', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const tipo = ((e as SubmitEvent).submitter as HTMLButtonElement)?.value as 'entrada' | 'saida';
    const qtd = numero((form.elements.namedItem('qtd') as HTMLInputElement).value);
    if (!Number.isFinite(qtd) || qtd <= 0) return toast('Informe uma quantidade maior que zero', 'erro');
    if (tipo === 'saida' && produto && qtd > produto.saldo) {
      const ok = confirm(
        `O saldo atual é ${fmtQtd.format(produto.saldo)} ${produto.unidade ?? ''}. Registrar a saída de ${fmtQtd.format(qtd)} deixará o saldo negativo. Continuar?`
      );
      if (!ok) return;
    }
    const obs = (form.elements.namedItem('obs') as HTMLInputElement).value.trim();
    await repo.registrarMovimento(id, tipo, qtd, obs);
    form.reset();
    toast(tipo === 'entrada' ? 'Entrada registrada' : 'Saída registrada');
  });

  $<HTMLFormElement>('#form-edit', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!produto) return;
    const f = new FormData(e.target as HTMLFormElement);
    const mudou = await repo.atualizarProduto(produto, {
      nome: String(f.get('nome')).trim(),
      sku: String(f.get('sku')).trim() || null,
      unidade: String(f.get('unidade')).trim() || 'un'
    });
    toast(mudou ? 'Alterações salvas' : 'Nada para salvar');
  });

  $('#excluir', tela).addEventListener('click', async () => {
    const saldo = produto?.saldo ?? 0;
    const n = await repo.contarMovimentosAtivos(id);
    const movs = n ? ` e ${n === 1 ? 'o movimento dele' : `os ${n} movimentos dele`}` : '';
    const aviso = saldo ? ` O saldo atual é ${fmtQtd.format(saldo)} ${produto?.unidade ?? ''}.` : '';
    if (!confirm(`Excluir este produto${movs}?${aviso} Dá para restaurar pela Lixeira (aba Auditoria), escolhendo quais movimentos voltam.`)) return;
    await repo.excluirProduto(id);
    toast(n ? `Produto e ${n} ${n === 1 ? 'movimento excluídos' : 'movimentos excluídos'}` : 'Produto excluído');
    location.replace('#/');
  });
};

const telaSync: Tela = (signal) => {
  definirTopo('Sincronização', { aba: 'sync' });
  const tela = $('#tela');
  tela.innerHTML = `
    <div class="sync-compacta">
    <section class="cartao cartao-sync" aria-labelledby="s-titulo">
      <div class="cartao-estado">
        <span class="estado-icone ind-sync">${ICONE.sync}</span>
        <div><p class="estado-titulo" id="s-titulo"></p><p class="estado-sub" id="s-sub"></p></div>
      </div>
      <div class="dados-sync">
        <p><span>Última sincronização</span><b id="s-ultima"></b></p>
        <p><span>Aguardando envio</span><b id="s-pend"></b></p>
        <p><span>Erro</span><b id="s-erro"></b></p>
        <p><span>Este aparelho</span><b class="id">${esc(config.simulado ? `${config.simulado} (simulado)` : config.dispositivo.slice(0, 8))}</b></p>
      </div>
      <details class="editar-servidor" ${config.completa ? '' : 'open'}>
        <summary>${config.completa ? 'Editar servidor' : 'Configurar servidor'}</summary>
        <form class="formulario" id="form-config">
          <label>Endereço do servidor
            <input name="servidor" type="url" inputmode="url" required placeholder="http://192.168.0.10" value="${esc(config.servidor)}" />
          </label>
          <label>Chave do app
            <input name="appKey" required autocomplete="off" value="${esc(config.appKey)}" />
          </label>
          <button class="botao botao-primario" type="submit">Salvar e conectar</button>
        </form>
      </details>
    </section>

    <section class="cartao painel-conexao" aria-labelledby="t-conexao">
      <div class="cartao-cabecalho">
        <h2 class="cartao-titulo" id="t-conexao">Conexão</h2>
        <div class="cabecalho-acoes">
          <div class="alternador alternador-periodo" role="group" aria-label="Período">
            ${(Object.keys(PERIODOS) as Periodo[]).map((p) => `<button type="button" data-periodo="${p}" aria-pressed="${p === periodoGrafico()}" title="${PERIODOS[p].nome}" aria-label="${PERIODOS[p].nome}">${PERIODOS[p].rotulo}</button>`).join('')}
          </div>
          <button class="botao-icone botao-config-grafico" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Configurar gráfico" title="Configurar gráfico">${ICONE.config}</button>
          <div class="menu-grafico" hidden>
            <div class="alternador alternador-icones" role="group" aria-label="Tipo de gráfico">
              <button type="button" data-tipo-grafico="linha" aria-label="Linha" title="Linha">${ICONE.grafLinha}</button>
              <button type="button" data-tipo-grafico="barras" aria-label="Barras" title="Barras">${ICONE.grafBarras}</button>
              <button type="button" data-tipo-grafico="blocos" aria-label="Blocos" title="Blocos">${ICONE.grafBlocos}</button>
            </div>
            <label class="ping-intervalo">Ping a cada
              <select id="s-intervalo-ping">
                ${OPCOES_PING_SEG.map((s) => `<option value="${s}" ${s === config.intervaloPingSeg ? 'selected' : ''}>${s} s</option>`).join('')}
              </select>
            </label>
          </div>
        </div>
      </div>
      <div id="painel-conexao"></div>
    </section>
    </div>


`;

  enquantoAberta(signal, aoIndicadores, () => {
    const { texto } = estadoSync();
    const s = ultimoStatus;
    $('.cartao-estado .ind-sync', tela).dataset.estado = estadoSync().estado;
    $('#s-titulo', tela).textContent = texto;
    $('#s-sub', tela).textContent = !config.completa ? 'Configure um servidor abaixo para sincronizar.' : config.servidor;
    $('#s-ultima', tela).textContent = s?.lastSyncedAt ? fmtData.format(s.lastSyncedAt) : 'Nunca';
    $('#s-pend', tela).textContent = qtdPendentes ? `${qtdPendentes} ${qtdPendentes === 1 ? 'alteração' : 'alterações'}` : 'Nada';
    const erro = s?.dataFlowStatus.downloadError ?? s?.dataFlowStatus.uploadError;
    $('#s-erro', tela).textContent = erro ? erro.message : 'Nenhum';
  });

  // "Permitir" pede a localização para o Wi-Fi
  $('#painel-conexao', tela).addEventListener('click', async (e) => {
    if ((e.target as HTMLElement).closest('[data-acao="permitir-wifi"]')) {
      await permitirLocalizacaoWifi();
      pintarIndicadores();
    }
  });
  tela.querySelectorAll<HTMLButtonElement>('[data-periodo]').forEach((b) =>
    b.addEventListener('click', () => {
      gravarLocal('periodoGrafico', b.dataset.periodo!);
      tela.querySelectorAll('[data-periodo]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      pintarIndicadores();
    })
  );
  // Engrenagem: tipo de gráfico (linha, barras, blocos) e intervalo do ping
  const botaoCfg = $<HTMLButtonElement>('.botao-config-grafico', tela);
  const menuCfg = $('.menu-grafico', tela);
  const pintarCfg = () =>
    menuCfg.querySelectorAll<HTMLButtonElement>('[data-tipo-grafico]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tipoGrafico === tipoGrafico())));
  botaoCfg.addEventListener('click', (e) => {
    e.stopPropagation();
    menuCfg.hidden = !menuCfg.hidden;
    botaoCfg.setAttribute('aria-expanded', String(!menuCfg.hidden));
    pintarCfg();
  });
  menuCfg.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tipo-grafico]');
    if (!b) return;
    gravarLocal('tipoGrafico', b.dataset.tipoGrafico!);
    pintarCfg();
    pintarIndicadores();
  });
  const fecharCfg = () => {
    menuCfg.hidden = true;
    botaoCfg.setAttribute('aria-expanded', 'false');
  };
  document.addEventListener('click', fecharCfg);
  signal.addEventListener('abort', () => document.removeEventListener('click', fecharCfg));
  pintarIndicadores();

  $<HTMLSelectElement>('#s-intervalo-ping', tela).addEventListener('change', (e) => {
    config.intervaloPingSeg = Number((e.target as HTMLSelectElement).value);
    reiniciarPing();
    toast(`Ping a cada ${config.intervaloPingSeg} s`);
    pintarIndicadores();
  });
  $<HTMLFormElement>('#form-config', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    config.salvar(String(f.get('servidor')), String(f.get('appKey')));
    config.pausada = false;
    await conectar();
    atualizarPendentes();
    toast('Configuração salva. Conectando…');
    reiniciarPing();
  });
};

const TEXTO_STATUS: Record<string, string> = {
  indisponivel: 'Só no app instalado',
  verificando: 'Verificando…',
  disponivel: 'Versão nova disponível',
  baixando: 'Baixando…',
  pronta: 'Baixada e conferida, pronta para uso',
  exige_apk: 'Esta versão precisa de APK novo',
  baixando_apk: 'Baixando o APK…',
  apk_pronto: 'APK baixado e conferido: toque em Instalar agora',
  atualizado: 'Você está na versão mais recente',
  offline: 'Sem internet',
  erro: 'Falha na verificação'
};

const telaAtualizacoes: Tela = (signal) => {
  definirTopo('Atualizações', { aba: 'atualizacoes' });
  const tela = $('#tela');
  tela.innerHTML = `
    <section class="cartao">
      <p class="rotulo">Versão instalada</p>
      <p class="versao-grande">${esc(ROTULO_VERSAO)}</p>
      <p class="estado-sub" id="a-status"></p>
      <div id="a-novidade"></div>
      <div class="progresso" id="a-progresso" hidden>
        <div class="barra" role="progressbar" aria-label="Progresso do download" aria-valuemin="0" aria-valuemax="100"><span></span></div>
        <p class="progresso-info"><span id="a-bytes"></span><span id="a-tempo"></span></p>
      </div>
      <div class="acoes acoes-cartao">
        <button class="botao botao-secundario" type="button" id="a-verificar">Verificar agora</button>
        <button class="botao botao-primario" type="button" id="a-baixar" hidden>Baixar agora</button>
        <button class="botao botao-primario" type="button" id="a-aplicar" hidden>Atualizar agora</button>
        <button class="botao botao-primario" type="button" id="a-baixar-apk" hidden>Baixar APK</button>
        <button class="botao botao-primario" type="button" id="a-instalar-apk" hidden>Instalar agora</button>
        <a class="botao botao-primario" id="a-apk" href="${PAGINA_APK}" target="_blank" rel="noopener" hidden>Baixar APK no navegador</a>
      </div>
      <p class="nota" id="a-ultima"></p>
    </section>

    <label class="opcao">
      <input type="checkbox" id="a-wifi" ${config.atualizarSoWifi ? 'checked' : ''} />
      <span>Baixar atualizações só no Wi-Fi</span>
    </label>

    <label class="opcao opcao-select">
      <span>Verificar atualizações</span>
      <select id="a-intervalo">
        ${OPCOES_INTERVALO_MIN.map((m) => `<option value="${m}" ${m === config.intervaloAtualizacaoMin ? 'selected' : ''}>${m ? `A cada ${m} min` : 'Só ao abrir'}</option>`).join('')}
      </select>
    </label>

    <h2 class="secao">Atualizações aplicadas neste aparelho</h2>
    <ul class="registros" id="a-aplicadas"></ul>
    <button class="botao botao-secundario botao-limpar" type="button" id="a-limpar">Limpar histórico</button>

    <h2 class="secao">Versões publicadas</h2>
    <ul class="registros" id="a-historico"></ul>`;

  const notas = (v: InfoVersao) =>
    v.notas?.length ? `<ul class="notas">${v.notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';

  // Listas mostram só as 3 mais recentes; "Ver mais" expande
  const expandidas = new Set<string>();
  const recentes = <T,>(lista: T[], nome: string) => (expandidas.has(nome) ? lista : lista.slice(0, 3));
  const verMais = (total: number, nome: string) =>
    total > 3 ? `<li class="ver-mais"><button type="button" data-expandir="${nome}">${expandidas.has(nome) ? 'Ver menos' : `Ver mais (${total - 3})`}</button></li>` : '';
  tela.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-expandir]');
    if (!b) return;
    const nome = b.dataset.expandir!;
    if (expandidas.has(nome)) expandidas.delete(nome);
    else expandidas.add(nome);
    pintar();
  });

  const pintar = () => {
    const a = atualizacao;
    const d = a.disponivel;
    const nova = d && Number(d.version) > Number(VERSAO) ? d : null;
    $('#a-status', tela).textContent = TEXTO_STATUS[a.status] + (a.status === 'erro' && a.erro ? `: ${a.erro}` : '');
    $('#a-novidade', tela).innerHTML = nova
      ? `<div class="novidade"><p><b>v${esc(nova.version)}</b> · ${tamanho(nova.exige_apk && nova.apk_tamanho ? nova.apk_tamanho : nova.tamanho)} para baixar${nova.exige_apk ? ' (APK)' : ''}${nova.data ? ` · publicada em ${esc(data(nova.data))}` : ''}</p>${notas(nova)}</div>`
      : '';

    const prog = $('#a-progresso', tela);
    const baixando = a.status === 'baixando' || a.status === 'baixando_apk';
    prog.hidden = !baixando;
    if (baixando) {
      const pct = a.progresso ?? 0;
      const barra = $('.barra', prog);
      barra.setAttribute('aria-valuenow', String(pct));
      $<HTMLElement>('.barra span', prog).style.width = `${pct}%`;
      const total = a.status === 'baixando_apk' ? nova?.apk_tamanho : nova?.tamanho;
      $('#a-bytes', tela).textContent = total ? `${tamanho((total * pct) / 100)} de ${tamanho(total)} (${pct}%)` : `${pct}%`;
      const decorrido = a.inicioDownload ? Date.now() - a.inicioDownload : 0;
      const restante = pct > 3 ? (decorrido * (100 - pct)) / pct : null;
      $('#a-tempo', tela).textContent = `${duracao(decorrido)} decorridos${restante != null ? ` · faltam ~${duracao(restante)}` : ''}`;
    }

    $<HTMLButtonElement>('#a-verificar', tela).disabled = ['verificando', 'baixando', 'baixando_apk', 'indisponivel'].includes(a.status);
    $<HTMLButtonElement>('#a-baixar', tela).hidden = a.status !== 'disponivel';
    $<HTMLButtonElement>('#a-aplicar', tela).hidden = a.status !== 'pronta';
    const comInstalador = instaladorDisponivel();
    $<HTMLButtonElement>('#a-baixar-apk', tela).hidden = !(a.status === 'exige_apk' && comInstalador);
    $<HTMLButtonElement>('#a-instalar-apk', tela).hidden = a.status !== 'apk_pronto';
    $<HTMLAnchorElement>('#a-apk', tela).hidden = !(a.status === 'exige_apk' && !comInstalador);
    const origem =
      a.fonte === 'github' ? ' · pela internet (GitHub)' : a.fonte === 'local' ? ' · sem internet, pelo servidor local' : '';
    $('#a-ultima', tela).textContent = a.ultimaVerificacao ? `Última verificação: ${fmtData.format(new Date(a.ultimaVerificacao))}${origem}` : '';

    $('#a-aplicadas', tela).innerHTML = a.aplicadas.length
      ? recentes(a.aplicadas, 'aplicadas')
          .map(
            (r) => `<li><p><b>v${esc(r.de)} → v${esc(r.para)}</b><span>${esc(data(r.aplicadaEm))}</span></p>
              <small>${tamanho(r.tamanho)} · download em ${duracao(r.duracaoDownloadMs)}${r.baixadaDe === 'local' ? ' pelo servidor local' : r.baixadaDe === 'github' ? ' pela internet' : ''}${r.duracaoAplicacaoMs != null ? ` · aplicação em ${duracao(r.duracaoAplicacaoMs)}` : ''}</small></li>`
          )
          .join('') + verMais(a.aplicadas.length, 'aplicadas')
      : `<li class="vazio">Nenhuma ainda</li>`;

    $('#a-historico', tela).innerHTML = a.historico.length
      ? recentes(a.historico, 'historico')
          .map(
            (v) => `<li class="${v.version === VERSAO ? 'atual' : ''}"><p><b>v${esc(v.version)}</b>${v.version === VERSAO ? '<em>instalada</em>' : ''}<span>${esc(data(v.data))}</span></p>
              <small>${tamanho(v.tamanho)}${v.exige_apk ? ' · exige APK' : ''}</small>${notas(v)}</li>`
          )
          .join('') + verMais(a.historico.length, 'historico')
      : `<li class="vazio">${atualizacao.status === 'indisponivel' ? 'Só no app instalado' : 'Nenhuma carregada'}</li>`;
  };

  enquantoAberta(signal, aoMudarAtualizacao, pintar);
  // Atualiza o tempo decorrido a cada segundo durante o download
  const relogio = setInterval(() => atualizacao.status === 'baixando' && pintar(), 1000);
  signal.addEventListener('abort', () => clearInterval(relogio));

  $('#a-verificar', tela).addEventListener('click', () => verificarAtualizacao());
  $('#a-baixar', tela).addEventListener('click', () => baixarAgora());
  $('#a-aplicar', tela).addEventListener('click', () => aplicarAgora());
  $('#a-baixar-apk', tela).addEventListener('click', () => baixarApkAgora());
  $('#a-instalar-apk', tela).addEventListener('click', instalarComAviso);
  $('#a-limpar', tela).addEventListener('click', () => {
    if (!atualizacao.aplicadas.length) return toast('O histórico já está vazio');
    if (!confirm('Apagar a lista de atualizações aplicadas neste aparelho? Não dá para desfazer.')) return;
    limparHistoricoAplicadas();
    toast('Histórico de atualizações apagado');
  });
  $<HTMLSelectElement>('#a-intervalo', tela).addEventListener('change', (e) => {
    config.intervaloAtualizacaoMin = Number((e.target as HTMLSelectElement).value);
    reagendarVerificacao();
    toast(config.intervaloAtualizacaoMin ? `Verificação a cada ${config.intervaloAtualizacaoMin} min` : 'Verificação só ao abrir o app');
  });
  $<HTMLInputElement>('#a-wifi', tela).addEventListener('change', (e) => {
    config.atualizarSoWifi = (e.target as HTMLInputElement).checked;
    if (!config.atualizarSoWifi && atualizacao.status === 'disponivel') baixarAgora();
  });
};

// ── roteamento ─────────────────────────────────────────────────────────
let abortAtual: AbortController | null = null;

// ── auditoria e lixeira ────────────────────────────────────────────────
interface RegistroAuditoria {
  id: number;
  tabela: string;
  registro_id: string;
  acao: string; // criou | editou | excluiu | restaurou | apagou
  campos: string[] | null;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  dispositivo: string | null;
  criado_em: string;
  produto_id: string | null;
  produto_nome: string | null;
  produto_unidade: string | null;
}

const ROTULO_CAMPO: Record<string, string> = { nome: 'nome', sku: 'código', unidade: 'unidade' };
const valorCampo = (v: unknown) => (v == null || v === '' ? '(vazio)' : `“${String(v)}”`);
const qtdMov = (q: unknown, un: string | null) => {
  const n = Number(q ?? 0);
  return `${n > 0 ? '+' : ''}${fmtQtd.format(n)} ${un ?? ''}`.trim();
};
const quem = (d: string | null) => (d ? config.nomeAparelho(d) : 'Alteração direta no banco');

function descreverAuditoria(r: RegistroAuditoria): string {
  const dados = r.depois ?? r.antes ?? {};
  if (r.tabela === 'produtos') {
    if (r.acao === 'criou') return 'Cadastrou o produto';
    if (r.acao === 'excluiu') return 'Excluiu o produto';
    if (r.acao === 'restaurou') return 'Restaurou o produto';
    if (r.acao === 'apagou') return 'Apagou o produto do banco';
    const mudancas = (r.campos ?? [])
      .filter((c) => c !== 'excluido_em')
      .map((c) => `${ROTULO_CAMPO[c] ?? c}: ${valorCampo(r.antes?.[c])} → ${valorCampo(r.depois?.[c])}`);
    return `Editou ${mudancas.join('; ') || 'o cadastro'}`;
  }
  const q = qtdMov(dados.quantidade, r.produto_unidade);
  const tipo = dados.tipo === 'saida' ? 'saída' : 'entrada';
  if (r.acao === 'criou') return `Registrou ${tipo} de ${q}`;
  if (r.acao === 'excluiu') return `Excluiu o movimento de ${q}`;
  if (r.acao === 'restaurou') return `Restaurou o movimento de ${q}`;
  if (r.acao === 'apagou') return `Apagou do banco o movimento de ${q}`;
  return `Alterou o movimento de ${q} (${(r.campos ?? []).join(', ')})`;
}

function abasAuditoria(ativa: 'alteracoes' | 'lixeira' | 'tabelas') {
  return `<nav class="segmentos" aria-label="Auditoria">
    <a href="#/auditoria" ${ativa === 'alteracoes' ? 'aria-current="page"' : ''}>Alterações</a>
    <a href="#/lixeira" ${ativa === 'lixeira' ? 'aria-current="page"' : ''}>Lixeira</a>
    <a href="#/tabelas" ${ativa === 'tabelas' ? 'aria-current="page"' : ''}>Tabelas</a>
  </nav>`;
}

/** Trilha de auditoria do servidor: quem criou, editou, excluiu ou restaurou cada registro. */
const telaAuditoria: Tela = (signal, produtoInicial = '') => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('alteracoes')}
    <div class="filtros">
      <label>Produto<select id="f-produto"><option value="">Todos</option></select></label>
      <label>Aparelho<select id="f-aparelho"><option value="">Todos</option></select></label>
    </div>
    <p class="nota" id="aud-estado"></p>
    <ul class="auditoria" aria-label="Alterações"></ul>`;

  const selProduto = $<HTMLSelectElement>('#f-produto', tela);
  const selAparelho = $<HTMLSelectElement>('#f-aparelho', tela);
  const aparelhos = new Set<string>([config.dispositivo]);

  const pintarAparelhos = () => {
    const atual = selAparelho.value;
    selAparelho.innerHTML =
      `<option value="">Todos</option>` +
      [...aparelhos].map((d) => `<option value="${esc(d)}">${esc(config.nomeAparelho(d))}</option>`).join('');
    selAparelho.value = atual;
  };

  const carregar = async () => {
    const estado = $('#aud-estado', tela);
    const ul = $('.auditoria', tela);
    if (!config.completa) {
      estado.textContent = 'Sem servidor configurado';
      ul.innerHTML = '';
      return;
    }
    estado.textContent = 'Carregando…';
    const q = new URLSearchParams({ limite: '200' });
    if (selProduto.value) q.set('produto', selProduto.value);
    if (selAparelho.value) q.set('dispositivo', selAparelho.value);
    try {
      const { registros } = await consultarApi<{ registros: RegistroAuditoria[] }>(`/api/auditoria?${q}`);
      if (signal.aborted) return;
      registros.forEach((r) => r.dispositivo && aparelhos.add(r.dispositivo));
      pintarAparelhos();
      estado.textContent = registros.length
        ? `${registros.length} ${registros.length > 1 ? 'alterações' : 'alteração'} (mais recentes primeiro)`
        : 'Nenhuma alteração';
      ul.innerHTML = registros
        .map(
          (r) => `
          <li class="aud aud-${esc(r.acao)}">
            <p class="aud-acao">${esc(descreverAuditoria(r))}</p>
            <p class="aud-info">${r.produto_nome ? `<a href="#/produto/${esc(r.produto_id)}">${esc(r.produto_nome)}</a> · ` : ''}${esc(quem(r.dispositivo))} · ${esc(fmtData.format(new Date(r.criado_em)))}</p>
          </li>`
        )
        .join('');
    } catch (err) {
      if (signal.aborted) return;
      estado.textContent = `Sem conexão com o servidor`;
    }
  };

  repo.todosProdutos().then((lista) => {
    if (signal.aborted) return;
    selProduto.innerHTML =
      `<option value="">Todos</option>` +
      lista.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}${p.excluido_em ? ' (excluído)' : ''}</option>`).join('');
    selProduto.value = produtoInicial;
    carregar();
  });
  selProduto.addEventListener('change', carregar);
  selAparelho.addEventListener('change', carregar);
};

/** Lixeira: produtos e movimentos excluídos, com opção de restaurar (dados locais, funciona offline). */
const telaLixeira: Tela = (signal) => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('lixeira')}
    <h3 class="secao">Produtos excluídos</h3>
    <ul class="lixeira" id="lx-produtos"></ul>
    <h3 class="secao">Movimentos excluídos</h3>
    <ul class="lixeira" id="lx-movs"></ul>
`;

  repo.observarExcluidos(({ produtos, movimentos }) => {
    $('#lx-produtos', tela).innerHTML = produtos.length
      ? produtos
          .map(
            (p) => `
          <li class="lx">
            <span class="lx-info"><b>${esc(p.nome)}</b>
              <small>Excluído em ${esc(data(p.excluido_em))} · ${p.movimentos} ${p.movimentos === 1 ? 'movimento' : 'movimentos'} · saldo ${esc(fmtQtd.format(p.saldo))} ${esc(p.unidade)}</small></span>
            <a class="botao botao-secundario lx-restaurar" href="#/restaurar/${esc(p.id)}">${ICONE.restaurar}Restaurar…</a>
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum produto excluído.</li>`;
    $('#lx-movs', tela).innerHTML = movimentos.length
      ? movimentos
          .map(
            (m) => `
          <li class="lx">
            <span class="lx-info"><b>${esc(qtdMov(m.quantidade, m.produto_unidade))}</b> · ${esc(m.produto_nome ?? 'Produto desconhecido')}${m.produto_excluido ? ' (produto excluído)' : ''}
              <small>Registrado em ${esc(data(m.criado_em))} por ${esc(config.nomeAparelho(m.dispositivo_id))} · excluído em ${esc(data(m.excluido_em))}${m.excluido_por ? ` por ${esc(config.nomeAparelho(m.excluido_por))}` : ''}</small></span>
            ${m.produto_excluido
              ? `<a class="botao botao-secundario lx-restaurar" href="#/restaurar/${esc(m.produto_id)}">${ICONE.restaurar}Pelo produto…</a>`
              : `<button class="botao botao-secundario lx-restaurar" type="button" data-tipo="movimento" data-id="${esc(m.id)}">${ICONE.restaurar}Restaurar</button>`}
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum movimento excluído.</li>`;
  }, signal);

  tela.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.lx-restaurar');
    if (!b?.dataset.id) return;
    b.disabled = true;
    if (b.dataset.tipo === 'produto') await repo.restaurarProduto(b.dataset.id);
    else await repo.restaurarMovimento(b.dataset.id);
    toast(b.dataset.tipo === 'produto' ? 'Produto restaurado' : 'Movimento restaurado');
  });
};

/**
 * Restaurar produto: lista os movimentos excluídos do produto para escolher quais voltam.
 * Vêm marcados os que foram excluídos junto com o produto; os excluídos antes, desmarcados.
 */
const telaRestaurar: Tela = async (signal, id) => {
  definirTopo('Restaurar produto', { voltar: true });
  const tela = $('#tela');
  tela.innerHTML = `<p class="nota">Carregando…</p>`;
  const { produto, movimentos } = await repo.produtoParaRestaurar(id);
  if (signal.aborted) return;
  if (!produto) {
    tela.innerHTML = `<p class="vazio">Produto não encontrado neste aparelho.</p>`;
    return;
  }
  const un = produto.unidade ?? '';
  const ativos = movimentos.filter((m) => !m.excluido_em);
  const excluidos = movimentos.filter((m) => m.excluido_em);
  const saldoAtivo = ativos.reduce((s, m) => s + (m.quantidade ?? 0), 0);
  const juntos = excluidos.filter((m) => Number(m.excluido_com_produto) === 1).length;

  tela.innerHTML = `
    <section class="rs-resumo cartao">
      <h2>${esc(produto.nome)}</h2>
      <p>${produto.excluido_em ? `Excluído em ${esc(data(produto.excluido_em))}` : 'Este produto não está excluído'} · ${ativos.length} ${ativos.length === 1 ? 'movimento ativo' : 'movimentos ativos'}</p>
      <p>Saldo após restaurar</p>
      <p class="rs-saldo"><span id="rs-saldo"></span> ${esc(un)}</p>
    </section>
    <h3 class="secao">Movimentos excluídos: escolha quais restaurar</h3>
    ${excluidos.length
      ? `<p class="nota">${juntos ? `Marcamos os ${juntos === 1 ? '1 movimento excluído' : `${juntos} movimentos excluídos`} junto com o produto.` : 'Nenhum movimento foi excluído junto com o produto.'} Os excluídos antes vêm desmarcados.</p>
         <div class="rs-acoes-lista">
           <button class="botao botao-secundario" type="button" id="rs-todos">Marcar todos</button>
           <button class="botao botao-secundario" type="button" id="rs-nenhum">Desmarcar todos</button>
           <button class="botao botao-secundario" type="button" id="rs-sugeridos">Sugeridos</button>
         </div>`
      : ''}
    <ul class="rs-lista">
      ${excluidos.length
        ? excluidos
            .map((m) => {
              const q = m.quantidade ?? 0;
              const junto = Number(m.excluido_com_produto) === 1;
              return `
              <li><label class="rs-item">
                <input type="checkbox" value="${esc(m.id)}" data-q="${q}" data-sugerido="${junto ? 1 : 0}" ${junto ? 'checked' : ''} />
                <span class="lx-info"><b class="${q < 0 ? 'negativo' : ''}">${q > 0 ? '+' : ''}${esc(fmtQtd.format(q))} ${esc(un)}</b>${junto ? '<span class="rs-tag">excluído com o produto</span>' : ''}
                  <small>Registrado em ${esc(data(m.criado_em))} por ${esc(config.nomeAparelho(m.dispositivo_id))}${m.observacao ? ` · ${esc(m.observacao)}` : ''}</small>
                  <small>Excluído em ${esc(data(m.excluido_em))}${m.excluido_por ? ` por ${esc(config.nomeAparelho(m.excluido_por))}` : ''}</small></span>
              </label></li>`;
            })
            .join('')
        : `<li class="vazio">Nenhum movimento excluído deste produto.</li>`}
    </ul>
    <div class="rs-rodape">
      <a class="botao botao-secundario" href="#/lixeira">Cancelar</a>
      <button class="botao botao-primario" type="button" id="rs-confirmar"></button>
    </div>`;

  const caixas = () => [...tela.querySelectorAll<HTMLInputElement>('.rs-item input')];
  const pintar = () => {
    const marcadas = caixas().filter((c) => c.checked);
    const saldo = saldoAtivo + marcadas.reduce((s, c) => s + Number(c.dataset.q), 0);
    const el = $('#rs-saldo', tela);
    el.textContent = fmtQtd.format(saldo);
    el.classList.toggle('negativo', saldo < 0);
    $('#rs-confirmar', tela).textContent = marcadas.length
      ? `Restaurar produto e ${marcadas.length} ${marcadas.length === 1 ? 'movimento' : 'movimentos'}`
      : 'Restaurar só o produto';
  };
  tela.addEventListener('change', pintar);
  const marcar = (fn: (c: HTMLInputElement) => boolean) => {
    caixas().forEach((c) => (c.checked = fn(c)));
    pintar();
  };
  tela.querySelector('#rs-todos')?.addEventListener('click', () => marcar(() => true));
  tela.querySelector('#rs-nenhum')?.addEventListener('click', () => marcar(() => false));
  tela.querySelector('#rs-sugeridos')?.addEventListener('click', () => marcar((c) => c.dataset.sugerido === '1'));
  $('#rs-confirmar', tela).addEventListener('click', async (e) => {
    (e.target as HTMLButtonElement).disabled = true;
    const ids = caixas().filter((c) => c.checked).map((c) => c.value);
    await repo.restaurarProduto(id, ids);
    toast(ids.length ? `Produto e ${ids.length} ${ids.length === 1 ? 'movimento restaurados' : 'movimentos restaurados'}` : 'Produto restaurado');
    location.replace(`#/produto/${id}`);
  });
  pintar();
};

/** Tabelas do banco local deste aparelho, com todas as colunas e valores (funciona offline). */
const TABELAS = ['produtos', 'movimentacoes'] as const;
const telaTabelas: Tela = async (signal, escolhida = '') => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tabela = (TABELAS as readonly string[]).includes(escolhida) ? escolhida : TABELAS[0];
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('tabelas')}
    <div class="filtros"><label>Tabela<select id="t-tabela">${TABELAS.map((t) => `<option ${t === tabela ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <p class="nota" id="t-info">Carregando…</p>
    <div class="tabela-rolagem"><table class="tabela-dados"></table></div>`;
  $<HTMLSelectElement>('#t-tabela', tela).addEventListener('change', (e) => location.replace(`#/tabelas/${(e.target as HTMLSelectElement).value}`));
  // As tabelas do PowerSync são views (sem rowid): ordena pela data de criação
  let linhas: Record<string, unknown>[];
  let total: { n: number };
  try {
    linhas = await db.getAll<Record<string, unknown>>(`SELECT * FROM ${tabela} ORDER BY criado_em DESC LIMIT 500`);
    total = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabela}`);
  } catch (err) {
    if (!signal.aborted) $('#t-info', tela).textContent = `Não foi possível ler a tabela: ${(err as Error)?.message ?? err}`;
    return;
  }
  if (signal.aborted) return;
  const colunas = linhas.length ? Object.keys(linhas[0]) : [];
  $('#t-info', tela).textContent = `${total.n} ${total.n === 1 ? 'linha' : 'linhas'}${total.n > 500 ? ' (mostrando as 500 mais recentes)' : ''}`;
  $('.tabela-dados', tela).innerHTML = linhas.length
    ? `<thead><tr>${colunas.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
       <tbody>${linhas.map((l) => `<tr>${colunas.map((c) => `<td>${l[c] == null ? '<i>null</i>' : esc(l[c])}</td>`).join('')}</tr>`).join('')}</tbody>`
    : `<tbody><tr><td>Tabela vazia.</td></tr></tbody>`;
};

function rotear() {
  abortAtual?.abort();
  abortAtual = new AbortController();
  const [, rota, param] = (location.hash.replace(/^#/, '') || '/').split('/');
  document.getElementById('tela')?.scrollTo(0, 0);
  if (rota === 'produto' && param) telaProduto(abortAtual.signal, param);
  else if (rota === 'novo') telaNovo(abortAtual.signal);
  else if (rota === 'sync' || rota === 'config') telaSync(abortAtual.signal);
  else if (rota === 'atualizacoes') telaAtualizacoes(abortAtual.signal);
  else if (rota === 'auditoria') telaAuditoria(abortAtual.signal, param ?? '');
  else if (rota === 'lixeira') telaLixeira(abortAtual.signal);
  else if (rota === 'tabelas') telaTabelas(abortAtual.signal, param ?? '');
  else if (rota === 'restaurar' && param) telaRestaurar(abortAtual.signal, param);
  else telaEstoque(abortAtual.signal);
}

export function iniciarUI() {
  montarEstrutura();
  db.registerListener({
    statusChanged: (s) => {
      ultimoStatus = s;
      atualizarPendentes();
    }
  });
  aoRejeitar((r) =>
    toast(`${r.length} alteração${r.length > 1 ? 'ões recusadas' : ' recusada'} pelo servidor: ${r[0].motivo}`, 'erro')
  );
  aoMudarConexao(reiniciarPing);

  // Menu do perfil: versão, Atualizações, Auditoria e tema
  const botaoPerfil = $<HTMLButtonElement>('.botao-perfil');
  const menu = $('.menu-perfil');
  const pintarTema = () =>
    menu.querySelectorAll<HTMLButtonElement>('[data-tema]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tema === config.tema)));
  const abrirMenu = (abrir: boolean) => {
    menu.hidden = !abrir;
    botaoPerfil.setAttribute('aria-expanded', String(abrir));
    if (abrir) pintarTema();
  };
  botaoPerfil.addEventListener('click', (e) => {
    e.stopPropagation();
    abrirMenu(menu.hidden);
  });
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    const alvo = e.target as HTMLElement;
    const tema = alvo.closest<HTMLButtonElement>('[data-tema]');
    if (tema) {
      config.tema = tema.dataset.tema as 'auto' | 'claro' | 'escuro';
      pintarTema();
    } else if (alvo.closest('a')) abrirMenu(false);
  });
  document.addEventListener('click', () => !menu.hidden && abrirMenu(false));
  window.addEventListener('hashchange', () => abrirMenu(false));
  document.addEventListener('visibilitychange', () => !document.hidden && medirPing());
  // Wi-Fi e internet a cada 5 s com o app aberto: ícone do topo, cartão Conexão e histórico
  const medirRede = async () => {
    if (document.hidden) return;
    const comWifi = conexao.tipo === 'wifi';
    await Promise.all([comWifi ? lerWifi() : Promise.resolve(), conexao.online ? medirInternet() : Promise.resolve()]);
    if (comWifi && rede.wifi) registrar('wifi', rede.wifi.rssi != null && rede.wifi.rssi > -127 ? rede.wifi.rssi : null);
    if (conexao.online) registrar('internet', rede.internet.falhou ? null : rede.internet.ms);
    pintarIndicadores();
  };
  medirRede();
  setInterval(medirRede, INTERVALO_REDE);
  // Download/upload com o servidor a cada minuto (o primeiro logo depois de abrir)
  setTimeout(medirVelocidadeServidor, 4000);
  setInterval(medirVelocidadeServidor, 60e3);
  aoMudarConexao(() => {
    velocidade.indisponivel = false;
    velocidade.bytes = 256 * 1024;
  });
  // Simulador: o botão "Ficar offline" de cada aparelho pausa a sincronização dele (só na versão web)
  if (config.simulado) {
    window.addEventListener('message', async (e) => {
      if (e.origin !== location.origin || e.data?.tipo !== 'offline') return;
      config.pausada = Boolean(e.data.valor);
      await conectar();
      reiniciarPing();
      atualizarPendentes();
    });
  }
  aoMudarAtualizacao(pintarIndicadores);
  setInterval(atualizarPendentes, 3000);
  window.addEventListener('hashchange', rotear);
  rotear();
  atualizarPendentes();
  medirPing();
}
