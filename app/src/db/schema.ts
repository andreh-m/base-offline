import { column, Schema, Table } from '@powersync/web';

/**
 * Espelho local (SQLite) das tabelas sincronizadas.
 * A coluna `id` é criada automaticamente pelo PowerSync.
 * Para adicionar uma tabela: crie no Postgres, inclua em powersync/sync-config.yaml,
 * declare aqui e libere os campos em api/src/upload.js.
 */
const produtos = new Table({
  nome: column.text,
  sku: column.text,
  unidade: column.text,
  versao: column.integer,
  criado_em: column.text,
  atualizado_em: column.text,
  excluido_em: column.text
});

const movimentacoes = new Table(
  {
    produto_id: column.text,
    tipo: column.text,
    quantidade: column.real,
    observacao: column.text,
    dispositivo_id: column.text,
    criado_em: column.text,
    recebido_em: column.text,
    excluido_em: column.text,
    excluido_por: column.text,
    excluido_com_produto: column.integer
  },
  { indexes: { produto: ['produto_id'] } }
);

/** Versão mais nova publicada no servidor (uma linha, id 'atual'): aviso imediato de atualização. */
const versoes = new Table({
  versao: column.text,
  exige_apk: column.integer,
  notas: column.text,
  publicada_em: column.text
});

export const AppSchema = new Schema({ produtos, movimentacoes, versoes });

export type Database = (typeof AppSchema)['types'];
export type Produto = Database['produtos'];
export type Movimentacao = Database['movimentacoes'];
