/**
 * Histórico do tráfego por categoria (tela Tráfego): uma linha por hora, 31 dias, no armazém
 * (IndexedDB). Cada linha guarda [recebidos, enviados] de cada categoria naquela hora.
 */
import { lerArmazem, gravarArmazem } from './armazem';
import type { Categoria } from './trafego';

export const CHAVE_DETALHE = 'trafegoCategorias';
const HORAS = 31 * 24;

export interface HoraTrafego {
  /** Hora desde 1970 (Date.now() / 3600e3, arredondado para baixo). */
  h: number;
  c: Partial<Record<Categoria, [number, number]>>;
}

let linhas: HoraTrafego[] | null = null;
const historico = () => {
  if (!linhas) {
    const v = lerArmazem<unknown>(CHAVE_DETALHE, []);
    linhas = Array.isArray(v) ? (v as HoraTrafego[]) : [];
  }
  return linhas;
};

let gravar: ReturnType<typeof setTimeout> | undefined;

/** Soma a leitura do contador (lerTrafego().categorias) na hora atual. */
export function somarDetalhe(cats: Partial<Record<Categoria, [number, number]>>) {
  const entradas = Object.entries(cats) as [Categoria, [number, number]][];
  if (!entradas.length) return;
  const h = Math.floor(Date.now() / 3600e3);
  const hist = historico();
  let atual = hist.at(-1);
  if (!atual || atual.h !== h) {
    atual = { h, c: {} };
    hist.push(atual);
    while (hist.length && hist[0].h <= h - HORAS) hist.shift();
  }
  for (const [k, [d, u]] of entradas) {
    const c = (atual.c[k] ??= [0, 0]);
    c[0] += d;
    c[1] += u;
  }
  gravar ??= setTimeout(() => {
    gravar = undefined;
    gravarArmazem(CHAVE_DETALHE, historico());
  }, 10000);
}

/** Soma por categoria das horas a partir de `desdeMs` (inclui a hora atual). */
export function detalheDesde(desdeMs: number) {
  const desde = Math.floor(desdeMs / 3600e3);
  const r: Partial<Record<Categoria, [number, number]>> = {};
  for (const l of historico()) {
    if (l.h < desde) continue;
    for (const [k, [d, u]] of Object.entries(l.c) as [Categoria, [number, number]][]) {
      const t = (r[k] ??= [0, 0]);
      t[0] += d;
      t[1] += u;
    }
  }
  return r;
}

/** Soma por categoria das horas que tocam a janela [inicioMs, fimMs] (resolução de 1 h). */
export function detalheEntre(inicioMs: number, fimMs: number) {
  const de = Math.floor(inicioMs / 3600e3);
  const ate = Math.floor((fimMs - 1) / 3600e3); // fim em hora cheia não inclui a hora seguinte
  const r: Partial<Record<Categoria, [number, number]>> = {};
  for (const l of historico()) {
    if (l.h < de || l.h > ate) continue;
    for (const [k, [d, u]] of Object.entries(l.c) as [Categoria, [number, number]][]) {
      const t = (r[k] ??= [0, 0]);
      t[0] += d;
      t[1] += u;
    }
  }
  return r;
}

/** Linhas por hora (mais antigas primeiro), para o detalhamento por dia. */
export const horasTrafego = () => historico();
