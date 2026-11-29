-- Executado só na primeira vez que o volume do Postgres é criado.
-- Para mudanças depois disso, rode migrações manualmente (ver README).

-- Banco separado onde o PowerSync guarda o estado de sincronização
CREATE DATABASE powersync_storage;

-- ── Cadastro editável: mesclagem por campo no servidor ──────────────
-- Toda tabela editável segue este padrão: id uuid, versao, atualizado_em, excluido_em.
CREATE TABLE produtos (
  id             uuid PRIMARY KEY,
  nome           text NOT NULL,
  sku            text,
  unidade        text NOT NULL DEFAULT 'un',
  versao         integer NOT NULL DEFAULT 1,       -- incrementada pelo servidor a cada alteração
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now(),
  excluido_em    timestamptz                       -- exclusão lógica
);

-- ── Movimentos: inserção e exclusão lógica, nunca conflitam ─────────
-- quantidade é positiva na entrada e negativa na saída; o saldo é a soma dos não excluídos.
-- O valor de um movimento nunca muda: para corrigir, exclua ou registre um movimento contrário.
CREATE TABLE movimentacoes (
  id              uuid PRIMARY KEY,
  produto_id      uuid NOT NULL REFERENCES produtos(id),
  tipo            text NOT NULL CHECK (tipo IN ('entrada', 'saida')),
  quantidade      double precision NOT NULL,
  observacao      text,
  dispositivo_id  text,
  criado_em       timestamptz NOT NULL DEFAULT now(),  -- quando aconteceu no aparelho
  recebido_em     timestamptz NOT NULL DEFAULT now(),  -- quando chegou ao servidor
  excluido_em     timestamptz,                         -- exclusão lógica (sai do saldo)
  excluido_por    text,                                -- aparelho que excluiu
  excluido_com_produto boolean                         -- excluído junto com o produto
);
CREATE INDEX movimentacoes_produto_idx ON movimentacoes (produto_id);

-- ── Alterações que o servidor recusou (base para uma tela de revisão) ─
CREATE TABLE sync_rejeicoes (
  id              bigserial PRIMARY KEY,
  tabela          text NOT NULL,
  registro_id     text NOT NULL,
  operacao        text NOT NULL,
  dados           jsonb,
  motivo          text NOT NULL,
  dispositivo_id  text,
  criado_em       timestamptz NOT NULL DEFAULT now()
);

-- Colunas novas, a tabela de auditoria e seus gatilhos são criados pela API ao iniciar
-- (api/src/migracoes.js), para valer também em bancos já existentes.

-- O PowerSync lê as mudanças por esta publicação (o nome precisa ser "powersync")
CREATE PUBLICATION powersync FOR ALL TABLES;
