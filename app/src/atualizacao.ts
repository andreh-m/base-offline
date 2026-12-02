import { Capacitor, registerPlugin } from '@capacitor/core';
import { contar } from './trafego';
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
 * Qual é a versão mais nova: primeiro o servidor local (/api/atualizacoes); se ele tiver versão
 * mais nova que a instalada, atualiza pela rede local. Senão, o GitHub Pages (fonte oficial).
 * O download sai do servidor local quando ele tem a mesma versão e checksum (rede local,
 * sem gastar internet); se falhar, tenta pelo GitHub, e vice-versa (ver api/src/atualizacoes.js).
 */
const MANIFESTO = 'https://andreh-m.github.io/base-offline/latest.json';
export const PAGINA_APK = 'https://github.com/andreh-m/base-offline/releases/latest';
/** Opções do intervalo de verificação, em minutos (0 = só ao abrir e ao voltar para o app). */
export const OPCOES_INTERVALO_MIN = [1, 5, 15, 30, 60, 0];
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
  apk_tamanho?: number;
}

export type FonteAtualizacao = 'local' | 'github';

interface Manifesto extends InfoVersao {
  url: string;
  /** Só no espelho do servidor local: o pacote servido pelo próprio servidor. */
  url_local?: string;
  /** APK da versão (GitHub Releases) e checksum, gerados pelo pipeline. */
  apk_url?: string;
  apk_sha256?: string;
  /** Só no espelho do servidor local: o APK servido pelo próprio servidor. */
  apk_local?: string;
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
  /** De onde o pacote foi baixado (registros antigos não têm). */
  baixadaDe?: FonteAtualizacao | null;
  /** O que mudou (para a notificação de instalada). */
  notas?: string[];
}

export type StatusAtualizacao =
  | 'indisponivel' // navegador: atualização só existe no app instalado
  | 'verificando'
  | 'disponivel' // versão nova encontrada, aguardando download
  | 'baixando'
  | 'pronta' // baixada e conferida, aguardando aplicação
  | 'exige_apk' // a versão nova muda partes nativas: só instalando o APK
  | 'baixando_apk' // baixando o APK pelo próprio app
  | 'apk_pronto' // APK baixado e conferido: falta a pessoa confirmar a instalação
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
  /** Quem definiu a versão mais nova na última verificação: GitHub (online) ou servidor local (offline). */
  fonte: FonteAtualizacao | null;
  /** De onde saiu o último download. */
  fonteDownload: FonteAtualizacao | null;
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
  fonte: salvo.fonte ?? null,
  fonteDownload: salvo.fonteDownload ?? null
};

let idPronta: string | null = null;
let manifestoAtual: Manifesto | null = null;
/** Fontes de download da versão escolhida, em ordem de preferência (local primeiro). */
let fontesDownload: Manifesto[] = [];
/** Último manifesto lido do servidor local (para baixar o APK pela rede local). */
let manifestoDoServidor: Manifesto | null = null;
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
    fonte: estado.fonte,
    fonteDownload: estado.fonteDownload
  });
  ouvintes.forEach((fn) => fn());
}

/** a é mais nova que b? Compara por partes: 34.10 > 34.9 > 34 (versões locais têm decimal). */
export function maior(a: string | number | null | undefined, b: string | number) {
  const pa = String(a ?? '').split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  if (!String(a ?? '') || pa.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

/** O que mudou, para o texto das notificações (uma nota por linha). */
const textoNotas = (notas?: string[] | null) => (notas?.length ? notas.map((n) => `• ${n}`).join('\n') : '');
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
      if (m.exige_apk) {
        // Versão que exige APK: com o instalador (APK da v10 em diante), o app baixa o APK
        // sozinho (mesma regra do Wi-Fi) e só falta a pessoa confirmar a instalação.
        if (!instaladorDisponivel()) return atualizar({ status: 'exige_apk', ...comum });
        const { baixado } = await InstaladorApk.baixado({ versao: String(m.version) }).catch(() => ({ baixado: false }));
        if (baixado) return atualizar({ status: 'apk_pronto', ...comum });
        atualizar({ status: 'exige_apk', ...comum });
        if (opcoes.forcarDownload || podeBaixarAgora()) await baixarApk();
        return;
      }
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

/**
 * Chave pública (ECDSA P-256) que confere a assinatura dos manifestos. A privada fica no segredo
 * ATUALIZACAO_CHAVE_PRIVADA do GitHub e em .chaves/ no notebook (ver scripts/assinar-manifesto.mjs).
 */
const CHAVE_PUBLICA: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'k827F-qsoxj5uZkvzFxeob-RqohhTsTwj5qNSMc-kwo',
  y: 'bMlkXm2_1agUFWQZR8-u4t7-pTWBWuRmwIBbHD3nD1s'
};
let chaveImportada: Promise<CryptoKey> | null = null;

/** A assinatura do manifesto confere? (mesmo texto de scripts/assinar-manifesto.mjs) */
async function assinaturaValida(m: Manifesto): Promise<boolean> {
  const assinatura = (m as Manifesto & { assinatura?: string }).assinatura;
  if (!assinatura || !crypto?.subtle) return false;
  try {
    chaveImportada ??= crypto.subtle.importKey('jwk', CHAVE_PUBLICA, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const texto = ['base-offline', m.version, m.checksum ?? '', m.apk_sha256 ?? '', m.exige_apk ? '1' : '0'].join('|');
    const sig = Uint8Array.from(atob(assinatura), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await chaveImportada, sig, new TextEncoder().encode(texto));
  } catch {
    return false;
  }
}

/** Lê um manifesto e resolve a URL do pacote (relativa no espelho local). */
async function lerManifesto(endereco: string, fonte: FonteAtualizacao, timeoutMs: number): Promise<Manifesto> {
  const res = await fetch(`${endereco}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Servidor de atualizações respondeu ${res.status}`);
  const m = (await res.json()) as Manifesto;
  return {
    ...m,
    url: new URL(m.url, endereco).href,
    url_local: m.url_local ? new URL(m.url_local, endereco).href : undefined,
    apk_local: m.apk_local ? new URL(m.apk_local, endereco).href : undefined,
    fonte
  };
}

/**
 * Rede local primeiro: se o servidor local tem versão mais nova que a instalada (espelhada do
 * GitHub ou publicada só nele, ver scripts/publicar-local.mjs), atualiza por ele, sem consultar
 * a internet. Só quando o servidor não responde ou não tem nada mais novo, consulta o GitHub.
 * O download sai do servidor local quando ele tem a mesma versão e checksum; se falhar, do GitHub.
 */
async function buscarManifesto(): Promise<Manifesto> {
  const lido = config.servidor ? await lerManifesto(`${config.servidor}/api/atualizacoes/latest.json`, 'local', 5000).catch(() => null) : null;
  // O servidor local é http: só decide a versão se o manifesto estiver assinado pelo pipeline
  // (ou por scripts/publicar-local.mjs). Sem assinatura válida, serve só de espelho de download
  // quando o checksum bater com o do GitHub (https).
  const assinado = lido ? await assinaturaValida(lido) : false;
  if (lido && !assinado) console.warn('[atualização] manifesto do servidor local sem assinatura válida; usando o GitHub');
  const doLocal = assinado ? lido : null;
  manifestoDoServidor = doLocal;
  // Do espelho, baixa primeiro o pacote local (rede local) e, se falhar, o endereço do GitHub
  const peloLocal = (m: Manifesto): Manifesto[] =>
    m.url_local && m.url_local !== m.url ? [{ ...m, url: m.url_local }, { ...m, fonte: 'github' }] : [m];
  if (doLocal && maior(doLocal.version, VERSAO)) {
    fontesDownload = peloLocal(doLocal);
    return doLocal;
  }
  try {
    const m = await lerManifesto(MANIFESTO, 'github', 15000);
    // Espelho com a mesma versão e checksum do GitHub: baixa pela rede local (o checksum que vale é o do GitHub)
    const espelho = doLocal ?? lido;
    const localIgual = espelho && espelho.version === m.version && espelho.checksum === m.checksum;
    if (localIgual && !manifestoDoServidor) manifestoDoServidor = espelho;
    fontesDownload = localIgual ? [...peloLocal(espelho).slice(0, 1), m] : [m];
    return m;
  } catch (err) {
    if (doLocal) {
      fontesDownload = peloLocal(doLocal);
      return doLocal;
    }
    throw err;
  }
}

async function baixar() {
  const m = manifestoAtual;
  if (!m) return;
  if (!m.checksum) throw new Error('Manifesto de atualização sem checksum');
  const inicio = Date.now();
  atualizar({ status: 'baixando', progresso: 0, inicioDownload: inicio });
  notificarProgresso(`Baixando a versão v${m.version}`, '0% · atualização do Auto Sync', 0);
  // O plugin exige o SHA-256 do pacote e recusa o download se não bater (integridade).
  // Plano B: se a fonte escolhida falhar (ex.: servidor local reiniciando), tenta a outra fonte
  // com a mesma versão e o mesmo checksum.
  let bundle: Awaited<ReturnType<typeof CapacitorUpdater.download>> | null = null;
  let baixadaDe: FonteAtualizacao | null = null;
  let erro: unknown = null;
  for (const fonte of fontesDownload.length ? fontesDownload : [m]) {
    try {
      atualizar({ fonteDownload: fonte.fonte ?? null, progresso: 0 });
      bundle = await CapacitorUpdater.download({ url: fonte.url, version: String(m.version), checksum: m.checksum });
      baixadaDe = fonte.fonte ?? null;
      // O plugin baixa por fora do fetch: conta o pacote pelo tamanho do manifesto
      if (m.tamanho) contar('atualizacoes', m.tamanho, 0);
      break;
    } catch (err) {
      console.warn(`[atualização] download pela fonte ${fonte.fonte} falhou`, err);
      erro = err;
    }
  }
  if (!bundle) {
    notificarProgresso('Falha ao baixar a atualização', `Versão v${m.version}: tenta de novo mais tarde`, -1, true);
    throw erro;
  }
  await CapacitorUpdater.next({ id: bundle.id }); // aplica sozinha ao sair e voltar para o app
  idPronta = bundle.id;
  gravarJson(CHAVE_PENDENTE, {
    de: VERSAO,
    para: String(m.version),
    tamanho: m.tamanho ?? null,
    baixadaEm: new Date().toISOString(),
    duracaoDownloadMs: Date.now() - inicio,
    aplicadaEm: null,
    duracaoAplicacaoMs: null,
    baixadaDe,
    notas: m.notas ?? []
  } satisfies RegistroAtualizacao);
  atualizar({ status: 'pronta', progresso: null, inicioDownload: null });
  notificarProgresso(`Versão v${m.version} baixada`, ['Instala sozinha quando você não estiver digitando', textoNotas(m.notas)].filter(Boolean).join('\n'), -1);
  aplicarQuandoLivre();
}

/**
 * Instalação automática: em segundo plano aplica na hora (o recarregamento não aparece); com o
 * app na tela, aplica assim que a pessoa não estiver digitando (o app recarrega na versão nova).
 */
function aplicarQuandoLivre() {
  const tentar = () => {
    if (estado.status !== 'pronta') return;
    if (document.hidden) return void aplicarAgora();
    const ativo = document.activeElement as HTMLElement | null;
    const digitando = ativo != null && /^(INPUT|TEXTAREA|SELECT)$/.test(ativo.tagName);
    if (digitando) return void setTimeout(tentar, 5000);
    aplicarAgora();
  };
  setTimeout(tentar, document.hidden ? 0 : 3000);
}

// ── APK de versões que exigem instalação ─────────────────────────────────
interface InstaladorApkPlugin {
  baixar(opcoes: { urls: string[]; sha256?: string; versao: string }): Promise<{ origem: string; bytes: number }>;
  baixado(opcoes: { versao: string }): Promise<{ baixado: boolean }>;
  /** APK v38+: instala pelo PackageInstaller (sem confirmação quando o Android permite); notas vão para o "atualizado". */
  instalar(opcoes: { versao: string; notas?: string; primeiroPlano?: boolean }): Promise<{ status: 'instalador' | 'permissao' }>;
  addListener(evento: 'progresso', fn: (e: { percent: number }) => void): Promise<{ remove: () => void }>;
}
const InstaladorApk = registerPlugin<InstaladorApkPlugin>('InstaladorApk');

/** O APK instalado tem o instalador próprio (plugin nativo, a partir do APK da v10)? */
export const instaladorDisponivel = () => nativo && Capacitor.isPluginAvailable('InstaladorApk');

const CHAVE_NOTAS_APK = 'atualizacao.notasApk';

/** Baixa o APK da versão nova: servidor local primeiro, GitHub como plano B, conferindo o SHA-256. */
async function baixarApk() {
  const m = manifestoAtual;
  if (!m) return;
  const versao = String(m.version);
  const local = manifestoDoServidor && String(manifestoDoServidor.version) === versao ? manifestoDoServidor.apk_local : undefined;
  const github = m.apk_url ?? `https://github.com/andreh-m/base-offline/releases/download/v${versao}/estoque.apk`;
  const urls = [local, github].filter((u): u is string => Boolean(u));
  atualizar({ status: 'baixando_apk', progresso: 0, inicioDownload: Date.now(), fonteDownload: local ? 'local' : 'github' });
  notificarProgresso(`Baixando o APK v${versao}`, '0% · instalação do Auto Sync', 0);
  try {
    const r = await InstaladorApk.baixar({ urls, sha256: m.apk_sha256, versao });
    if (r.origem !== 'cache' && m.apk_tamanho) contar('atualizacoes', m.apk_tamanho, 0); // download nativo
    atualizar({
      status: 'apk_pronto',
      progresso: null,
      inicioDownload: null,
      fonteDownload: r.origem === 'cache' ? estado.fonteDownload : local && r.origem === local ? 'local' : 'github'
    });
    notificarProgresso(`APK v${versao} baixado`, ['Instalando: o app reinicia sozinho', textoNotas(m.notas)].filter(Boolean).join('\n'), -1, true);
    // Guarda o que mudou para a notificação de "atualizado" depois que o APK substituir o app
    try {
      localStorage.setItem(CHAVE_NOTAS_APK, JSON.stringify({ versao, notas: m.notas ?? [] }));
    } catch {
      /* sem armazenamento */
    }
    // Instala sozinho: APK v38+ sem confirmação quando o Android permite (ver docs › Atualizações);
    // senão, pede a confirmação na tela ou, com o app em segundo plano, por notificação
    instalarApk().catch(() => {});
  } catch (err) {
    notificarProgresso('Falha ao baixar o APK', `Versão v${versao}: tenta de novo mais tarde`, -1, true);
    atualizar({ status: 'erro', progresso: null, inicioDownload: null, erro: String((err as Error)?.message ?? err) });
  }
}

/** Baixa agora o APK da versão disponível, mesmo em dados móveis. */
export function baixarApkAgora() {
  if (estado.status === 'baixando_apk') return Promise.resolve();
  if (manifestoAtual?.exige_apk) return baixarApk();
  return verificarAtualizacao({ forcarDownload: true });
}

/**
 * Abre a instalação do APK baixado. Na primeira vez, o Android pede para permitir que o app
 * instale apps: devolve 'permissao' e a pessoa toca em Instalar de novo depois de permitir.
 */
export async function instalarApk(): Promise<'instalador' | 'permissao' | null> {
  const versao = estado.disponivel?.version;
  if (!versao || !instaladorDisponivel()) return null;
  const r = await InstaladorApk.instalar({ versao: String(versao), notas: textoNotas(estado.disponivel?.notas), primeiroPlano: !document.hidden });
  return r.status;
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
  notificarProgresso(`Instalando a versão v${p?.para ?? estado.disponivel?.version ?? ''}`, 'O app vai reiniciar em instantes', -1);
  await CapacitorUpdater.set({ id: idPronta });
}

/** Apaga a lista de atualizações aplicadas neste aparelho. */
export function limparHistoricoAplicadas() {
  gravarJson(CHAVE_APLICADAS, []);
  atualizar({ aplicadas: [] });
}

/** Ao abrir numa versão recém-aplicada, conclui o registro com o horário e o tempo de aplicação. */
function registrarAplicacao(): boolean {
  const p = lerJson<(RegistroAtualizacao & { aplicandoDesde?: number }) | null>(CHAVE_PENDENTE, null);
  if (!p || p.para !== VERSAO) return false;
  const { aplicandoDesde, ...registro } = p;
  registro.aplicadaEm = new Date().toISOString();
  registro.duracaoAplicacaoMs = aplicandoDesde ? Date.now() - aplicandoDesde : null;
  const aplicadas = [registro, ...estado.aplicadas].slice(0, 20);
  gravarJson(CHAVE_APLICADAS, aplicadas);
  gravarJson(CHAVE_PENDENTE, null);
  estado.aplicadas = aplicadas;
  notificarProgresso('Auto Sync atualizado', [`Versão v${VERSAO} instalada`, textoNotas(registro.notas)].filter(Boolean).join('\n'), -1, true);
  return true;
}

let timerVerificacao: ReturnType<typeof setInterval> | undefined;

/** (Re)agenda a verificação periódica conforme config.intervaloAtualizacaoMin. */
export function reagendarVerificacao() {
  clearInterval(timerVerificacao);
  const min = config.intervaloAtualizacaoMin;
  if (min > 0) timerVerificacao = setInterval(verificarAtualizacao, min * 60 * 1000);
  configurarSegundoPlano();
}

// ── verificação em segundo plano e notificações (plugin nativo, APK da v21 em diante) ──
interface AtualizacaoFundoPlugin {
  configurar(o: { versao: string; manifesto: string; servidor: string; intervaloMin: number }): Promise<{ intervaloMin: number }>;
  pedirPermissao(): Promise<{ permitido: boolean }>;
  notificar(o: { titulo: string; texto: string }): Promise<void>;
  /** APK v34+: notificação de progresso (barra), atualizada no lugar. */
  progresso(o: { titulo: string; texto: string; percent?: number; fim?: boolean }): Promise<void>;
  limparProgresso(): Promise<void>;
  /** APK com badge: aviso de versão nova que fica até atualizar (acende o badge do ícone). */
  avisarDisponivel(o: { versao: string; notas?: string }): Promise<void>;
  limparAviso(): Promise<void>;
}
const AtualizacaoFundo = registerPlugin<AtualizacaoFundoPlugin>('AtualizacaoFundo');
const fundoDisponivel = () => nativo && Capacitor.isPluginAvailable('AtualizacaoFundo');

/** Agenda a verificação com o app fechado (mínimo de 15 min, regra do Android). */
export async function configurarSegundoPlano() {
  if (!fundoDisponivel()) return;
  try {
    await AtualizacaoFundo.configurar({
      versao: VERSAO,
      manifesto: MANIFESTO,
      servidor: config.servidor,
      intervaloMin: Math.max(15, config.intervaloAtualizacaoMin || 15)
    });
    await AtualizacaoFundo.pedirPermissao();
  } catch (err) {
    console.warn('[atualização] segundo plano', err);
  }
}

/**
 * Badge no ícone do app: aceso enquanto houver versão nova que não se instala sozinha agora
 * (APK a confirmar, ou download esperando o Wi-Fi). Apagado quando o app está na mais nova.
 */
function atualizarBadge() {
  if (!fundoDisponivel()) return;
  const v = estado.disponivel?.version;
  const pendente =
    ['exige_apk', 'apk_pronto', 'baixando_apk'].includes(estado.status) ||
    (estado.status === 'disponivel' && !podeBaixarAgora()) || // esperando o Wi-Fi
    (estado.status === 'pronta' && document.hidden);
  if (estado.status === 'atualizado') AtualizacaoFundo.limparAviso().catch(() => {});
  else if (pendente && v) AtualizacaoFundo.avisarDisponivel({ versao: String(v), notas: textoNotas(estado.disponivel?.notas) }).catch(() => {});
}

function notificar(titulo: string, texto: string) {
  if (fundoDisponivel()) AtualizacaoFundo.notificar({ titulo, texto }).catch(() => {});
}

let ultimoProgresso = '';
/**
 * Notificação com o progresso do download e da instalação (barra que avança, sem som).
 * percent -1 = sem porcentagem; fim = concluída ou com erro (pode ser dispensada).
 * APKs anteriores à v34 não têm a barra: só a mensagem final vira notificação comum.
 */
function notificarProgresso(titulo: string, texto: string, percent = -1, fim = false) {
  if (!fundoDisponivel()) return;
  // Só repassa quando muda algo visível (a cada 5%), para não sobrecarregar
  const passo = percent >= 0 ? Math.floor(percent / 5) * 5 : -1;
  const chave = `${titulo}|${texto}|${passo}|${fim}`;
  if (chave === ultimoProgresso) return;
  ultimoProgresso = chave;
  AtualizacaoFundo.progresso({ titulo, texto, percent: passo, fim }).catch(() => {
    if (fim) notificar(titulo, texto);
  });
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
  // Abriu numa versão nova: pacote web (registrarAplicacao) ou APK instalado por cima
  const registrou = registrarAplicacao();
  const versaoAnterior = localStorage.getItem('atualizacao.versaoAberta');
  if (!registrou && versaoAnterior && versaoAnterior !== VERSAO) {
    // APK instalado por cima: as notas foram guardadas ao baixar o APK
    const apk = lerJson<{ versao: string; notas: string[] } | null>(CHAVE_NOTAS_APK, null);
    const notas = apk && apk.versao === VERSAO ? textoNotas(apk.notas) : '';
    notificarProgresso('Auto Sync atualizado', [`Versão v${VERSAO} instalada`, notas].filter(Boolean).join('\n'), -1, true);
  }
  try {
    localStorage.setItem('atualizacao.versaoAberta', VERSAO);
  } catch {
    /* sem armazenamento */
  }
  CapacitorUpdater.addListener('download', (e) => {
    if (estado.status !== 'baixando') return;
    atualizar({ progresso: e.percent });
    notificarProgresso(`Baixando a versão v${estado.disponivel?.version ?? ''}`, `${e.percent}% · atualização do Auto Sync`, e.percent);
  });
  if (instaladorDisponivel()) {
    InstaladorApk.addListener('progresso', (e) => {
      if (estado.status !== 'baixando_apk') return;
      atualizar({ progresso: e.percent });
      notificarProgresso(`Baixando o APK v${estado.disponivel?.version ?? ''}`, `${e.percent}% · instalação do Auto Sync`, e.percent);
    });
  }
  // Ao voltar e ao sair do app: ao sair, a versão nova baixa e se aplica em segundo plano
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' || estado.status !== 'pronta') verificarAtualizacao();
    else aplicarQuandoLivre();
  });
  let ultimoStatus = '';
  aoMudarAtualizacao(() => {
    if (estado.status === ultimoStatus) return;
    ultimoStatus = estado.status;
    atualizarBadge();
  });
  aoMudarConexao(() => {
    if (conexao.online && ['offline', 'erro', 'disponivel'].includes(estado.status)) verificarAtualizacao();
  });
  reagendarVerificacao();
  verificarAtualizacao();
}
