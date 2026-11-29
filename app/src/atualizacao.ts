import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

/**
 * Atualização automática das funcionalidades, sem reinstalar o APK.
 *
 * O app consulta latest.json (publicado pelo GitHub Pages a cada build) ao abrir,
 * ao voltar para a tela e a cada 30 minutos. Se houver versão nova, baixa em segundo plano
 * e a deixa pronta: ela é aplicada ao tocar em "Atualizar agora", ao sair e voltar para o app,
 * ou na próxima abertura. Sem internet, segue com a última versão baixada.
 */
const MANIFESTO = 'https://andreh-m.github.io/base-offline/latest.json';
const INTERVALO_MS = 30 * 60 * 1000;
const CHAVE = 'atualizacao.ultima';

/** Número do build que gerou esta versão (definido pelo GitHub Actions). */
export const VERSAO = String(import.meta.env.VITE_BUILD ?? 'dev');

export type StatusAtualizacao =
  | 'indisponivel' // rodando no navegador: atualização só existe no app instalado
  | 'verificando'
  | 'baixando'
  | 'pronta' // versão nova baixada, aguardando aplicação
  | 'atualizado'
  | 'offline'
  | 'erro';

export interface EstadoAtualizacao {
  status: StatusAtualizacao;
  instalada: string;
  disponivel: string | null;
  progresso: number | null;
  ultimaVerificacao: string | null;
  erro: string | null;
}

const salvo = (() => {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) ?? '{}') as Partial<EstadoAtualizacao>;
  } catch {
    return {};
  }
})();

export const estado: EstadoAtualizacao = {
  status: Capacitor.isNativePlatform() ? 'atualizado' : 'indisponivel',
  instalada: VERSAO,
  disponivel: salvo.disponivel ?? null,
  progresso: null,
  ultimaVerificacao: salvo.ultimaVerificacao ?? null,
  erro: null
};

let idPronta: string | null = null;
const ouvintes = new Set<() => void>();

/** Registra uma função chamada sempre que o estado mudar. Retorna a função que cancela. */
export function aoMudarAtualizacao(fn: () => void) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function atualizar(mudancas: Partial<EstadoAtualizacao>) {
  Object.assign(estado, mudancas);
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ disponivel: estado.disponivel, ultimaVerificacao: estado.ultimaVerificacao }));
  } catch {
    /* sem armazenamento: o estado vale só nesta sessão */
  }
  ouvintes.forEach((fn) => fn());
}

const maior = (a: string | null | undefined, b: string) => Number(a) > Number(b);
let emAndamento: Promise<void> | null = null;

/** Consulta o servidor de atualizações e baixa a versão nova, se houver. */
export function verificarAtualizacao(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve();
  emAndamento ??= (async () => {
    atualizar({ status: 'verificando', erro: null });
    try {
      // Já existe versão baixada esperando? (ex.: baixada numa abertura anterior)
      const pendente = await CapacitorUpdater.getNextBundle();
      if (pendente && maior(pendente.version, VERSAO) && pendente.status !== 'error') {
        idPronta = pendente.id;
      }

      let manifesto: { version: string; url: string; checksum?: string };
      try {
        const res = await fetch(`${MANIFESTO}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Servidor de atualizações respondeu ${res.status}`);
        manifesto = await res.json();
      } catch (err) {
        const semRede = err instanceof TypeError;
        atualizar({
          status: idPronta ? 'pronta' : semRede ? 'offline' : 'erro',
          erro: semRede ? null : String((err as Error).message ?? err)
        });
        return;
      }

      const agora = new Date().toISOString();
      if (!maior(manifesto.version, VERSAO)) {
        atualizar({ status: 'atualizado', disponivel: manifesto.version, ultimaVerificacao: agora });
        return;
      }
      if (idPronta && pendente?.version === String(manifesto.version)) {
        atualizar({ status: 'pronta', disponivel: manifesto.version, ultimaVerificacao: agora });
        return;
      }

      atualizar({ status: 'baixando', disponivel: manifesto.version, progresso: 0, ultimaVerificacao: agora });
      if (!manifesto.checksum) throw new Error('Manifesto de atualização sem checksum');
      // O plugin exige o SHA-256 do pacote e recusa o download se não bater (integridade)
      const bundle = await CapacitorUpdater.download({
        url: manifesto.url,
        version: String(manifesto.version),
        checksum: manifesto.checksum
      });
      await CapacitorUpdater.next({ id: bundle.id }); // aplica sozinha ao sair e voltar para o app
      idPronta = bundle.id;
      atualizar({ status: 'pronta', progresso: null });
    } catch (err) {
      atualizar({ status: 'erro', progresso: null, erro: String((err as Error)?.message ?? err) });
    } finally {
      emAndamento = null;
    }
  })();
  return emAndamento;
}

/** Aplica agora a versão já baixada (o app recarrega na versão nova). */
export async function aplicarAgora() {
  if (idPronta) await CapacitorUpdater.set({ id: idPronta });
}

/** Inicia as verificações automáticas. Chamar uma vez, na abertura do app. */
export async function iniciarAtualizacoes() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    // Confirma que esta versão abriu bem; sem isso o plugin volta para a anterior
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    console.warn('[atualização] notifyAppReady', err);
  }
  CapacitorUpdater.addListener('download', (e) => {
    if (estado.status === 'baixando') atualizar({ progresso: e.percent });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') verificarAtualizacao();
  });
  setInterval(verificarAtualizacao, INTERVALO_MS);
  verificarAtualizacao();
}
