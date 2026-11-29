/**
 * Aplica no Postgres as alterações enviadas por um aparelho.
 *
 * Regras de conflito desta base:
 *  - Tabelas editáveis (ex.: produtos): mesclagem por campo. Só os campos alterados
 *    chegam no PATCH, então duas pessoas editando campos diferentes não se atrapalham.
 *    No mesmo campo, vale a ordem de chegada ao servidor. O servidor incrementa `versao`.
 *  - Tabelas de movimento (ex.: movimentacoes): inserção e exclusão lógica. O valor nunca
 *    muda e nada conflita: excluir duas vezes, ou num aparelho offline, dá o mesmo resultado.
 *  - Exclusão é sempre lógica (excluido_em).
 *
 * Uma alteração recusada (dado inválido, regra de negócio) não trava a fila do aparelho:
 * ela é registrada em sync_rejeicoes, e o aparelho volta ao estado do servidor
 * na próxima sincronização.
 */

/** Campos que cada tabela aceita do aparelho. O que não estiver aqui é ignorado. */
const REGRAS = {
  produtos: {
    criar: ['nome', 'sku', 'unidade', 'criado_em'],
    editar: ['nome', 'sku', 'unidade', 'excluido_em'],
    validar(campos) {
      if ('nome' in campos && !String(campos.nome ?? '').trim()) {
        throw new Rejeicao('Nome do produto não pode ficar vazio');
      }
    }
  },
  movimentacoes: {
    criar: ['produto_id', 'tipo', 'quantidade', 'observacao', 'criado_em'],
    editar: null, // o valor é imutável: para corrigir, exclua ou registre um movimento contrário
    excluir: true, // exclusão lógica (excluido_em), que tira o movimento do saldo
    validar(campos) {
      const q = Number(campos.quantidade);
      if (!Number.isFinite(q) || q === 0) throw new Rejeicao('Quantidade inválida');
      if (campos.tipo === 'entrada' && q < 0) throw new Rejeicao('Entrada com quantidade negativa');
      if (campos.tipo === 'saida' && q > 0) throw new Rejeicao('Saída com quantidade positiva');
      // Saldo negativo NÃO é recusado de propósito: o movimento já aconteceu fisicamente
      // enquanto o aparelho estava offline. Sinalize na interface em vez de perder o dado.
    }
  }
};

export class Rejeicao extends Error {}

function ehRejeicao(err) {
  // 22xxx = dado inválido, 23xxx = violação de integridade (FK, NOT NULL, CHECK...)
  return err instanceof Rejeicao || /^2[23]/.test(err?.code ?? '');
}

function filtrar(dados, permitidos) {
  const saida = {};
  for (const campo of permitidos) {
    if (dados && Object.hasOwn(dados, campo)) saida[campo] = dados[campo];
  }
  return saida;
}

async function aplicarOperacao(cliente, { op, table, id, data }, dispositivo) {
  const regra = REGRAS[table];
  if (!regra) throw new Rejeicao(`Tabela não sincronizável: ${table}`);

  if (op === 'PUT') {
    const campos = filtrar(data, regra.criar);
    regra.validar?.(campos);
    if (table === 'movimentacoes') campos.dispositivo_id = dispositivo;
    const colunas = ['id', ...Object.keys(campos)];
    const valores = [id, ...Object.values(campos)];
    const marcadores = valores.map((_, i) => `$${i + 1}`);
    // ON CONFLICT DO NOTHING deixa o envio idempotente: reenviar não duplica
    await cliente.query(
      `INSERT INTO ${table} (${colunas.join(', ')}) VALUES (${marcadores.join(', ')})
       ON CONFLICT (id) DO NOTHING`,
      valores
    );
    return;
  }

  // Tabelas só de inserção que aceitam exclusão: o aparelho grava excluido_em (PATCH) ou apaga (DELETE)
  const soExclusao = !regra.editar && regra.excluir;
  if (soExclusao && (op === 'DELETE' || op === 'PATCH')) {
    const campos = Object.keys(data ?? {});
    // excluido_por vem do aparelho só como informação; o servidor grava o aparelho do token
    const aceitos = ['excluido_em', 'excluido_por', 'excluido_com_produto'];
    if (op === 'PATCH' && (!campos.includes('excluido_em') || campos.some((c) => !aceitos.includes(c)))) {
      throw new Rejeicao(`Registros de ${table} não podem ser alterados; para corrigir, exclua ou registre um movimento contrário`);
    }
    // excluido_em nulo = restaurar (lixeira do app)
    const restaurar = op === 'PATCH' && data.excluido_em == null;
    const r = await cliente.query(
      restaurar
        ? `UPDATE ${table} SET excluido_em = NULL, excluido_por = NULL, excluido_com_produto = NULL WHERE id = $1`
        : `UPDATE ${table} SET excluido_em = COALESCE(excluido_em, now()), excluido_por = COALESCE(excluido_por, $2),
                  excluido_com_produto = CASE WHEN excluido_em IS NULL THEN $3 ELSE excluido_com_produto END
           WHERE id = $1`,
      restaurar ? [id] : [id, dispositivo, Boolean(Number(data?.excluido_com_produto ?? 0))]
    );
    if (r.rowCount === 0) throw new Rejeicao('Registro não existe no servidor');
    return;
  }

  if (op === 'PATCH') {
    if (!regra.editar) throw new Rejeicao(`Registros de ${table} não podem ser alterados`);
    const campos = filtrar(data, regra.editar);
    if (Object.keys(campos).length === 0) return;
    regra.validar?.(campos);
    const sets = Object.keys(campos).map((c, i) => `${c} = $${i + 2}`);
    const r = await cliente.query(
      `UPDATE ${table} SET ${sets.join(', ')}, versao = versao + 1, atualizado_em = now()
       WHERE id = $1`,
      [id, ...Object.values(campos)]
    );
    if (r.rowCount === 0) throw new Rejeicao('Registro não existe no servidor');
    return;
  }

  if (op === 'DELETE') {
    if (!regra.editar) throw new Rejeicao(`Registros de ${table} não podem ser excluídos`);
    await cliente.query(
      `UPDATE ${table} SET excluido_em = COALESCE(excluido_em, now()),
              versao = versao + 1, atualizado_em = now()
       WHERE id = $1`,
      [id]
    );
    return;
  }

  throw new Rejeicao(`Operação desconhecida: ${op}`);
}

export async function aplicarLote(pool, lote, dispositivo) {
  const cliente = await pool.connect();
  const rejeitadas = [];
  let aplicadas = 0;
  try {
    await cliente.query('BEGIN');
    // Identifica o aparelho para a trilha de auditoria (gatilho registrar_auditoria)
    await cliente.query(`SELECT set_config('app.dispositivo', $1, true)`, [String(dispositivo ?? '')]);
    for (const op of lote) {
      await cliente.query('SAVEPOINT op');
      try {
        await aplicarOperacao(cliente, op, dispositivo);
        await cliente.query('RELEASE SAVEPOINT op');
        aplicadas++;
      } catch (err) {
        if (!ehRejeicao(err)) throw err;
        await cliente.query('ROLLBACK TO SAVEPOINT op');
        const motivo = err.message;
        rejeitadas.push({ table: op.table, id: op.id, op: op.op, motivo });
        await cliente.query(
          `INSERT INTO sync_rejeicoes (tabela, registro_id, operacao, dados, motivo, dispositivo_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [String(op.table), String(op.id), String(op.op), op.data ?? null, motivo, dispositivo]
        );
      }
    }
    await cliente.query('COMMIT');
  } catch (err) {
    await cliente.query('ROLLBACK');
    throw err;
  } finally {
    cliente.release();
  }
  return { aplicadas, rejeitadas };
}
