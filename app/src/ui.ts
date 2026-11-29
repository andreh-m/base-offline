import type { SyncStatus } from '@powersync/web';
import { db, conectar, aoRejeitar, testarServidor, consultarApi } from './db/database';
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
  lixeira: svg('<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>')
};

/**
 * Ícone único de conexão: as setas de sincronização formam um anel e as barras de sinal ficam
 * dentro dele. As setas giram ao sincronizar; as barras acendem conforme o ping (0 a 3).
 */
const iconeConexao = (barrasAcesas: number) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g class="setas">
      <path d="M3.5 11a8.5 8.5 0 0 1 14.6-5.1L20 8"/><path d="M20 3.5V8h-4.5"/>
      <path d="M20.5 13a8.5 8.5 0 0 1-14.6 5.1L4 16"/><path d="M4 20.5V16h4.5"/>
    </g>
    <g class="barras">
      ${[['M9 15.5v-1.5', 1], ['M12 15.5v-4', 2], ['M15 15.5v-6.5', 3]].map(([d, n]) => `<path d="${d}"${Number(n) > barrasAcesas ? ' opacity=".28"' : ''}/>`).join('')}
    </g>
  </svg>`;
const barrasConexao = (ms: number) => (ms < 150 ? 3 : ms < 500 ? 2 : 1);


// ── estrutura: topo, conteúdo e abas ───────────────────────────────────
function montarEstrutura() {
  $('#app').innerHTML = `
    <header class="topo">
      <a class="voltar" href="#/" aria-label="Voltar" hidden>${ICONE.voltar}</a>
      <h1 class="titulo">Estoque</h1>
      <button class="botao-tema" type="button"></button>
      <a class="ind ind-sync ind-conexao" href="#/sync"><span class="icone-conexao"></span><span class="selo" hidden></span></a>
      <a class="versao-app" href="#/atualizacoes" title="Versão do app: ver atualizações">${esc(ROTULO_VERSAO)}</a>
    </header>
    <main id="tela"></main>
    <nav class="abas" aria-label="Seções">
      <a href="#/" data-aba="estoque">${ICONE.estoque}<span>Estoque</span></a>
      <a href="#/sync" data-aba="sync">${ICONE.sync}<span>Sincronização</span></a>
      <a href="#/atualizacoes" data-aba="atualizacoes">${ICONE.atualizacoes}<span>Atualizações</span><i class="ponto-aviso" hidden></i></a>
      <a href="#/auditoria" data-aba="auditoria">${ICONE.auditoria}<span>Auditoria</span></a>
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
const ping = { ms: null as number | null, media: null as number | null, falhou: false, medicoes: [] as number[], serie: [] as (number | null)[] };
let timerPing: ReturnType<typeof setTimeout> | undefined;
let medindo = false;

const pingAtivo = () => Boolean(config.servidor) && !config.pausada && conexao.online;
const nivelPing = (ms: number) => (ms < 150 ? 'bom' : ms < 500 ? 'lento' : 'ruim');

interface MinutoPing { t: number; n: number; f: number; soma: number; min: number; max: number }
const CHAVE_HIST_PING = 'historicoPing';
const MINUTOS_HIST = 24 * 60;
let historicoPing: MinutoPing[] = (() => {
  try {
    const h = JSON.parse(lerLocal(CHAVE_HIST_PING) || '[]');
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
})();
let gravacaoPendente: ReturnType<typeof setTimeout> | undefined;

/** Soma a medição no minuto atual e guarda (no máximo a cada 10 s) as últimas 24 h. */
function registrarHistoricoPing(ms: number | null) {
  const t = Math.floor(Date.now() / 60000);
  let u = historicoPing[historicoPing.length - 1];
  if (!u || u.t !== t) {
    u = { t, n: 0, f: 0, soma: 0, min: 0, max: 0 };
    historicoPing.push(u);
    historicoPing = historicoPing.filter((m) => m.t > t - MINUTOS_HIST);
  }
  if (ms == null) u.f++;
  else {
    u.min = u.n ? Math.min(u.min, ms) : ms;
    u.max = Math.max(u.max, ms);
    u.n++;
    u.soma += ms;
  }
  gravacaoPendente ??= setTimeout(() => {
    gravacaoPendente = undefined;
    gravarLocal(CHAVE_HIST_PING, JSON.stringify(historicoPing));
  }, 10000);
}

function limparHistoricoPing() {
  historicoPing = [];
  gravarLocal(CHAVE_HIST_PING, '[]');
}

/** Gráfico de barras do histórico: média por intervalo; vermelho onde houve falhas. */
function graficoHistorico(janelaMin: number) {
  const agora = Math.floor(Date.now() / 60000);
  const passo = janelaMin <= 60 ? 1 : 15; // 1 h: por minuto; 24 h: a cada 15 min
  const colunas = Math.ceil(janelaMin / passo);
  const grupos = Array.from({ length: colunas }, () => ({ n: 0, f: 0, soma: 0, max: 0 }));
  for (const m of historicoPing) {
    const idade = agora - m.t;
    if (idade < 0 || idade >= janelaMin) continue;
    const g = grupos[colunas - 1 - Math.floor(idade / passo)];
    g.n += m.n; g.f += m.f; g.soma += m.soma; g.max = Math.max(g.max, m.max);
  }
  const com = grupos.filter((g) => g.n);
  if (!com.length && !grupos.some((g) => g.f)) return `<p class="bs-vazio">Ainda não há medições nesse período. O histórico é guardado neste aparelho enquanto o app está aberto.</p>`;
  const medias = grupos.map((g) => (g.n ? g.soma / g.n : 0));
  const total = grupos.reduce((a, g) => ({ n: a.n + g.n, f: a.f + g.f, soma: a.soma + g.soma, max: Math.max(a.max, g.max) }), { n: 0, f: 0, soma: 0, max: 0 });
  const max = Math.max(50, ...medias) * 1.15;
  const L = 300, A = 72, m = 4, larg = (L - 2 * m) / colunas;
  const barras = grupos
    .map((g, i) => {
      const x = (m + i * larg).toFixed(1);
      const w = Math.max(larg - 1, 1).toFixed(1);
      const falha = g.f ? `<rect x="${x}" y="${m}" width="${w}" height="4" class="bs-falha-barra"/>` : '';
      if (!g.n) return falha;
      const h = Math.max(((g.soma / g.n) / max) * (A - 2 * m - 6), 1);
      return `<rect x="${x}" y="${(A - m - h).toFixed(1)}" width="${w}" height="${h.toFixed(1)}" class="bs-barra"/>${falha}`;
    })
    .join('');
  const hora = (min: number) => new Date(min * 60000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const pctFalha = total.n + total.f ? Math.round((total.f * 100) / (total.n + total.f)) : 0;
  return `<svg class="bs-grafico" viewBox="0 0 ${L} ${A}" role="img" aria-label="Histórico do ping: média ${total.n ? Math.round(total.soma / total.n) : '—'} ms, máximo ${total.max} ms, ${pctFalha}% sem resposta">
      <line x1="${m}" x2="${L - m}" y1="${A - m}" y2="${A - m}" class="bs-eixo"/>${barras}
      <text x="${L - m}" y="16" class="bs-escala">${Math.round(max)} ms</text>
    </svg>
    <p class="bs-legenda bs-eixo-tempo"><span>${hora(agora - janelaMin + 1)}</span><span>agora</span></p>
    <p class="bs-resumo"><span><b>${total.n ? Math.round(total.soma / total.n) : '—'} ms</b> média</span><span><b>${total.max || '—'} ms</b> pior</span><span><b>${pctFalha}%</b> sem resposta</span><span><b>${total.n + total.f}</b> medições</span></p>`;
}

async function medirPing() {
  clearTimeout(timerPing);
  if (medindo) return;
  if (pingAtivo() && !document.hidden) {
    medindo = true;
    const r = await testarServidor();
    medindo = false;
    ping.serie.push(r.ok ? r.ms : null);
    registrarHistoricoPing(r.ok ? r.ms : null);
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
  Object.assign(ping, { ms: null, media: null, falhou: false, medicoes: [], serie: [] });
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

/** Gráfico de linha do ping (últimas medições) com a média tracejada; falhas como marcas vermelhas. */
function graficoPing(serie: (number | null)[], mediaMs: number | null) {
  const L = 240, A = 64, m = 4;
  if (serie.length < 2) return `<p class="bs-vazio">Coletando medições…</p>`;
  const valores = serie.filter((v): v is number => v != null);
  const max = Math.max(50, ...valores, mediaMs ?? 0) * 1.15;
  const x = (i: number) => m + (i * (L - 2 * m)) / (MAX_PING - 1);
  const y = (v: number) => A - m - (v / max) * (A - 2 * m);
  const desloc = MAX_PING - serie.length;
  const trechos: string[] = [];
  let atual: string[] = [];
  serie.forEach((v, i) => {
    if (v == null) {
      if (atual.length) trechos.push(atual.join(' '));
      atual = [];
    } else atual.push(`${x(i + desloc).toFixed(1)},${y(v).toFixed(1)}`);
  });
  if (atual.length) trechos.push(atual.join(' '));
  const falhas = serie
    .map((v, i) => (v == null ? `<line x1="${x(i + desloc)}" x2="${x(i + desloc)}" y1="${A - m - 10}" y2="${A - m}" class="bs-falha"/>` : ''))
    .join('');
  const linhaMedia = mediaMs != null ? `<line x1="${m}" x2="${L - m}" y1="${y(mediaMs)}" y2="${y(mediaMs)}" class="bs-media"/>` : '';
  return `<svg class="bs-grafico" viewBox="0 0 ${L} ${A}" role="img" aria-label="Gráfico do ping: últimas ${serie.length} medições, média ${mediaMs ?? '—'} ms">
    <line x1="${m}" x2="${L - m}" y1="${A - m}" y2="${A - m}" class="bs-eixo"/>
    ${linhaMedia}
    ${trechos.map((p) => `<polyline points="${p}" class="bs-linha"/>`).join('')}
    ${falhas}
    <text x="${L - m}" y="11" class="bs-escala">${Math.round(max)} ms</text>
  </svg>
  <p class="bs-legenda"><i class="bs-l-ping"></i>ping <i class="bs-l-media"></i>média · últimas ${serie.length} medições (a cada ${config.intervaloPingSeg} s)</p>`;
}

const barras = (nivel: number, niveis: number) =>
  Array.from({ length: Math.max(niveis - 1, 1) }, (_, i) => `<i class="${i < nivel ? 'on' : ''}"></i>`).join('');

/** Conteúdo do balão do sinal: servidor, ping com gráfico, Wi-Fi e internet. */
function conteudoBalao() {
  const servidor = config.servidor ? config.servidor.replace(/^https?:\/\//, '') : '';
  const partes: string[] = [];
  partes.push(`<p class="bs-titulo">Servidor <span>${esc(servidor || 'não configurado')}</span></p>`);
  if (pingAtivo()) {
    partes.push(`<p><b>Ping</b> ${esc(textoPing())}</p>`);
    partes.push(graficoPing(ping.serie, ping.media));
  } else {
    partes.push(`<p><b>Ping</b> ${esc(textoPing().replace(/^— \(|\)$/g, ''))}</p>`);
  }

  // Wi-Fi
  const w = rede.wifi;
  if (conexao.tipo === 'wifi' || w?.ssid) {
    if (w && w.rssi != null && w.rssi > -127) {
      const nome = w.ssid ? `“${esc(w.ssid)}”` : '<span class="bs-suave">nome oculto</span>';
      const ghz = w.frequenciaMHz && w.frequenciaMHz > 0 ? ` · ${(w.frequenciaMHz / 1000).toFixed(1).replace('.', ',')} GHz` : '';
      const vel = w.velocidadeMbps && w.velocidadeMbps > 0 ? ` · ${w.velocidadeMbps} Mbps` : '';
      partes.push(`<p><b>Wi-Fi</b> ${nome}</p>
        <p class="bs-sub"><span class="bs-barras">${barras(w.nivel ?? 0, w.niveis ?? 5)}</span> sinal ${w.nivel ?? 0} de ${(w.niveis ?? 5) - 1} (${w.rssi} dBm)${vel}${ghz}</p>`);
      if (!w.ssid && !w.permissaoLocalizacao) {
        partes.push(`<button class="bs-botao" type="button" data-acao="permitir-wifi">Permitir localização para ver o nome do Wi-Fi</button>`);
      } else if (!w.ssid) {
        partes.push(`<p class="bs-sub bs-suave">Ligue a localização do aparelho para o Android mostrar o nome da rede.</p>`);
      }
    } else {
      partes.push(`<p><b>Wi-Fi</b> <span class="bs-suave">${esc(rede.wifiIndisponivel || 'lendo…')}</span></p>`);
    }
  } else {
    partes.push(`<p><b>Conexão</b> ${esc(textoConexao())}</p>`);
  }

  // Internet
  const est = estimativaConexao();
  const i = rede.internet;
  const mediaInternet = media(i.medicoes);
  const latencia = !conexao.online
    ? 'sem internet'
    : i.falhou
      ? 'sem resposta da internet'
      : i.ms == null
        ? 'medindo…'
        : `${i.ms} ms${i.medicoes.length > 1 ? ` · média ${mediaInternet} ms` : ''}`;
  const qualidade = !conexao.online || i.falhou ? 'ruim' : i.ms == null ? '' : i.ms < 150 ? 'boa' : i.ms < 400 ? 'regular' : 'ruim';
  partes.push(`<p><b>Internet</b> ${qualidade ? `<span class="bs-q bs-q-${qualidade}">${qualidade}</span> ` : ''}${esc(latencia)}</p>`);
  if (est && (est.tipo || est.mbps)) {
    partes.push(`<p class="bs-sub bs-suave">Estimativa do Android: ${est.tipo ? esc(est.tipo.toUpperCase()) : ''}${est.mbps ? ` · ~${String(est.mbps).replace('.', ',')} Mbps` : ''}${est.rtt ? ` · ${est.rtt} ms` : ''}</p>`);
  }
  return partes.join('');
}

function pintarIndicadores() {
  // Topo: um indicador só. O ícone de sincronização mostra o estado da sincronização e as
  // barras no canto mostram o sinal do servidor (ping); tocar leva à aba Sincronização.
  const comPing = conexao.online && pingAtivo() && (ping.ms != null || ping.falhou);
  const barras = !conexao.online || ping.falhou ? 0 : comPing ? barrasConexao(ping.ms!) : 3;
  const icone = $('.ind-conexao .icone-conexao');
  if (icone.dataset.barras !== String(barras)) {
    icone.innerHTML = iconeConexao(barras);
    icone.dataset.barras = String(barras);
  }
  $('.ind-conexao').dataset.nivel = !conexao.online || ping.falhou ? 'ruim' : comPing ? nivelPing(ping.ms!) : '';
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

  $<HTMLElement>('.ponto-aviso').hidden = !['disponivel', 'pronta', 'exige_apk', 'apk_pronto'].includes(atualizacao.status);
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
      ul.innerHTML = `<li class="vazio">Nenhum produto ainda. Toque em <b>Novo produto</b> para cadastrar o primeiro e começar a registrar entradas e saídas.</li>`;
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
      tela.innerHTML = `<p class="vazio">Este produto foi excluído ou ainda não chegou neste aparelho.</p>`;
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
      : `<li class="vazio">Nenhum movimento registrado.</li>`;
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
    <section class="cartao cartao-estado">
      <span class="estado-icone ind-sync">${ICONE.sync}</span>
      <div><p class="estado-titulo" id="s-titulo"></p><p class="estado-sub" id="s-sub"></p></div>
    </section>

    <section class="cartao painel-conexao" aria-labelledby="t-conexao">
      <h2 class="cartao-titulo" id="t-conexao">Conexão</h2>
      <div id="painel-conexao"></div>
    </section>

    <section class="cartao painel-conexao" aria-labelledby="t-historico">
      <div class="cartao-cabecalho">
        <h2 class="cartao-titulo" id="t-historico">Histórico do ping</h2>
        <div class="alternador" role="group" aria-label="Período">
          <button type="button" data-janela="60" aria-pressed="true">1 h</button>
          <button type="button" data-janela="1440" aria-pressed="false">24 h</button>
        </div>
      </div>
      <div id="historico-ping"></div>
      <button class="botao-texto" type="button" id="s-limpar-ping">Limpar histórico do ping</button>
    </section>

    <dl class="detalhes">
      <dt>Internet</dt><dd id="s-internet"></dd>
      <dt>Servidor</dt><dd id="s-servidor"></dd>
      <dt>Ping</dt><dd id="s-ping">—</dd>
      <dt>Última sincronização</dt><dd id="s-ultima"></dd>
      <dt>Aguardando envio</dt><dd id="s-pend"></dd>
      <dt>Erro</dt><dd id="s-erro"></dd>
      <dt>Este aparelho</dt><dd class="id">${esc(config.simulado ? `${config.simulado} (simulado)` : config.dispositivo)}</dd>
    </dl>

    <div class="acoes">
      <button class="botao botao-secundario" type="button" id="s-testar">Testar servidor</button>
      <button class="botao botao-secundario" type="button" id="s-pausar"></button>
    </div>

    <label class="opcao opcao-select">
      <span>Medir o ping do servidor<small>O resultado aparece no indicador do topo e nos gráficos acima.</small></span>
      <select id="s-intervalo-ping">
        ${OPCOES_PING_SEG.map((s) => `<option value="${s}" ${s === config.intervaloPingSeg ? 'selected' : ''}>A cada ${s} s</option>`).join('')}
      </select>
    </label>

    <h2 class="secao">Servidor</h2>
    <p class="nota">Os dados ficam salvos neste aparelho e o app funciona sem internet. O servidor serve para trocar dados com outros aparelhos.</p>
    <form class="formulario" id="form-config">
      <label>Endereço do servidor
        <input name="servidor" type="url" inputmode="url" required placeholder="http://192.168.0.10" value="${esc(config.servidor)}" />
      </label>
      <label>Chave do app
        <input name="appKey" required autocomplete="off" value="${esc(config.appKey)}" />
      </label>
      <button class="botao botao-primario" type="submit">Salvar e conectar</button>
    </form>`;

  enquantoAberta(signal, aoIndicadores, () => {
    const { texto } = estadoSync();
    const s = ultimoStatus;
    $('.cartao-estado .ind-sync', tela).dataset.estado = estadoSync().estado;
    $('#s-titulo', tela).textContent = texto;
    $('#s-sub', tela).textContent = !config.completa ? 'Configure um servidor abaixo para sincronizar.' : config.servidor;
    $('#s-internet', tela).textContent = textoConexao();
    const elPing = $('#s-ping', tela);
    elPing.textContent = textoPing();
    elPing.dataset.nivel = !pingAtivo() ? '' : ping.falhou ? 'ruim' : ping.ms != null ? nivelPing(ping.ms) : '';
    $('#s-servidor', tela).textContent = !config.completa ? 'Não configurado' : config.pausada ? 'Pausado' : s?.connected ? 'Conectado' : s?.connecting ? 'Conectando…' : 'Sem conexão';
    $('#s-ultima', tela).textContent = s?.lastSyncedAt ? fmtData.format(s.lastSyncedAt) : 'Nunca';
    $('#s-pend', tela).textContent = qtdPendentes ? `${qtdPendentes} alteração(ões)` : 'Nada';
    const erro = s?.dataFlowStatus.downloadError ?? s?.dataFlowStatus.uploadError;
    $('#s-erro', tela).textContent = erro ? erro.message : 'Nenhum';
    const pausar = $<HTMLButtonElement>('#s-pausar', tela);
    pausar.textContent = config.pausada ? 'Retomar sincronização' : 'Pausar sincronização';
    pausar.disabled = !config.completa;
    $<HTMLButtonElement>('#s-testar', tela).disabled = !config.servidor;
  });

  // Wi-Fi e internet: medidos a cada 5 s enquanto esta tela está aberta
  const atualizarRede = async () => {
    await Promise.all([lerWifi(), conexao.online ? medirInternet() : Promise.resolve()]);
    if (!signal.aborted) pintarIndicadores();
  };
  atualizarRede();
  const timerRede = setInterval(atualizarRede, INTERVALO_REDE);
  signal.addEventListener('abort', () => clearInterval(timerRede));
  $('#painel-conexao', tela).addEventListener('click', async (e) => {
    if ((e.target as HTMLElement).closest('[data-acao="permitir-wifi"]')) {
      await permitirLocalizacaoWifi();
      pintarIndicadores();
    }
  });

  // Histórico do ping: 1 h ou 24 h, redesenhado a cada 10 s
  let janela = 60;
  const pintarHistorico = () => ($('#historico-ping', tela).innerHTML = graficoHistorico(janela));
  tela.querySelectorAll<HTMLButtonElement>('[data-janela]').forEach((b) =>
    b.addEventListener('click', () => {
      janela = Number(b.dataset.janela);
      tela.querySelectorAll('[data-janela]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      pintarHistorico();
    })
  );
  pintarHistorico();
  const timerHist = setInterval(pintarHistorico, 10000);
  signal.addEventListener('abort', () => clearInterval(timerHist));
  $('#s-limpar-ping', tela).addEventListener('click', () => {
    if (!confirm('Apagar o histórico do ping deste aparelho?')) return;
    limparHistoricoPing();
    pintarHistorico();
    toast('Histórico do ping apagado');
  });

  $<HTMLSelectElement>('#s-intervalo-ping', tela).addEventListener('change', (e) => {
    config.intervaloPingSeg = Number((e.target as HTMLSelectElement).value);
    reiniciarPing();
    toast(`Ping a cada ${config.intervaloPingSeg} s`);
  });
  $('#s-testar', tela).addEventListener('click', async () => {
    const r = await testarServidor();
    toast(r.ok ? `Servidor respondeu em ${r.ms} ms` : `Servidor não respondeu: ${r.erro}`, r.ok ? 'ok' : 'erro');
  });
  $('#s-pausar', tela).addEventListener('click', async () => {
    config.pausada = !config.pausada;
    await conectar();
    toast(config.pausada ? 'Sincronização pausada' : 'Sincronização retomada');
    reiniciarPing();
    atualizarPendentes();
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
  indisponivel: 'Atualizações automáticas existem só no app instalado',
  verificando: 'Verificando…',
  disponivel: 'Versão nova disponível',
  baixando: 'Baixando…',
  pronta: 'Baixada e conferida, pronta para uso',
  exige_apk: 'Esta versão precisa de APK novo',
  baixando_apk: 'Baixando o APK…',
  apk_pronto: 'APK baixado e conferido: toque em Instalar agora',
  atualizado: 'Você está na versão mais recente',
  offline: 'Sem internet; verifica de novo quando a conexão voltar',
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
      <span>Baixar atualizações automaticamente só no Wi-Fi<small>Em dados móveis, o app mostra o tamanho e espera você tocar em “Baixar agora”.</small></span>
    </label>

    <label class="opcao opcao-select">
      <span>Verificar atualizações com o app aberto<small>Além disso, o app sempre verifica ao abrir e ao voltar para ele.</small></span>
      <select id="a-intervalo">
        ${OPCOES_INTERVALO_MIN.map((m) => `<option value="${m}" ${m === config.intervaloAtualizacaoMin ? 'selected' : ''}>${m ? `A cada ${m} min` : 'Só ao abrir'}</option>`).join('')}
      </select>
    </label>

    <h2 class="secao">Atualizações aplicadas neste aparelho</h2>
    <ul class="registros" id="a-aplicadas"></ul>
    <button class="botao botao-secundario botao-limpar" type="button" id="a-limpar">Limpar histórico deste aparelho</button>

    <h2 class="secao">Versões publicadas</h2>
    <ul class="registros" id="a-historico"></ul>`;

  const notas = (v: InfoVersao) =>
    v.notas?.length ? `<ul class="notas">${v.notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';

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
      ? a.aplicadas
          .map(
            (r) => `<li><p><b>v${esc(r.de)} → v${esc(r.para)}</b><span>${esc(data(r.aplicadaEm))}</span></p>
              <small>${tamanho(r.tamanho)} · download em ${duracao(r.duracaoDownloadMs)}${r.baixadaDe === 'local' ? ' pelo servidor local' : r.baixadaDe === 'github' ? ' pela internet' : ''}${r.duracaoAplicacaoMs != null ? ` · aplicação em ${duracao(r.duracaoAplicacaoMs)}` : ''}</small></li>`
          )
          .join('')
      : `<li class="vazio">Nenhuma atualização aplicada ainda neste aparelho.</li>`;

    $('#a-historico', tela).innerHTML = a.historico.length
      ? a.historico
          .map(
            (v) => `<li class="${v.version === VERSAO ? 'atual' : ''}"><p><b>v${esc(v.version)}</b>${v.version === VERSAO ? '<em>instalada</em>' : ''}<span>${esc(data(v.data))}</span></p>
              <small>${tamanho(v.tamanho)}${v.exige_apk ? ' · exige APK' : ''}</small>${notas(v)}</li>`
          )
          .join('')
      : `<li class="vazio">${atualizacao.status === 'indisponivel' ? 'Disponível no app instalado.' : 'Toque em “Verificar agora” para carregar.'}</li>`;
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
    <ul class="auditoria" aria-label="Alterações"></ul>
    <p class="nota">A trilha é gravada pelo servidor a cada alteração recebida e precisa de conexão para ser consultada. Alterações anteriores à implantação da auditoria não aparecem.</p>`;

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
      estado.textContent = 'Configure um servidor na aba Sincronização para ver a auditoria.';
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
        : 'Nenhuma alteração registrada para este filtro.';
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
      estado.textContent = `Não foi possível consultar o servidor (${(err as Error)?.message ?? err}). A auditoria precisa de conexão.`;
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
    <p class="nota">Itens excluídos não entram no saldo, mas ficam guardados. Restaurar volta o item em todos os aparelhos.</p>`;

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
    <div class="tabela-rolagem"><table class="tabela-dados"></table></div>
    <p class="nota">Dados do banco local deste aparelho, incluindo excluídos (coluna excluido_em). Para ver e editar o banco do servidor, abra o Adminer no navegador: no notebook, http://localhost:8091; no celular, ${esc(config.servidor ? config.servidor.replace(/:\d+$/, '') : 'http://IP-DO-NOTEBOOK')}:8091 (se liberado na rede).</p>`;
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
  window.scrollTo(0, 0);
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

  // Alternador de tema: automático → claro → escuro
  const botaoTema = $<HTMLButtonElement>('.botao-tema');
  const NOME_TEMA = { auto: 'automático (segue o aparelho)', claro: 'claro', escuro: 'escuro' } as const;
  const pintarTema = () => {
    const t = config.tema;
    botaoTema.innerHTML = t === 'claro' ? ICONE.temaClaro : t === 'escuro' ? ICONE.temaEscuro : ICONE.temaAuto;
    botaoTema.setAttribute('aria-label', `Tema: ${NOME_TEMA[t]}. Tocar para trocar`);
    botaoTema.title = `Tema: ${NOME_TEMA[t]}`;
  };
  botaoTema.addEventListener('click', () => {
    config.tema = config.tema === 'auto' ? 'claro' : config.tema === 'claro' ? 'escuro' : 'auto';
    pintarTema();
    toast(`Tema ${NOME_TEMA[config.tema]}`);
  });
  pintarTema();
  document.addEventListener('visibilitychange', () => !document.hidden && medirPing());
  aoMudarAtualizacao(pintarIndicadores);
  setInterval(atualizarPendentes, 3000);
  window.addEventListener('hashchange', rotear);
  rotear();
  atualizarPendentes();
  medirPing();
}
