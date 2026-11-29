import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { conexao, aoMudarConexao } from './conexao';
import { config } from './config';

/**
 * Controle de versões e atualização automática, sem reinstalar o APK.
 *
 * O app consulta latest.json (publicado pelo GitHub Pages a cada build) ao abrir, ao voltar
 * para a tela, quando a internet volta e a cada 30 minutos. O manifesto traz versão, tamanho,
 * notas e o histórico recente. A versão nova é baixada (automaticamente, por padrão só em Wi-Fi),
 * conferida pelo SHA-256 e aplicada ao tocar em "Atualizar agora", ao sair e voltar para o app
 * ou na próxima abertura. Cada atualização aplicada fica registrada neste aparelho com tamanho
 * e tempo gasto.
 *
 * Fontes: o GitHub Pages e o espelho do servidor de sincronização (/api/atualizacoes), quando
 * houver um servidor configurado. As duas são consultadas juntas e vale a versão maior; no empate,
 * o servidor local, para baixar pela rede local. Assim os aparelhos se atualizam sem internet,
 * desde que o servidor já tenha espelhado a versão (ver api/src/atualizacoes.js).
 */
const MANIFESTO = 'https://andreh-m.github.io/base-offline/latest.json';
export const PAGINA_APK = 'https://github.com/andreh-m/base-offline/releases/latest';
const INTERVALO_MS = 30 * 60 * 1000;
const CHAVE_ESTADO = 'atualizacao.estado';
const CHAVE_PENDENTE = 'atualizacao.pendente';
const CHAVE_APLICADAS = 'atualizacao.aplicadas';

/** Número da versão em execução (definido pelo GitHub Actions no build). */
export const VERSAO = String(import.meta.env.VITE_BUILD ?? 'dev');

export interface InfoVersao {
  version: string;
  data?: string;
  tamanho?: number;
  notas?: string[];
  exige_apk?: boolean;
}

export type FonteAtualizacao = 'local' | 'github';

interface Manifesto extends InfoVersao {
  url: string;
  fonte?: FonteAtualizacao;
  checksum?: string;
  historico?: InfoVersao[];
}

/** Registro local de uma atualização aplicada neste aparelho. */
export interface RegistroAtualizacao {
  de: string;
  para: string;
  tamanho: number | null;
  baixadaEm: string;
  duracaoDownloadMs: number;
  aplicadaEm: string | null;
  duracaoAplicacaoMs: number | null;
}

export type StatusAtualizacao =
  | 'indisponivel' // navegador: atualização só existe no app instalado
  | 'verificando'
  | 'disponivel' // versão nova encontrada, aguardando download
  | 'baixando'
  | 'pronta' // baixada e conferida, aguardando aplicação
  | 'exige_apk' // a versão nova muda partes nativas: só instalando o APK
  | 'atualizado'
  | 'offline'
  | 'erro';

export interface EstadoAtualizacao {
  status: StatusAtualizacao;
  instalada: string;
  disponivel: InfoVersao | null;
  historico: InfoVersao[];
  progresso: number | null;
  inicioDownload: number | null;
  ultimaVerificacao: string | null;
  erro: string | null;
  aplicadas: RegistroAtualizacao[];
  /** De onde veio a última verificação: servidor local ou GitHub. */
  fonte: FonteAtualizacao | null;
}

function lerJson<T>(chave: string, padrao: T): T {
  try {
    const v = localStorage.getItem(chave);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch {
    return padrao;
  }
}
function gravarJson(chave: string, valor: unknown) {
  try {
    if (valor == null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

const salvo = lerJson<Partial<EstadoAtualizacao>>(CHAVE_ESTADO, {});
const nativo = Capacitor.isNativePlatform();

export const estado: EstadoAtualizacao = {
  status: nativo ? 'atualizado' : 'indisponivel',
  instalada: VERSAO,
  disponivel: salvo.disponivel ?? null,
  historico: salvo.historico ?? [],
  progresso: null,
  inicioDownload: null,
  ultimaVerificacao: salvo.ultimaVerificacao ?? null,
  erro: null,
  aplicadas: lerJson<RegistroAtualizacao[]>(CHAVE_APLICADAS, []),
  fonte: salvo.fonte ?? null
};

let idPronta: string | null = null;
let manifestoAtual: Manifesto | null = null;
const ouvintes = new Set<() => void>();

export function aoMudarAtualizacao(fn: () => void) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function atualizar(mudancas: Partial<EstadoAtualizacao>) {
  Object.assign(estado, mudancas);
  gravarJson(CHAVE_ESTADO, {
    disponivel: estado.disponivel,
    historico: estado.historico,
    ultimaVerificacao: estado.ultimaVerificacao,
    fonte: estado.fonte
  });
  ouvintes.forEach((fn) => fn());
}

const maior = (a: string | null | undefined, b: string) => Number(a) > Number(b);
const podeBaixarAgora = () => !config.atualizarSoWifi || conexao.tipo !== 'cellular';
let emAndamento: Promise<void> | null = null;

/** Consulta o manifesto e, se permitido, baixa a versão nova. */
export function verificarAtualizacao(opcoes: { forcarDownload?: boolean } = {}): Promise<void> {
  if (!nativo) return Promise.resolve();
  emAndamento ??= (async () => {
    atualizar({ status: 'verificando', erro: null });
    try {
      const pendente = await CapacitorUpdater.getNextBundle();
      if (pendente && maior(pendente.version, VERSAO) && pendente.status !== 'error') idPronta = pendente.id;

      let m: Manifesto;
      try {
        m = await buscarManifesto();
      } catch (err) {
        const semRede = err instanceof TypeError || !conexao.online;
        atualizar({
          status: idPronta ? 'pronta' : semRede ? 'offline' : 'erro',
          erro: semRede ? null : String((err as Error).message ?? err)
        });
        return;
      }

      manifestoAtual = m;
      const { url: _u, checksum: _c, fonte, historico, ...info } = m;
      const comum = {
        disponivel: info,
        historico: historico ?? [],
        ultimaVerificacao: new Date().toISOString(),
        fonte: fonte ?? null
      };

      if (!maior(m.version, VERSAO)) return atualizar({ status: 'atualizado', ...comum });
      if (m.exige_apk) return atualizar({ status: 'exige_apk', ...comum });
      if (idPronta && pendente?.version === String(m.version)) return atualizar({ status: 'pronta', ...comum });

      atualizar({ status: 'disponivel', ...comum });
      if (opcoes.forcarDownload || podeBaixarAgora()) await baixar();
    } catch (err) {
      atualizar({ status: 'erro', progresso: null, inicioDownload: null, erro: String((err as Error)?.message ?? err) });
    } finally {
      emAndamento = null;
    }
  })();
  return emAndamento;
}

/** Lê um manifesto e resolve a URL do pacote (relativa no espelho local). */
async function lerManifesto(endereco: string, fonte: FonteAtualizacao, timeoutMs: number): Promise<Manifesto> {
  const res = await fetch(`${endereco}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Servidor de atualizações respondeu ${res.status}`);
  const m = (await res.json()) as Manifesto;
  return { ...m, url: new URL(m.url, endereco).href, fonte };
}

/** Consulta o espelho local e o GitHub ao mesmo tempo e fica com a versão maior (no empate, o local). */
async function buscarManifesto(): Promise<Manifesto> {
  const fontes = [lerManifesto(MANIFESTO, 'github', 15000)];
  if (config.servidor) fontes.unshift(lerManifesto(`${config.servidor}/api/atualizacoes/latest.json`, 'local', 5000));
  const resultados = await Promise.allSettled(fontes);
  const ok = resultados.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!ok.length) throw (resultados.at(-1) as PromiseRejectedResult).reason;
  return ok.reduce((melhor, m) => (maior(m.version, melhor.version) ? m : melhor));
}

async function baixar() {
  const m = manifestoAtual;
  if (!m) return;
  if (!m.checksum) throw new Error('Manifesto de atualização sem checksum');
  const inicio = Date.now();
  atualizar({ status: 'baixando', progresso: 0, inicioDownload: inicio });
  // O plugin exige o SHA-256 do pacote e recusa o download se não bater (integridade)
  const bundle = await CapacitorUpdater.download({ url: m.url, version: String(m.version), checksum: m.checksum });
  await CapacitorUpdater.next({ id: bundle.id }); // aplica sozinha ao sair e voltar para o app
  idPronta = bundle.id;
  gravarJson(CHAVE_PENDENTE, {
    de: VERSAO,
    para: String(m.version),
    tamanho: m.tamanho ?? null,
    baixadaEm: new Date().toISOString(),
    duracaoDownloadMs: Date.now() - inicio,
    aplicadaEm: null,
    duracaoAplicacaoMs: null
  } satisfies RegistroAtualizacao);
  atualizar({ status: 'pronta', progresso: null, inicioDownload: null });
}

/** Baixa agora a versão disponível, mesmo em dados móveis. */
export function baixarAgora() {
  return verificarAtualizacao({ forcarDownload: true });
}

/** Aplica agora a versão já baixada (o app recarrega na versão nova). */
export async function aplicarAgora() {
  if (!idPronta) return;
  const p = lerJson<RegistroAtualizacao | null>(CHAVE_PENDENTE, null);
  if (p) gravarJson(CHAVE_PENDENTE, { ...p, aplicandoDesde: Date.now() });
  await CapacitorUpdater.set({ id: idPronta });
}

/** Ao abrir numa versão recém-aplicada, conclui o registro com o horário e o tempo de aplicação. */
function registrarAplicacao() {
  const p = lerJson<(RegistroAtualizacao & { aplicandoDesde?: number }) | null>(CHAVE_PENDENTE, null);
  if (!p || p.para !== VERSAO) return;
  const { aplicandoDesde, ...registro } = p;
  registro.aplicadaEm = new Date().toISOString();
  registro.duracaoAplicacaoMs = aplicandoDesde ? Date.now() - aplicandoDesde : null;
  const aplicadas = [registro, ...estado.aplicadas].slice(0, 20);
  gravarJson(CHAVE_APLICADAS, aplicadas);
  gravarJson(CHAVE_PENDENTE, null);
  estado.aplicadas = aplicadas;
}

/** Inicia o controle de versões. Chamar uma vez, na abertura do app. */
export async function iniciarAtualizacoes() {
  if (!nativo) return;
  try {
    // Confirma que esta versão abriu bem; sem isso o plugin volta para a anterior
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    console.warn('[atualização] notifyAppReady', err);
  }
  registrarAplicacao();
  CapacitorUpdater.addListener('download', (e) => {
    if (estado.status === 'baixando') atualizar({ progresso: e.percent });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') verificarAtualizacao();
  });
  aoMudarConexao(() => {
    if (conexao.online && ['offline', 'erro', 'disponivel'].includes(estado.status)) verificarAtualizacao();
  });
  setInterval(verificarAtualizacao, INTERVALO_MS);
  verificarAtualizacao();
}
