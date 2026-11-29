import { db } from './db/database';
import { config, novoUuid } from './config';
import type { Movimentacao, Produto } from './db/schema';

/**
 * Todas as escritas vão para o SQLite local na hora (funciona offline).
 * O PowerSync enfileira e envia para a API quando houver conexão.
 */

export type ProdutoComSaldo = Produto & { saldo: number };

const SQL_PRODUTOS = `
  SELECT p.*, COALESCE(SUM(m.quantidade), 0) AS saldo
  FROM produtos p
  LEFT JOIN movimentacoes m ON m.produto_id = p.id AND m.excluido_em IS NULL
  WHERE p.excluido_em IS NULL
  GROUP BY p.id
  ORDER BY p.nome COLLATE NOCASE`;

/** Observa uma consulta e chama `aoMudar` sempre que os dados locais mudarem. */
function observar<T>(sql: string, params: unknown[], aoMudar: (linhas: T[]) => void, signal: AbortSignal) {
  db.watch(
    sql,
    params,
    {
      onResult: (r) => aoMudar((r.rows?._array ?? []) as T[]),
      onError: (e) => console.error('[watch]', e)
    },
    { signal }
  );
}

export function observarProdutos(aoMudar: (p: ProdutoComSaldo[]) => void, signal: AbortSignal) {
  observar(SQL_PRODUTOS, [], aoMudar, signal);
}

export function observarProduto(id: string, aoMudar: (p: ProdutoComSaldo | null) => void, signal: AbortSignal) {
  observar<ProdutoComSaldo>(
    `SELECT p.*, COALESCE((SELECT SUM(quantidade) FROM movimentacoes WHERE produto_id = p.id AND excluido_em IS NULL), 0) AS saldo
     FROM produtos p WHERE p.id = ?`,
    [id],
    (linhas) => aoMudar(linhas[0] ?? null),
    signal
  );
}

export function observarMovimentos(produtoId: string, aoMudar: (m: Movimentacao[]) => void, signal: AbortSignal) {
  observar(
    `SELECT * FROM movimentacoes WHERE produto_id = ? AND excluido_em IS NULL ORDER BY criado_em DESC LIMIT 100`,
    [produtoId],
    aoMudar,
    signal
  );
}

export async function criarProduto(dados: { nome: string; sku: string; unidade: string }): Promise<string> {
  const id = novoUuid(); // gerado no aparelho: nunca colide, mesmo offline
  const agora = new Date().toISOString();
  await db.execute(
    `INSERT INTO produtos (id, nome, sku, unidade, versao, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, 1, ?, ?)`,
    [id, dados.nome, dados.sku || null, dados.unidade || 'un', agora, agora]
  );
  return id;
}

/**
 * Atualiza só os campos que mudaram. Assim o PATCH enviado ao servidor leva
 * apenas esses campos, e edições em campos diferentes feitas por outros aparelhos são preservadas.
 */
export async function atualizarProduto(atual: Produto, novo: Partial<Pick<Produto, 'nome' | 'sku' | 'unidade'>>) {
  const mudancas = Object.entries(novo).filter(
    ([campo, valor]) => (valor ?? null) !== ((atual as Record<string, unknown>)[campo] ?? null)
  );
  if (mudancas.length === 0) return false;
  const sets = mudancas.map(([campo]) => `${campo} = ?`).join(', ');
  await db.execute(`UPDATE produtos SET ${sets} WHERE id = ?`, [...mudancas.map(([, v]) => v ?? null), atual.id]);
  return true;
}

/** Exclusão lógica: o registro some da lista, mas o histórico fica preservado. */
export async function excluirProduto(id: string) {
  await db.execute(`UPDATE produtos SET excluido_em = ? WHERE id = ?`, [new Date().toISOString(), id]);
}

/** Movimento: o valor nunca muda. Para corrigir um erro, exclua o movimento ou registre um contrário. */
export async function registrarMovimento(produtoId: string, tipo: 'entrada' | 'saida', quantidade: number, observacao = '') {
  const valor = tipo === 'saida' ? -Math.abs(quantidade) : Math.abs(quantidade);
  await db.execute(
    `INSERT INTO movimentacoes (id, produto_id, tipo, quantidade, observacao, dispositivo_id, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [novoUuid(), produtoId, tipo, valor, observacao || null, config.dispositivo, new Date().toISOString()]
  );
}

/** Exclusão lógica do movimento: sai do saldo e do histórico em todos os aparelhos. */
export async function excluirMovimento(id: string) {
  await db.execute(`UPDATE movimentacoes SET excluido_em = ?, excluido_por = ? WHERE id = ? AND excluido_em IS NULL`, [
    new Date().toISOString(),
    config.dispositivo,
    id
  ]);
}

export async function pendentes(): Promise<number> {
  return (await db.getUploadQueueStats()).count;
}
