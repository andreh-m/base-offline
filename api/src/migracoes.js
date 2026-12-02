/**
 * Migrações idempotentes, aplicadas pela API ao iniciar.
 * Valem para bancos novos e para os já existentes (db/init só roda num volume novo).
 */
export const MIGRACOES = [
  // Exclusão lógica de movimentos (DT-08)
  `ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS excluido_em timestamptz`,
  `ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS excluido_por text`,
  // Movimento excluído junto com o produto (sugerido ao restaurar o produto)
  `ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS excluido_com_produto boolean`,

  // ── Trilha de auditoria (DT-09) ───────────────────────────────────────
  // Gravada pelo próprio banco, por gatilhos: nada escapa, nem alteração feita direto no banco.
  // O aparelho vem de app.dispositivo, definido pela API em cada lote (upload.js).
  `CREATE TABLE IF NOT EXISTS auditoria (
     id           bigserial PRIMARY KEY,
     tabela       text NOT NULL,
     registro_id  uuid NOT NULL,
     acao         text NOT NULL,           -- criou | editou | excluiu | restaurou | apagou
     campos       text[],                  -- campos alterados (edições)
     antes        jsonb,
     depois       jsonb,
     dispositivo  text,                    -- null = alteração direta no banco
     criado_em    timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS auditoria_registro_idx ON auditoria (registro_id)`,
  `CREATE INDEX IF NOT EXISTS auditoria_produto_idx ON auditoria (((COALESCE(depois, antes)->>'produto_id')))`,
  `CREATE OR REPLACE FUNCTION registrar_auditoria() RETURNS trigger LANGUAGE plpgsql AS $$
   DECLARE
     v_antes  jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
     v_depois jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
     v_campos text[];
     v_acao   text;
   BEGIN
     IF TG_OP = 'INSERT' THEN
       v_acao := 'criou';
     ELSIF TG_OP = 'DELETE' THEN
       v_acao := 'apagou';
     ELSE
       SELECT array_agg(n.key ORDER BY n.key) INTO v_campos
         FROM jsonb_each(v_depois) n
        WHERE n.value IS DISTINCT FROM v_antes -> n.key
          AND n.key NOT IN ('versao', 'atualizado_em', 'recebido_em');
       IF v_campos IS NULL THEN RETURN NULL; END IF;  -- nada relevante mudou
       v_acao := CASE
         WHEN v_antes->>'excluido_em' IS NULL AND v_depois->>'excluido_em' IS NOT NULL THEN 'excluiu'
         WHEN v_antes->>'excluido_em' IS NOT NULL AND v_depois->>'excluido_em' IS NULL THEN 'restaurou'
         ELSE 'editou' END;
     END IF;
     INSERT INTO auditoria (tabela, registro_id, acao, campos, antes, depois, dispositivo)
     VALUES (TG_TABLE_NAME, COALESCE(NEW.id, OLD.id), v_acao, v_campos, v_antes, v_depois,
             NULLIF(current_setting('app.dispositivo', true), ''));
     RETURN NULL;
   END $$`,
  `DROP TRIGGER IF EXISTS auditoria_produtos ON produtos`,
  `CREATE TRIGGER auditoria_produtos AFTER INSERT OR UPDATE OR DELETE ON produtos
     FOR EACH ROW EXECUTE FUNCTION registrar_auditoria()`,
  `DROP TRIGGER IF EXISTS auditoria_movimentacoes ON movimentacoes`,
  `CREATE TRIGGER auditoria_movimentacoes AFTER INSERT OR UPDATE OR DELETE ON movimentacoes
     FOR EACH ROW EXECUTE FUNCTION registrar_auditoria()`,

  // ── Histórico de sincronizações ─────────────────────────────────────────
  // Enviado pelos aparelhos (cada envio e recebimento, com os bytes); o id vem do aparelho,
  // então reenviar o mesmo evento não duplica.
  `CREATE TABLE IF NOT EXISTS sincronizacoes (
     id           uuid PRIMARY KEY,
     dispositivo  text NOT NULL,
     tipo         text NOT NULL,            -- enviado | recebido
     bytes        bigint NOT NULL,
     ops          integer,                  -- envio: alterações no lote
     recusadas    integer,                  -- envio: recusadas pelo servidor
     ocorrido_em  timestamptz NOT NULL,     -- relógio do aparelho
     recebido_em  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS sincronizacoes_dispositivo_idx ON sincronizacoes (dispositivo, ocorrido_em DESC)`,
  `CREATE INDEX IF NOT EXISTS sincronizacoes_ocorrido_idx ON sincronizacoes (ocorrido_em DESC)`,

  // ── Usuários e acessos (modo AUTENTICACAO=usuario, ver src/acesso.js) ──────
  `CREATE TABLE IF NOT EXISTS usuarios (
     id          bigserial PRIMARY KEY,
     nome        text NOT NULL UNIQUE,
     senha_hash  text NOT NULL,
     ativo       boolean NOT NULL DEFAULT true,
     criado_em   timestamptz NOT NULL DEFAULT now()
   )`,
  // Um acesso por login de aparelho; a chave de renovação só existe aqui como hash
  `CREATE TABLE IF NOT EXISTS acessos (
     id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     usuario_id      bigint NOT NULL REFERENCES usuarios(id),
     dispositivo     text NOT NULL,
     renovacao_hash  text NOT NULL UNIQUE,
     criado_em       timestamptz NOT NULL DEFAULT now(),
     ultimo_uso      timestamptz,
     revogado_em     timestamptz
   )`,
  `CREATE INDEX IF NOT EXISTS acessos_usuario_idx ON acessos (usuario_id)`,

  // ── Versão mais nova publicada (aviso imediato aos aparelhos pela sincronização) ──
  // Uma linha só (id 'atual'), gravada pela API quando o latest.json do espelho muda
  // (publicar-local ou espelho do GitHub). Ver src/atualizacoes.js › vigiarVersao.
  `CREATE TABLE IF NOT EXISTS versoes (
     id            text PRIMARY KEY,
     versao        text NOT NULL,
     exige_apk     boolean NOT NULL DEFAULT false,
     notas         text,
     publicada_em  timestamptz NOT NULL DEFAULT now()
   )`
];

export async function migrar(pool) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      for (const sql of MIGRACOES) await pool.query(sql);
      return;
    } catch (err) {
      if (tentativa >= 10) throw err;
      console.warn(`[migração] tentativa ${tentativa} falhou: ${err.message}`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
