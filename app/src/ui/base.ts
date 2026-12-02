import { VERSAO } from '../atualizacao';

// ── utilidades ─────────────────────────────────────────────────────────
export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const fmtQtd = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
export const fmtData = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const data = (s?: string | null) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? s : fmtData.format(d);
};
export const numero = (s: string) => Number(s.replace(',', '.'));
export const tamanho = (b?: number | null) =>
  b == null ? '—' : b >= 1 << 20 ? `${(b / (1 << 20)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
export const duracao = (ms?: number | null) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

/** "v12" para versões numeradas; "web" na versão web e "dev" em desenvolvimento. */
export const ROTULO_VERSAO = /^\d+$/.test(VERSAO) ? `v${VERSAO}` : VERSAO;

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, raiz: ParentNode = document) => raiz.querySelector(sel) as T;

export function toast(msg: string, tipo: 'ok' | 'erro' = 'ok') {
  const el = document.createElement('div');
  el.className = `toast toast-${tipo}`;
  el.setAttribute('role', 'status');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4000);
}

// ── ícones (traço, herdam a cor do texto) ──────────────────────────────
export const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICONE = {
  wifi: svg('<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M2 9a15 15 0 0 1 20 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>'),
  dados: svg('<path d="M4 20v-3"/><path d="M9 20v-7"/><path d="M14 20v-11"/><path d="M19 20V5"/>'),
  rede: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>'),
  semRede: svg('<path d="M2 9a15 15 0 0 1 6-3.4"/><path d="M5 12.5a10 10 0 0 1 3.5-2.2"/><path d="M16 10.5a10 10 0 0 1 3 2"/><path d="M13.5 6.1A15 15 0 0 1 22 9"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M3 3l18 18"/>'),
  sync: svg('<path d="M20 11a8 8 0 0 0-14.3-4.7L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.7L20 16"/><path d="M20 20v-4h-4"/>'),
  calendario: svg('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17"/><path d="M8 3v4"/><path d="M16 3v4"/>'),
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
  livro: svg('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M8 7h8"/><path d="M8 11h6"/>'),
  info: svg('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".9" fill="currentColor" stroke="none"/>'),
  config: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  lixeira: svg('<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>')
};

/**
 * Ícone único do topo: só as barras de sinal do servidor. Barras acesas pelo ping (4 = rápido,
 * 0 = sem resposta/offline), na cor da qualidade; o ping exato fica no título e na aba Sincronização.
 */
export const iconeBarras = (acesas: number) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">${[
    ['M4 20v-3', 1],
    ['M9.33 20v-7', 2],
    ['M14.67 20v-11', 3],
    ['M20 20v-15', 4]
  ]
    .map(([d, n]) => `<path d="${d}"${Number(n) > acesas ? ' opacity=".25"' : ''}/>`)
    .join('')}</svg>`;
export const barrasPing = (ms: number) => (ms < 100 ? 4 : ms < 250 ? 3 : ms < 500 ? 2 : 1);


// ── estrutura: topo, conteúdo e abas ───────────────────────────────────
export function montarEstrutura() {
  $('#app').innerHTML = `
    <header class="topo">
      <a class="voltar" href="#/" aria-label="Voltar" hidden>${ICONE.voltar}</a>
      <h1 class="titulo">Auto Sync</h1>
      <a class="ind ind-sync ind-conexao" href="#/sync"><span class="icone-conexao">${iconeBarras(0)}</span><span class="selo" hidden></span></a>
      <button class="botao-perfil" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Perfil e opções">${ICONE.perfil}<i class="ponto-aviso" hidden></i></button>
      <div class="menu-perfil" role="menu" hidden>
        <div class="mp-linha">${ICONE.temaAuto}<span>Tema</span>
          <div class="alternador alternador-icones" role="group" aria-label="Tema">
            <button type="button" data-tema="auto" aria-label="Automático" title="Automático">${ICONE.temaAuto}</button>
            <button type="button" data-tema="claro" aria-label="Claro" title="Claro">${ICONE.temaClaro}</button>
            <button type="button" data-tema="escuro" aria-label="Escuro" title="Escuro">${ICONE.temaEscuro}</button>
          </div>
        </div>
        <a role="menuitem" href="#/auditoria">${ICONE.auditoria}<span>Auditoria</span></a>
        <a role="menuitem" href="#/docs">${ICONE.livro}<span>Documentação</span></a>
        <a role="menuitem" class="mp-atualizacoes" href="#/atualizacoes">${ICONE.atualizacoes}<span>Atualizações</span><small>${esc(ROTULO_VERSAO)}</small><i class="ponto-aviso" hidden></i></a>
      </div>
    </header>
    <main id="tela"></main>
    <nav class="abas" aria-label="Seções">
      <a href="#/" data-aba="estoque">${ICONE.estoque}<span>Estoque</span></a>
      <a href="#/sync" data-aba="sync">${ICONE.sync}<span>Sincronização</span></a>
    </nav>
    <div id="toasts" class="toasts"></div>`;
}

export function definirTopo(titulo: string, opcoes: { voltar?: boolean; aba?: string } = {}) {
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

// ── telas ──────────────────────────────────────────────────────────────
export type Tela = (signal: AbortSignal, ...args: string[]) => void;

/** Executa fn sempre que o evento acontecer, até a tela ser trocada. */
export function enquantoAberta(signal: AbortSignal, assinar: (fn: () => void) => () => void, fn: () => void) {
  fn();
  const cancelar = assinar(fn);
  signal.addEventListener('abort', () => cancelar());
}
export const aoIndicadores = (fn: () => void) => {
  document.addEventListener('indicadores', fn);
  return () => document.removeEventListener('indicadores', fn);
};
