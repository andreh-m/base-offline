import express from 'express';
import pg from 'pg';
import { timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify, base64url } from 'jose';
import { aplicarLote } from './upload.js';
import { rotasAtualizacoes } from './atualizacoes.js';

const { DATABASE_URL, JWT_SECRET, APP_KEY, PORT = '6060' } = process.env;
for (const [nome, valor] of Object.entries({ DATABASE_URL, JWT_SECRET, APP_KEY })) {
  if (!valor) {
    console.error(`Variável de ambiente ${nome} não definida.`);
    process.exit(1);
  }
}

// O PowerSync valida os tokens com a mesma chave (ver powersync/service.yaml)
const segredo = base64url.decode(JWT_SECRET);
const KID = 'app-key-1';
const AUDIENCE = 'powersync';

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 10 });
const app = express();
app.use(express.json({ limit: '5mb' }));

// O app roda em http://localhost dentro do APK, então precisa de CORS
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'content-type, authorization');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function chaveConfere(recebida) {
  const a = Buffer.from(String(recebida ?? ''));
  const b = Buffer.from(APP_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function autenticar(req, res, next) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ erro: 'Token ausente' });
  try {
    const { payload } = await jwtVerify(token, segredo, { audience: AUDIENCE });
    req.dispositivo = payload.sub;
    next();
  } catch {
    res.status(401).json({ erro: 'Token inválido ou expirado' });
  }
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false, erro: err.message });
  }
});

// Troca a chave do app + id do aparelho por um token de sincronização.
// TODO: trocar por login de usuário quando o app tiver usuários.
app.post('/api/auth/token', async (req, res) => {
  const { app_key, device_id } = req.body ?? {};
  if (!chaveConfere(app_key)) return res.status(401).json({ erro: 'Chave do app incorreta' });
  if (!device_id || typeof device_id !== 'string') {
    return res.status(400).json({ erro: 'device_id obrigatório' });
  }
  const expiraEm = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', kid: KID })
    .setSubject(device_id)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiraEm)
    .sign(segredo);
  res.json({ token, expires_at: new Date(expiraEm * 1000).toISOString() });
});

// Recebe a fila de alterações de um aparelho e aplica as regras de conflito.
app.post('/api/upload', autenticar, async (req, res) => {
  const lote = req.body?.batch;
  if (!Array.isArray(lote)) return res.status(400).json({ erro: 'batch deve ser uma lista' });
  try {
    const resultado = await aplicarLote(pool, lote, req.dispositivo);
    if (resultado.rejeitadas.length) {
      console.warn(`[upload] ${req.dispositivo}: ${resultado.rejeitadas.length} recusada(s)`, resultado.rejeitadas);
    }
    res.json(resultado);
  } catch (err) {
    // Erro inesperado: responde 500 e o aparelho tenta de novo depois
    console.error('[upload] erro', err);
    res.status(500).json({ erro: 'Falha ao aplicar alterações' });
  }
});

// Espelho local das atualizações do app (ver src/atualizacoes.js)
rotasAtualizacoes(app);

// Erros fora das rotas (ex.: JSON malformado) respondem em JSON, sem expor detalhes internos
app.use((err, _req, res, _next) => {
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('[api] erro', err);
  res.status(status).json({ erro: status === 500 ? 'Erro interno' : 'Requisição inválida' });
});

// Migrações idempotentes para bancos criados antes de cada mudança (db/init só roda num volume novo)
const MIGRACOES = [
  `ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS excluido_em timestamptz`,
  `ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS excluido_por text`
];
async function migrar() {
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

await migrar();
app.listen(Number(PORT), () => console.log(`API ouvindo na porta ${PORT}`));
