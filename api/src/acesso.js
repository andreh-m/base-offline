/**
 * Autenticação por usuário (modo AUTENTICACAO=usuario, para servidor na nuvem).
 *
 * - Usuários com senha (scrypt) na tabela `usuarios`, gerenciados pela linha de comando
 *   (src/usuarios.js).
 * - O login de um aparelho cria um "acesso" (tabela `acessos`) com uma chave de renovação
 *   aleatória: o aparelho guarda essa chave, nunca a senha, e a troca por tokens curtos.
 * - Cada acesso pode ser revogado (aparelho perdido, pessoa saiu) sem afetar os outros.
 * - Tentativas de login são limitadas por IP e por usuário.
 *
 * No modo AUTENTICACAO=chave (padrão, rede local) vale a APP_KEY compartilhada, como antes.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

export async function hashSenha(senha) {
  const sal = randomBytes(16);
  const hash = await scrypt(String(senha), sal, 64);
  return `scrypt$${sal.toString('base64')}$${hash.toString('base64')}`;
}

export async function conferirSenha(senha, guardado) {
  const [alg, sal, hash] = String(guardado ?? '').split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const calculado = await scrypt(String(senha), Buffer.from(sal, 'base64'), 64);
  const esperado = Buffer.from(hash, 'base64');
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}

/** A chave de renovação só é guardada como SHA-256 (vazou o banco, não vazou o acesso). */
export const hashRenovacao = (r) => createHash('sha256').update(String(r)).digest('hex');
export const novaRenovacao = () => randomBytes(32).toString('base64url');

// ── limite de tentativas (memória do processo) ─────────────────────────
const JANELA_MS = 15 * 60e3;
const MAX_FALHAS = 5;
const falhas = new Map(); // chave → { n, ate }

export function bloqueado(...chaves) {
  const agora = Date.now();
  return chaves.some((c) => {
    const f = falhas.get(c);
    return f && f.ate > agora && f.n >= MAX_FALHAS;
  });
}

export function registrarFalha(...chaves) {
  const agora = Date.now();
  for (const c of chaves) {
    const f = falhas.get(c);
    if (!f || f.ate <= agora) falhas.set(c, { n: 1, ate: agora + JANELA_MS });
    else f.n++;
  }
}

export function limparFalhas(...chaves) {
  for (const c of chaves) falhas.delete(c);
}

setInterval(() => {
  const agora = Date.now();
  for (const [c, f] of falhas) if (f.ate <= agora) falhas.delete(c);
}, JANELA_MS).unref();

// ── acesso revogado: cache curto para não consultar o banco a cada requisição ──
const cacheAcesso = new Map(); // id → { ativo, ate }

export async function acessoAtivo(pool, id) {
  if (!id) return true; // token do modo chave (sem acesso)
  const c = cacheAcesso.get(id);
  if (c && c.ate > Date.now()) return c.ativo;
  const { rows } = await pool.query(
    `SELECT a.revogado_em IS NULL AND u.ativo AS ativo
       FROM acessos a JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.id = $1`,
    [id]
  );
  const ativo = Boolean(rows[0]?.ativo);
  cacheAcesso.set(id, { ativo, ate: Date.now() + 60e3 });
  return ativo;
}
