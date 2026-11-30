import type { SyncStatus } from '@powersync/web';
import { db, conectar, aoRejeitar, testarServidor, consultarApi, postarApi } from './db/database';
import { lerTrafego, fmtBytes, trafegoTotal, recebidosSync } from './trafego';
import { historicoSync, registrarSync, aoMudarHistoricoSync, pendentesServidor, marcarNoServidor } from './historicoSync';
import { procurarServidor, lembrarServidor } from './descoberta';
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
import { rede, lerWifi, permitirLocalizacaoWifi, medirInternet, estimativaConexao } from './rede';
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
 * Ícone único do topo: só as barras de sinal do servidor. Barras acesas pelo ping (4 = rápido,
 * 0 = sem resposta/offline), na cor da qualidade; o ping exato fica no título e na aba Sincronização.
 */
const iconeBarras = (acesas: number) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">${[
    ['M4 20v-3', 1],
    ['M9.33 20v-7', 2],
    ['M14.67 20v-11', 3],
    ['M20 20v-15', 4]
  ]
    .map(([d, n]) => `<path d="${d}"${Number(n) > acesas ? ' opacity=".25"' : ''}/>`)
    .join('')}</svg>`;
const barrasPing = (ms: number) => (ms < 100 ? 4 : ms < 250 ? 3 : ms < 500 ? 2 : 1);


// ── estrutura: topo, conteúdo e abas ───────────────────────────────────
function montarEstrutura() {
  $('#app').innerHTML = `
    <header class="topo">
      <a class="voltar" href="#/" aria-label="Voltar" hidden>${ICONE.voltar}</a>
      <h1 class="titulo">Estoque</h1>
      <a class="ind ind-sync ind-conexao" href="#/sync"><span class="icone-conexao">${iconeBarras(0)}</span><span class="selo" hidden></span></a>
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
/** Wi-Fi e ping da internet (GitHub): a cada config.intervaloInternetSeg com o app aberto. */
let timerRede: ReturnType<typeof setInterval> | undefined;
let reagendarRede = () => {};
const MAX_PING = 60;
/** medicoes: só os valores ok (média); serie: cada medição, null = sem resposta (gráfico). */
const ping = { ms: null as number | null, media: null as number | null, falhou: false, medicoes: [] as number[], serie: [] as (number | null)[], tempos: [] as number[] };
let timerPing: ReturnType<typeof setTimeout> | undefined;
let medindo = false;

const pingAtivo = () => Boolean(config.servidor) && !config.pausada && conexao.online;
const nivelPing = (ms: number) => (ms < 150 ? 'bom' : ms < 500 ? 'lento' : 'ruim');

interface MinutoPing { t: number; n: number; f: number; soma: number; min: number; max: number }
type Metrica = 'servidor' | 'internet' | 'wifi' | 'download' | 'upload';
/** Unidade e o que é "pior": maior ping (ms) ou sinal mais fraco (dBm). Download/upload: bytes trafegados pelo app (B, somados). */
const METRICAS: Record<Metrica, { nome: string; chave: string; unidade: string; piorMaior: boolean }> = {
  servidor: { nome: 'Servidor', chave: 'historicoPing', unidade: 'ms', piorMaior: true },
  wifi: { nome: 'Wi-Fi', chave: 'historicoWifi', unidade: 'dBm', piorMaior: false },
  internet: { nome: 'Internet', chave: 'historicoInternet', unidade: 'ms', piorMaior: true },
  download: { nome: 'Download', chave: 'historicoRecebido', unidade: 'B', piorMaior: true },
  upload: { nome: 'Upload', chave: 'historicoEnviado', unidade: 'B', piorMaior: true }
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

/** Qualidade de um valor: ping (ms) ou sinal do Wi-Fi (dBm). */
function nivelMetrica(m: Metrica, v: number): 'bom' | 'lento' | 'ruim' {
  if (m === 'wifi') return v >= -60 ? 'bom' : v >= -72 ? 'lento' : 'ruim';
  return v < 150 ? 'bom' : v < (m === 'internet' ? 400 : 500) ? 'lento' : 'ruim';
}

const fmtNum = (v: number, _unidade: string) => String(Math.round(v));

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

/** Faixas do gráfico de Conexão: pings juntos (ms) e dados trafegados juntos (download/upload). */
const FAIXAS: Metrica[][] = [['servidor', 'internet'], ['download', 'upload']];

/** Valor atual de uma métrica (ou o motivo de não ter), para a direita da faixa. */
function valorAtual(m: Metrica): { texto: string; nivel: string } {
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
const BLOCOS_POR_PERIODO: Record<Periodo, number> = { m: 20, h: 20, d: 24, s: 28, me: 30 };

/**
 * Zoom do gráfico: janela de tempo escolhida com pinça/roda/arrastar (null = período inteiro,
 * acompanhando o agora). A resolução se ajusta à janela, usando a fonte mais fina disponível.
 */
let zoomGrafico: { inicio: number; fim: number } | null = null;
/** Última janela desenhada (para converter a posição do dedo em horário). */
let janelaDesenhada = { inicio: 0, fim: 1 };
const ZOOM_MIN = 10e3, ZOOM_MAX = 31 * 86400e3;
const GX0 = 50, GX1 = 298, GL = 300;

/** Bytes por segundo nos últimos 5 s (valor "atual" de download/upload). */
function taxaRecente(m: Metrica) {
  const desde = Date.now() - 5000;
  return segundos[m].reduce((a, p) => a + (p.t >= desde ? (p.v ?? 0) : 0), 0) / 5;
}

function janelaGrafico(periodo: Periodo, tipo: TipoGrafico) {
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

function graficoConexao(periodo: Periodo, tipo: TipoGrafico) {
  const { inicio, fim, passo, fonte, zoom } = janelaGrafico(periodo, tipo);
  janelaDesenhada = { inicio, fim };
  const janela = fim - inicio;
  const nome = zoom ? 'trecho ampliado' : PERIODOS[periodo].nome;
  const L = GL, xi = GX0, xf = GX1, colunas = Math.round(janela / passo);
  const larg = (xf - xi) / colunas;
  const w = Math.max(larg - (larg > 3 ? 1 : 0.3), 0.6);
  // Blocos: lado do quadrado = largura da coluna; linhas a no mínimo 10 de distância (cabe o rótulo)
  const passoLinha = Math.max(w + 1, 10);
  const hFaixa = tipo === 'blocos' ? 2 * passoLinha - (passoLinha - w) : 32, gap = 9;
  const x = (i: number) => xi + i * larg;
  const resumos: string[] = [];
  const cartoes: { m: Metrica; cor: number; atual: { texto: string; nivel: string }; media: string; total: string }[] = [];
  const faixas = FAIXAS.map((series, k) => {
    const topo = 2 + k * (hFaixa + gap);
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
    // Rótulo (na cor da série) à esquerda; valores atual e médio vão para os mini cards
    const linhas =
      tipo === 'blocos'
        ? series.map((_, s) => topo + s * passoLinha + w / 2 + 3)
        : series.length === 1 ? [topo + hFaixa / 2 + 3] : series.map((_, s) => topo + hFaixa / 2 - 2 + s * 10);
    const rotulos = series
      .map((m, s) => {
        const atual = vol ? { texto: `${fmtBytes(taxaRecente(m))}/s`, nivel: '' } : valorAtual(m);
        const tot = dados[s].tot;
        const media = vol
          ? `${fmtBytes((totais[m] ?? 0) / Math.max((Math.min(fim, Date.now()) - inicio) / 1000, 1))}/s`
          : tot.n ? `${fmtNum(tot.soma / tot.n, unidade)} ${unidade}` : '—';
        cartoes.push({ m, cor: series.length > 1 ? s + 1 : 1, atual, media, total: vol ? fmtBytes(totais[m] ?? 0) : '' });
        return `<text x="0" y="${linhas[s]}" class="bs-rotulo${series.length > 1 ? ` bs-s-${s + 1}` : ''}">${METRICAS[m].nome}</text>`;
      })
      .join('');
    return `${tipo === 'blocos' ? '' : `<line x1="${xi}" x2="${xf}" y1="${base}" y2="${base}" class="bs-eixo"/>`}${corpo}${rotulos}`;
  }).join('');
  const A = 2 + FAIXAS.length * (hFaixa + gap) - gap + 2;
  const hora = (t: number) =>
    new Date(t).toLocaleString('pt-BR', passo < 60e3 ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : passo < 3600e3 ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit' });
  const fimTxt = !zoom || fim >= Date.now() ? 'agora' : hora(fim);
  const avisoZoom = zoom ? `<button type="button" class="bs-zoom" data-acao="zoom-reset" title="Voltar ao período inteiro">Ampliado · ${hora(inicio)}–${fimTxt} <b aria-hidden="true">✕</b></button>` : '';
  // Mini cards: valor atual (na cor da qualidade) e média do período de cada série
  const minicards = `<div class="minicards">${cartoes
    .map(
      (c) => `<div class="minicard"><span class="minicard-nome"><i class="bs-cor-${c.cor}"></i>${METRICAS[c.m].nome}</span>
        <b class="minicard-atual${c.atual.nivel ? ` nv-${c.atual.nivel}` : ''}">${c.atual.texto}</b>
        <span class="minicard-media">média ${c.media}${c.total ? ` · ${c.total}` : ''}</span></div>`
    )
    .join('')}</div>`;
  return `${minicards}${avisoZoom}<svg class="bs-grafico bs-grafico-unico" viewBox="0 0 ${L} ${A}" role="img" aria-label="Conexão, ${nome}. ${resumos.join('. ')}. Pinça ou roda do mouse para ampliar, arraste para mover, toque duplo para voltar.">${faixas}</svg>
    <p class="bs-legenda bs-eixo-tempo bs-eixo-unico"><span>${hora(inicio)}</span><span>${fimTxt}</span></p>`;
}

const NOME_PERIODO: Record<Periodo, string> = { m: 'Minuto', h: 'Hora', d: 'Dia', s: 'Semana', me: 'Mês' };

/**
 * Zoom do gráfico de Conexão: pinça (dois dedos) ou roda do mouse amplia em torno do ponto,
 * arrastar move no tempo, toque duplo volta ao período inteiro.
 */
function ativarZoomGrafico(painel: HTMLElement, signal: AbortSignal) {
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

function conteudoBalao() {
  // Os valores atuais ficam no próprio gráfico (Ping e Dados); o sinal do Wi-Fi só no ícone do topo
  return graficoConexao(periodoGrafico(), tipoGrafico());
}

let falhasSeguidas = 0;
let servidorLembrado = false;
let ultimaDescoberta = 0;
/** Progresso da busca, para o botão "Procurar servidor" (null = parada). */
let progressoDescoberta: { feitos: number; total: number } | null = null;

/**
 * Procura o servidor na rede local (ver descoberta.ts) e, se achar em outro endereço, passa a
 * usá-lo. Automática no máximo a cada 2 min; `manual` ignora esse limite e avisa o resultado.
 */
async function descobrirServidor(manual = false) {
  if (config.simulado || !conexao.online || progressoDescoberta) return;
  if (!manual && Date.now() - ultimaDescoberta < 2 * 60e3) return;
  ultimaDescoberta = Date.now();
  progressoDescoberta = { feitos: 0, total: 1 };
  aoProgressoDescoberta();
  const achado = await procurarServidor(config.servidor, (feitos, total) => {
    progressoDescoberta = { feitos, total };
    aoProgressoDescoberta();
  });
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
  toast(`Servidor encontrado em ${new URL(achado).host}${config.appKey ? '' : '. Falta a chave do app'}`);
  const campo = document.querySelector<HTMLInputElement>('#form-config [name="servidor"]');
  if (campo) campo.value = achado;
  await conectar();
  atualizarPendentes();
  reiniciarPing();
}
let aoProgressoDescoberta = () => {};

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
function reiniciarPing() {
  Object.assign(ping, { ms: null, media: null, falhou: false, medicoes: [], serie: [], tempos: [] });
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

function pintarIndicadores() {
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
      <details class="log-sync">
        <summary>Histórico de sincronização <small id="s-log-resumo"></small></summary>
        <ul class="log-sync-lista" id="s-log"></ul>
      </details>
      <details class="editar-servidor" ${config.completa ? '' : 'open'}>
        <summary>${config.completa ? 'Editar servidor' : 'Configurar servidor'}</summary>
        <form class="formulario" id="form-config">
          <label>Endereço do servidor
            <input name="servidor" type="url" inputmode="url" required placeholder="http://192.168.0.10" value="${esc(config.servidor)}" />
          </label>
          <button class="botao" type="button" id="b-procurar-servidor">Procurar servidor na rede</button>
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
          <select class="seletor-periodo" id="s-periodo" aria-label="Período do gráfico">
            ${(Object.keys(PERIODOS) as Periodo[]).map((p) => `<option value="${p}" ${p === periodoGrafico() ? 'selected' : ''}>${NOME_PERIODO[p]}</option>`).join('')}
          </select>
          <button class="botao-icone botao-config-grafico" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Configurar gráfico" title="Configurar gráfico">${ICONE.config}</button>
          <div class="menu-grafico" hidden>
            <div class="alternador alternador-icones" role="group" aria-label="Tipo de gráfico">
              <button type="button" data-tipo-grafico="linha" aria-label="Linha" title="Linha">${ICONE.grafLinha}</button>
              <button type="button" data-tipo-grafico="barras" aria-label="Barras" title="Barras">${ICONE.grafBarras}</button>
              <button type="button" data-tipo-grafico="blocos" aria-label="Blocos" title="Blocos">${ICONE.grafBlocos}</button>
            </div>
            <label class="ping-intervalo">Ping do servidor a cada
              <select id="s-intervalo-ping">
                ${OPCOES_PING_SEG.map((s) => `<option value="${s}" ${s === config.intervaloPingSeg ? 'selected' : ''}>${s} s</option>`).join('')}
              </select>
            </label>
            <label class="ping-intervalo">Ping da internet a cada
              <select id="s-intervalo-internet">
                ${OPCOES_PING_SEG.map((s) => `<option value="${s}" ${s === config.intervaloInternetSeg ? 'selected' : ''}>${s} s</option>`).join('')}
              </select>
            </label>
          </div>
        </div>
      </div>
      <div id="painel-conexao"></div>
    </section>
    </div>


`;

  // Log de sincronização: envios e recebimentos com os bytes transferidos
  const pintarLog = () => {
    const hoje = new Date().toDateString();
    const deHoje = historicoSync.filter((e) => new Date(e.t).toDateString() === hoje);
    const soma = (tipo: string) => deHoje.filter((e) => e.tipo === tipo).reduce((a, e) => a + e.bytes, 0);
    $('#s-log-resumo', tela).textContent = deHoje.length ? `hoje ↓ ${fmtBytes(soma('recebido'))} · ↑ ${fmtBytes(soma('enviado'))}` : '';
    $('#s-log', tela).innerHTML = historicoSync.length
      ? historicoSync
          .map(
            (e) => `<li class="log-${e.tipo}"><span class="log-seta" aria-hidden="true">${e.tipo === 'enviado' ? '↑' : '↓'}</span>
              <span class="log-txt">${
                e.tipo === 'enviado'
                  ? `Enviou ${e.ops ?? 0} ${e.ops === 1 ? 'alteração' : 'alterações'}${e.recusadas ? ` (${e.recusadas} recusada${e.recusadas > 1 ? 's' : ''})` : ''}`
                  : 'Recebeu dados do servidor'
              }<small>${esc(fmtData.format(new Date(e.t)))}</small></span><b>${fmtBytes(e.bytes)}</b></li>`
          )
          .join('')
      : '<li class="log-vazio">Nenhuma sincronização registrada ainda.</li>';
  };
  pintarLog();
  const pararLog = aoMudarHistoricoSync(pintarLog);
  signal.addEventListener('abort', () => pararLog());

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

  // "Permitir" pede a localização para o Wi-Fi; "Ampliado ✕" volta ao período inteiro
  const painelCx = $('#painel-conexao', tela);
  painelCx.addEventListener('click', async (e) => {
    const alvo = e.target as HTMLElement;
    if (alvo.closest('[data-acao="zoom-reset"]')) {
      zoomGrafico = null;
      pintarIndicadores();
    } else if (alvo.closest('[data-acao="permitir-wifi"]')) {
      await permitirLocalizacaoWifi();
      pintarIndicadores();
    }
  });
  ativarZoomGrafico(painelCx, signal);
  $<HTMLSelectElement>('#s-periodo', tela).addEventListener('change', (e) => {
    gravarLocal('periodoGrafico', (e.target as HTMLSelectElement).value);
    zoomGrafico = null;
    pintarIndicadores();
  });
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
    toast(`Ping do servidor a cada ${config.intervaloPingSeg} s`);
    pintarIndicadores();
  });
  $<HTMLSelectElement>('#s-intervalo-internet', tela).addEventListener('change', (e) => {
    config.intervaloInternetSeg = Number((e.target as HTMLSelectElement).value);
    reagendarRede();
    toast(`Ping da internet a cada ${config.intervaloInternetSeg} s`);
  });
  // Procurar servidor: varre a rede local e mostra o progresso no próprio botão
  const botaoProcurar = $<HTMLButtonElement>('#b-procurar-servidor', tela);
  const pintarProcurar = () => {
    const p = progressoDescoberta;
    botaoProcurar.disabled = Boolean(p);
    botaoProcurar.textContent = p ? `Procurando… ${Math.round((p.feitos * 100) / Math.max(p.total, 1))}%` : 'Procurar servidor na rede';
  };
  aoProgressoDescoberta = pintarProcurar;
  signal.addEventListener('abort', () => (aoProgressoDescoberta = () => {}));
  pintarProcurar();
  botaoProcurar.addEventListener('click', () => descobrirServidor(true));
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

/**
 * Bytes modificados por uma alteração: o registro inteiro ao criar/restaurar/apagar; ao editar ou
 * excluir (para a lixeira), só os campos que mudaram, com o valor novo.
 */
function bytesAlterados(r: RegistroAuditoria): number {
  const tam = (v: unknown) => new TextEncoder().encode(JSON.stringify(v ?? null)).byteLength;
  if ((r.acao === 'editou' || r.acao === 'excluiu') && r.campos?.length && r.depois)
    return tam(Object.fromEntries(r.campos.map((c) => [c, r.depois![c]])));
  return tam(r.acao === 'apagou' ? r.antes : (r.depois ?? r.antes));
}

function abasAuditoria(ativa: 'alteracoes' | 'sincronizacoes' | 'lixeira' | 'tabelas' | 'dados') {
  return `<nav class="segmentos" aria-label="Auditoria">
    <a href="#/auditoria" ${ativa === 'alteracoes' ? 'aria-current="page"' : ''}>Alterações</a>
    <a href="#/sincronizacoes" ${ativa === 'sincronizacoes' ? 'aria-current="page"' : ''}>Sincronizações</a>
    <a href="#/lixeira" ${ativa === 'lixeira' ? 'aria-current="page"' : ''}>Lixeira</a>
    <a href="#/tabelas" ${ativa === 'tabelas' ? 'aria-current="page"' : ''}>Tabelas</a>
    <a href="#/dados" ${ativa === 'dados' ? 'aria-current="page"' : ''}>Dados</a>
  </nav>`;
}

interface RegistroSincronizacao {
  id: string;
  dispositivo: string;
  tipo: 'enviado' | 'recebido';
  bytes: number;
  ops: number | null;
  recusadas: number | null;
  ocorrido_em: string;
}

/** Histórico de sincronizações de todos os aparelhos, guardado no servidor. */
const telaSincronizacoes: Tela = (signal) => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('sincronizacoes')}
    <div class="filtros"><label>Aparelho<select id="f-aparelho-sync"><option value="">Todos</option></select></label></div>
    <div class="minicards" id="sinc-totais"></div>
    <p class="nota" id="sinc-estado"></p>
    <ul class="log-sync-lista log-sync-auditoria" id="sinc-lista"></ul>`;
  const sel = $<HTMLSelectElement>('#f-aparelho-sync', tela);
  const aparelhos = new Set<string>([config.dispositivo]);
  const carregar = async () => {
    const estado = $('#sinc-estado', tela);
    if (!config.completa) {
      estado.textContent = 'Sem servidor configurado';
      return;
    }
    estado.textContent = 'Carregando…';
    await enviarHistoricoSync(); // o que este aparelho ainda não mandou entra na lista
    const q = new URLSearchParams({ limite: '300' });
    if (sel.value) q.set('dispositivo', sel.value);
    try {
      const { registros, totais } = await consultarApi<{ registros: RegistroSincronizacao[]; totais: { tipo: string; n: number; bytes: number }[] }>(`/api/sincronizacoes?${q}`);
      if (signal.aborted) return;
      registros.forEach((r) => aparelhos.add(r.dispositivo));
      const atual = sel.value;
      sel.innerHTML = `<option value="">Todos</option>` + [...aparelhos].map((d) => `<option value="${esc(d)}">${esc(config.nomeAparelho(d))}</option>`).join('');
      sel.value = atual;
      const tot = (tipo: string) => totais.find((t) => t.tipo === tipo) ?? { n: 0, bytes: 0 };
      const rec = tot('recebido'), env = tot('enviado');
      $('#sinc-totais', tela).innerHTML = `
        <div class="minicard"><span class="minicard-nome">Recebido</span><b class="minicard-atual">${fmtBytes(rec.bytes)}</b><span class="minicard-media">${rec.n} recebimentos</span></div>
        <div class="minicard"><span class="minicard-nome">Enviado</span><b class="minicard-atual">${fmtBytes(env.bytes)}</b><span class="minicard-media">${env.n} envios</span></div>`;
      estado.textContent = registros.length ? `${registros.length} mais recentes` : 'Nenhuma sincronização registrada';
      $('#sinc-lista', tela).innerHTML = registros
        .map(
          (r) => `<li class="log-${r.tipo}"><span class="log-seta" aria-hidden="true">${r.tipo === 'enviado' ? '↑' : '↓'}</span>
            <span class="log-txt">${
              r.tipo === 'enviado'
                ? `Enviou ${r.ops ?? 0} ${r.ops === 1 ? 'alteração' : 'alterações'}${r.recusadas ? ` (${r.recusadas} recusada${r.recusadas > 1 ? 's' : ''})` : ''}`
                : 'Recebeu dados do servidor'
            }<small>${esc(config.nomeAparelho(r.dispositivo))} · ${esc(fmtData.format(new Date(r.ocorrido_em)))}</small></span><b>${fmtBytes(r.bytes)}</b></li>`
        )
        .join('');
    } catch {
      if (!signal.aborted) estado.textContent = 'Sem conexão com o servidor';
    }
  };
  sel.addEventListener('change', carregar);
  carregar();
};

/**
 * Volume de dados deste aparelho: registrados (banco local e fila de envio) e trafegados
 * (download/upload do app por dia, 7 e 30 dias e desde que a contagem começou).
 */
const telaDados: Tela = async (signal) => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('dados')}
    <section class="cartao"><h2 class="cartao-titulo">Registrados neste aparelho</h2><div id="d-registrados"><p class="nota">Calculando…</p></div></section>
    <section class="cartao"><h2 class="cartao-titulo">Trafegados pelo app</h2><div id="d-trafegados"></div></section>`;

  // Trafegados: resumos por hora (31 dias) e total acumulado
  const pintarTrafego = () => {
    const porDia = new Map<string, { down: number; up: number }>();
    const somarHist = (m: 'download' | 'upload') => {
      for (const r of historicosHora[m]) {
        const dia = new Date(r.t * 3600e3).toLocaleDateString('sv-SE'); // AAAA-MM-DD local
        const d = porDia.get(dia) ?? { down: 0, up: 0 };
        if (m === 'download') d.down += r.soma;
        else d.up += r.soma;
        porDia.set(dia, d);
      }
    };
    somarHist('download');
    somarHist('upload');
    const hoje = new Date();
    const chaveDia = (diasAtras: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - diasAtras).toLocaleDateString('sv-SE');
    const somaDias = (n: number) => {
      const t = { down: 0, up: 0 };
      for (let i = 0; i < n; i++) {
        const d = porDia.get(chaveDia(i));
        if (d) {
          t.down += d.down;
          t.up += d.up;
        }
      }
      return t;
    };
    const cartao = (nome: string, t: { down: number; up: number }) =>
      `<div class="minicard"><span class="minicard-nome">${nome}</span><b class="minicard-atual">${fmtBytes(t.down + t.up)}</b><span class="minicard-media">↓ ${fmtBytes(t.down)} · ↑ ${fmtBytes(t.up)}</span></div>`;
    const dias = [...porDia.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const fmtDia = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    $('#d-trafegados', tela).innerHTML = `
      <div class="minicards">
        ${cartao('Hoje', somaDias(1))}${cartao('7 dias', somaDias(7))}${cartao('30 dias', somaDias(30))}
        ${cartao(`Desde ${new Date(trafegoTotal.desde).toLocaleDateString('pt-BR')}`, { down: trafegoTotal.recebidos, up: trafegoTotal.enviados })}
      </div>
      <div class="tabela-rolagem"><table class="tabela-dados tabela-volume">
        <thead><tr><th>Dia</th><th>Download</th><th>Upload</th><th>Total</th></tr></thead>
        <tbody>${
          dias.length
            ? dias.map(([k, d]) => `<tr><td>${esc(fmtDia(k))}</td><td>${fmtBytes(d.down)}</td><td>${fmtBytes(d.up)}</td><td><b>${fmtBytes(d.down + d.up)}</b></td></tr>`).join('')
            : '<tr><td colspan="4">Sem tráfego registrado ainda.</td></tr>'
        }</tbody>
      </table></div>
      <p class="nota">Sincronização, API, pings e atualizações; aproximado (conteúdo e cabeçalhos, sem o que a rede acrescenta). Por dia: últimos 31 dias.</p>`;
  };
  pintarTrafego();
  const timer = setInterval(pintarTrafego, 5000);
  signal.addEventListener('abort', () => clearInterval(timer));

  // Registrados: linhas e tamanho de cada tabela do banco local e da fila de envio
  const tam = (linhas: unknown[]) => new TextEncoder().encode(JSON.stringify(linhas)).byteLength;
  const linhasTab: { nome: string; n: number; bytes: number }[] = [];
  try {
    for (const t of TABELAS) {
      const linhas = await db.getAll<Record<string, unknown>>(`SELECT * FROM ${t}`);
      const excl = linhas.filter((l) => l.excluido_em != null).length;
      linhasTab.push({ nome: `${t}${excl ? ` (${excl} na lixeira)` : ''}`, n: linhas.length, bytes: tam(linhas) });
    }
    const fila = await db.get<{ n: number; b: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)), 0) AS b FROM ps_crud').catch(() => null);
    if (fila) linhasTab.push({ nome: 'fila de envio (pendentes)', n: fila.n, bytes: fila.b });
  } catch (err) {
    if (!signal.aborted) $('#d-registrados', tela).innerHTML = `<p class="nota">Não foi possível ler o banco local: ${esc((err as Error)?.message ?? err)}</p>`;
    return;
  }
  if (signal.aborted) return;
  const total = linhasTab.reduce((a, l) => ({ n: a.n + l.n, bytes: a.bytes + l.bytes }), { n: 0, bytes: 0 });
  $('#d-registrados', tela).innerHTML = `
    <div class="tabela-rolagem"><table class="tabela-dados tabela-volume">
      <thead><tr><th>Tabela</th><th>Registros</th><th>Tamanho</th></tr></thead>
      <tbody>${linhasTab.map((l) => `<tr><td>${esc(l.nome)}</td><td>${l.n}</td><td>${fmtBytes(l.bytes)}</td></tr>`).join('')}
        <tr><td><b>Total</b></td><td><b>${total.n}</b></td><td><b>${fmtBytes(total.bytes)}</b></td></tr></tbody>
    </table></div>
    <p class="nota">Tamanho dos dados (sem índices e controle interno do banco).</p>`;
};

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
            <p class="aud-info">${r.produto_nome ? `<a href="#/produto/${esc(r.produto_id)}">${esc(r.produto_nome)}</a> · ` : ''}${esc(quem(r.dispositivo))} · ${esc(fmtData.format(new Date(r.criado_em)))} · <span class="aud-bytes" title="Dados modificados">${fmtBytes(bytesAlterados(r))}</span></p>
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
  else if (rota === 'dados') telaDados(abortAtual.signal);
  else if (rota === 'sincronizacoes') telaSincronizacoes(abortAtual.signal);
  else if (rota === 'lixeira') telaLixeira(abortAtual.signal);
  else if (rota === 'tabelas') telaTabelas(abortAtual.signal, param ?? '');
  else if (rota === 'restaurar' && param) telaRestaurar(abortAtual.signal, param);
  else telaEstoque(abortAtual.signal);
}

let ultimoRecebimento = 0;
let baseRecebidos = 0;

/** Grava no servidor os eventos do log de sincronização que ainda não foram (em lotes de 200). */
let enviandoHistorico = false;
async function enviarHistoricoSync() {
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

export function iniciarUI() {
  montarEstrutura();
  db.registerListener({
    statusChanged: (s) => {
      // Log de sincronização: a cada recebimento concluído, os bytes que chegaram pelo stream
      const t = s.lastSyncedAt?.getTime() ?? 0;
      if (t && t !== ultimoRecebimento) {
        const bytes = recebidosSync.bytes - baseRecebidos;
        if (ultimoRecebimento && bytes > 0) registrarSync({ tipo: 'recebido', bytes });
        ultimoRecebimento = t;
        baseRecebidos = recebidosSync.bytes;
      }
      ultimoStatus = s;
      atualizarPendentes();
    }
  });
  aoRejeitar((r) =>
    toast(`${r.length} alteração${r.length > 1 ? 'ões recusadas' : ' recusada'} pelo servidor: ${r[0].motivo}`, 'erro')
  );
  aoMudarConexao(reiniciarPing);
  // Histórico de sincronizações vai para o servidor: logo depois de cada evento e a cada minuto
  let timerHist: ReturnType<typeof setTimeout> | undefined;
  aoMudarHistoricoSync(() => {
    clearTimeout(timerHist);
    timerHist = setTimeout(enviarHistoricoSync, 3000);
  });
  setInterval(enviarHistoricoSync, 60e3);
  setTimeout(enviarHistoricoSync, 5000);
  // Sem servidor configurado: procura sozinho na rede ao abrir
  if (!config.servidor) setTimeout(() => descobrirServidor(), 1500);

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
    if (conexao.online) registrar('internet', rede.internet.falhou ? null : rede.internet.ms);
    pintarIndicadores();
  };
  medirRede();
  reagendarRede = () => {
    clearInterval(timerRede);
    timerRede = setInterval(medirRede, config.intervaloInternetSeg * 1000);
  };
  reagendarRede();
  // Dados trafegados pelo app (download/upload), somados a cada segundo, mesmo em segundo plano
  setInterval(() => {
    const t = lerTrafego();
    registrar('download', t.recebidos);
    registrar('upload', t.enviados);
  }, 1000);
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
