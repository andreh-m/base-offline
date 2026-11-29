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
  // Exclui junto os movimentos ativos do produto, marcados para serem sugeridos ao restaurar.
  // Tudo numa transação: o servidor recebe o lote junto e aplica de uma vez.
  const agora = new Date().toISOString();
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE produtos SET excluido_em = ? WHERE id = ?`, [agora, id]);
    await tx.execute(
      `UPDATE movimentacoes SET excluido_em = ?, excluido_por = ?, excluido_com_produto = 1
       WHERE produto_id = ? AND excluido_em IS NULL`,
      [agora, config.dispositivo, id]
    );
  });
}

/** Quantos movimentos ativos o produto tem (para o aviso antes de excluir). */
export async function contarMovimentosAtivos(id: string): Promise<number> {
  const r = await db.getOptional<{ n: number }>(
    `SELECT COUNT(*) AS n FROM movimentacoes WHERE produto_id = ? AND excluido_em IS NULL`,
    [id]
  );
  return r?.n ?? 0;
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

/** Desfaz a exclusão lógica (lixeira). */
/** Restaura o produto e os movimentos escolhidos, numa transação. */
export async function restaurarProduto(id: string, movimentos: string[] = []) {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE produtos SET excluido_em = NULL WHERE id = ?`, [id]);
    for (const m of movimentos) {
      await tx.execute(
        `UPDATE movimentacoes SET excluido_em = NULL, excluido_por = NULL, excluido_com_produto = NULL
         WHERE id = ? AND produto_id = ?`,
        [m, id]
      );
    }
  });
}

/** Produto e todos os seus movimentos (ativos e excluídos), para a tela de restaurar. */
export async function produtoParaRestaurar(id: string) {
  const produto = await db.getOptional<Produto>(`SELECT * FROM produtos WHERE id = ?`, [id]);
  const movimentos = await db.getAll<Movimentacao>(
    `SELECT * FROM movimentacoes WHERE produto_id = ? ORDER BY criado_em DESC`,
    [id]
  );
  return { produto, movimentos };
}

export async function restaurarMovimento(id: string) {
  await db.execute(
    `UPDATE movimentacoes SET excluido_em = NULL, excluido_por = NULL, excluido_com_produto = NULL WHERE id = ?`,
    [id]
  );
}

export type ProdutoExcluido = Produto & { saldo: number; movimentos: number };
export type MovimentoExcluido = Movimentacao & { produto_nome: string | null; produto_unidade: string | null; produto_excluido: string | null };

/** Lixeira: produtos e movimentos excluídos (dados locais, funciona offline). */
export function observarExcluidos(
  aoMudar: (dados: { produtos: ProdutoExcluido[]; movimentos: MovimentoExcluido[] }) => void,
  signal: AbortSignal
) {
  let produtos: ProdutoExcluido[] = [];
  let movimentos: MovimentoExcluido[] = [];
  observar<ProdutoExcluido>(
    `SELECT p.*, COALESCE(SUM(m.quantidade), 0) AS saldo, COUNT(m.id) AS movimentos
     FROM produtos p
     LEFT JOIN movimentacoes m ON m.produto_id = p.id AND m.excluido_em IS NULL
     WHERE p.excluido_em IS NOT NULL
     GROUP BY p.id ORDER BY p.excluido_em DESC`,
    [],
    (l) => aoMudar({ produtos: (produtos = l), movimentos }),
    signal
  );
  observar<MovimentoExcluido>(
    `SELECT m.*, p.nome AS produto_nome, p.unidade AS produto_unidade, p.excluido_em AS produto_excluido
     FROM movimentacoes m LEFT JOIN produtos p ON p.id = m.produto_id
     WHERE m.excluido_em IS NOT NULL
     ORDER BY m.excluido_em DESC LIMIT 200`,
    [],
    (l) => aoMudar({ produtos, movimentos: (movimentos = l) }),
    signal
  );
}

/** Produtos, inclusive excluídos, para o filtro da auditoria. */
export async function todosProdutos(): Promise<Pick<Produto, 'id' | 'nome' | 'excluido_em'>[]> {
  return db.getAll(`SELECT id, nome, excluido_em FROM produtos ORDER BY nome COLLATE NOCASE`);
}

export async function pendentes(): Promise<number> {
  return (await db.getUploadQueueStats()).count;
}
