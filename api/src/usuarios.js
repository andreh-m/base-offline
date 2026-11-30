/**
 * Gerência de usuários e acessos (modo AUTENTICACAO=usuario). Roda dentro do container da API:
 *
 *   docker compose exec api node src/usuarios.js listar
 *   docker compose exec api node src/usuarios.js criar maria          (pede a senha)
 *   docker compose exec api node src/usuarios.js senha maria          (troca a senha e revoga os acessos)
 *   docker compose exec api node src/usuarios.js desativar maria      (bloqueia login e acessos)
 *   docker compose exec api node src/usuarios.js ativar maria
 *   docker compose exec api node src/usuarios.js acessos [maria]      (aparelhos conectados)
 *   docker compose exec api node src/usuarios.js revogar <id-do-acesso | maria>
 *
 * A senha pode vir pela entrada padrão (echo "senha" | ... criar maria) para automatizar.
 */
import pg from 'pg';
import { createInterface } from 'node:readline';
import { hashSenha } from './acesso.js';

const [comando, alvo] = process.argv.slice(2);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

async function lerSenha() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  const senha = await new Promise((ok) => rl.question(process.stdin.isTTY ? 'Senha (mín. 8 caracteres): ' : '', ok));
  rl.close();
  if (String(senha).length < 8) throw new Error('A senha precisa de pelo menos 8 caracteres');
  return senha;
}

const nome = () => {
  if (!alvo) throw new Error('Informe o nome do usuário');
  return alvo.trim().toLowerCase();
};

const comandos = {
  async listar() {
    const { rows } = await pool.query(
      `SELECT u.nome, u.ativo, u.criado_em, COUNT(a.id) FILTER (WHERE a.revogado_em IS NULL) AS acessos
         FROM usuarios u LEFT JOIN acessos a ON a.usuario_id = u.id
        GROUP BY u.id ORDER BY u.nome`
    );
    console.table(rows.map((r) => ({ usuario: r.nome, ativo: r.ativo, aparelhos: Number(r.acessos), criado: r.criado_em.toISOString().slice(0, 10) })));
  },
  async criar() {
    const n = nome();
    const hash = await hashSenha(await lerSenha());
    await pool.query('INSERT INTO usuarios (nome, senha_hash) VALUES ($1, $2)', [n, hash]);
    console.log(`Usuário ${n} criado.`);
  },
  async senha() {
    const n = nome();
    const hash = await hashSenha(await lerSenha());
    const { rowCount } = await pool.query('UPDATE usuarios SET senha_hash = $2 WHERE nome = $1', [n, hash]);
    if (!rowCount) throw new Error(`Usuário ${n} não existe`);
    await pool.query('UPDATE acessos SET revogado_em = now() WHERE revogado_em IS NULL AND usuario_id = (SELECT id FROM usuarios WHERE nome = $1)', [n]);
    console.log(`Senha de ${n} trocada; os aparelhos dele precisam entrar de novo.`);
  },
  async desativar() {
    const { rowCount } = await pool.query('UPDATE usuarios SET ativo = false WHERE nome = $1', [nome()]);
    console.log(rowCount ? 'Usuário desativado (login e acessos bloqueados).' : 'Usuário não encontrado.');
  },
  async ativar() {
    const { rowCount } = await pool.query('UPDATE usuarios SET ativo = true WHERE nome = $1', [nome()]);
    console.log(rowCount ? 'Usuário ativado.' : 'Usuário não encontrado.');
  },
  async acessos() {
    const { rows } = await pool.query(
      `SELECT a.id, u.nome, a.dispositivo, a.criado_em, a.ultimo_uso, a.revogado_em
         FROM acessos a JOIN usuarios u ON u.id = a.usuario_id
        WHERE ($1::text IS NULL OR u.nome = $1)
        ORDER BY a.ultimo_uso DESC NULLS LAST LIMIT 100`,
      [alvo ? alvo.trim().toLowerCase() : null]
    );
    console.table(rows.map((r) => ({ acesso: r.id, usuario: r.nome, aparelho: r.dispositivo.slice(0, 8), ultimo_uso: r.ultimo_uso?.toISOString().slice(0, 16) ?? '—', revogado: Boolean(r.revogado_em) })));
  },
  async revogar() {
    if (!alvo) throw new Error('Informe o id do acesso ou o nome do usuário');
    const ehId = /^[0-9a-f-]{36}$/i.test(alvo);
    const { rowCount } = ehId
      ? await pool.query('UPDATE acessos SET revogado_em = now() WHERE id = $1 AND revogado_em IS NULL', [alvo])
      : await pool.query('UPDATE acessos SET revogado_em = now() WHERE revogado_em IS NULL AND usuario_id = (SELECT id FROM usuarios WHERE nome = $1)', [alvo.trim().toLowerCase()]);
    console.log(`${rowCount} acesso(s) revogado(s). O aparelho perde o acesso em até 1 min na API e ao vencer o token na sincronização (TOKEN_HORAS).`);
  }
};

try {
  const fn = comandos[comando];
  if (!fn) {
    console.log('Comandos: listar | criar <nome> | senha <nome> | desativar <nome> | ativar <nome> | acessos [nome] | revogar <id|nome>');
    process.exitCode = 1;
  } else await fn();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
