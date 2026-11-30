/**
 * Armazém de dados maiores do aparelho (históricos do cartão Conexão) no IndexedDB.
 *
 * O localStorage é síncrono (trava a tela enquanto grava) e limitado a ~5 MB; os históricos de
 * 31 dias por hora de várias métricas passam disso com o tempo. Aqui a leitura é feita uma vez na
 * abertura (carregarArmazem) e fica em memória; as gravações são assíncronas.
 * Chaves que ainda estiverem no localStorage (versões anteriores) são migradas na primeira leitura.
 */
import { prefixo } from './config';

const BANCO = 'base-offline';
const LOJA = 'kv';
const cache = new Map<string, unknown>();
let banco: Promise<IDBDatabase | null> | null = null;

function abrir(): Promise<IDBDatabase | null> {
  banco ??= new Promise((ok) => {
    try {
      const r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch {
      ok(null); // sem IndexedDB: fica só em memória (e no localStorage, abaixo)
    }
  });
  return banco;
}

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, erro) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => erro(r.error))));

/** Lê as chaves para a memória. Chamar uma vez antes de usar lerArmazem. */
export async function carregarArmazem(chaves: string[]) {
  const db = await abrir();
  for (const chave of chaves) {
    const k = prefixo + chave;
    let v: unknown = undefined;
    if (db) v = await req(db.transaction(LOJA).objectStore(LOJA).get(k)).catch(() => undefined);
    if (v === undefined) {
      // Migração: valor antigo no localStorage
      try {
        const antigo = localStorage.getItem(k);
        if (antigo != null) {
          v = JSON.parse(antigo);
          if (db) {
            await req(db.transaction(LOJA, 'readwrite').objectStore(LOJA).put(v, k));
            localStorage.removeItem(k);
          }
        }
      } catch {
        /* valor antigo inválido: começa vazio */
      }
    }
    if (v !== undefined) cache.set(chave, v);
  }
}

export const lerArmazem = <T,>(chave: string, padrao: T): T => (cache.has(chave) ? (cache.get(chave) as T) : padrao);

/** Grava (assíncrono). Sem IndexedDB, cai no localStorage. */
export async function gravarArmazem(chave: string, valor: unknown) {
  cache.set(chave, valor);
  const db = await abrir();
  try {
    if (db) await req(db.transaction(LOJA, 'readwrite').objectStore(LOJA).put(valor, prefixo + chave));
    else localStorage.setItem(prefixo + chave, JSON.stringify(valor));
  } catch {
    /* sem espaço: segue só em memória */
  }
}
