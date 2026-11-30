import express from 'express';
import pg from 'pg';
import { timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify, base64url } from 'jose';
import { aplicarLote } from './upload.js';
import { rotasAtualizacoes } from './atualizacoes.js';
import { migrar } from './migracoes.js';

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

// Identificação para a descoberta automática: o app varre a rede local procurando esta resposta
app.get('/api/descoberta', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ servico: 'base-offline' });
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

// Trilha de auditoria: últimas alterações, com filtro opcional por produto e aparelho.
// Para um produto, inclui o cadastro e os movimentos dele.
app.get('/api/auditoria', autenticar, async (req, res) => {
  const produto = typeof req.query.produto === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.produto) ? req.query.produto : null;
  const dispositivo = typeof req.query.dispositivo === 'string' && req.query.dispositivo ? req.query.dispositivo : null;
  const limite = Math.min(Math.max(Number(req.query.limite) || 100, 1), 500);
  try {
    const { rows } = await pool.query(
      `SELECT a.id, a.tabela, a.registro_id, a.acao, a.campos, a.antes, a.depois, a.dispositivo, a.criado_em,
              p.id AS produto_id, p.nome AS produto_nome, p.unidade AS produto_unidade
         FROM auditoria a
         LEFT JOIN produtos p ON p.id = CASE WHEN a.tabela = 'produtos' THEN a.registro_id
                                             ELSE (COALESCE(a.depois, a.antes)->>'produto_id')::uuid END
        WHERE ($1::uuid IS NULL OR p.id = $1::uuid)
          AND ($2::text IS NULL OR a.dispositivo = $2::text)
        ORDER BY a.id DESC
        LIMIT $3`,
      [produto, dispositivo, limite]
    );
    res.json({ registros: rows });
  } catch (err) {
    console.error('[auditoria] erro', err);
    res.status(500).json({ erro: 'Falha ao consultar a auditoria' });
  }
});

// Histórico de sincronizações: o aparelho envia seus eventos (envio/recebimento com bytes)
app.post('/api/sincronizacoes', autenticar, async (req, res) => {
  const eventos = Array.isArray(req.body?.eventos) ? req.body.eventos.slice(0, 500) : null;
  if (!eventos) return res.status(400).json({ erro: 'eventos deve ser uma lista' });
  const validos = eventos.filter(
    (e) =>
      typeof e?.id === 'string' && /^[0-9a-f-]{36}$/i.test(e.id) &&
      (e.tipo === 'enviado' || e.tipo === 'recebido') &&
      Number.isFinite(e.bytes) && e.bytes >= 0 &&
      Number.isFinite(e.t)
  );
  try {
    if (validos.length) {
      await pool.query(
        `INSERT INTO sincronizacoes (id, dispositivo, tipo, bytes, ops, recusadas, ocorrido_em)
         SELECT x.id, $1, x.tipo, x.bytes, x.ops, x.recusadas, to_timestamp(x.t / 1000.0)
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, tipo text, bytes bigint, ops int, recusadas int, t double precision)
         ON CONFLICT (id) DO NOTHING`,
        [req.dispositivo, JSON.stringify(validos)]
      );
    }
    res.json({ gravados: validos.length });
  } catch (err) {
    console.error('[sincronizacoes] erro', err);
    res.status(500).json({ erro: 'Falha ao gravar o histórico' });
  }
});

app.get('/api/sincronizacoes', autenticar, async (req, res) => {
  const dispositivo = typeof req.query.dispositivo === 'string' && req.query.dispositivo ? req.query.dispositivo : null;
  const limite = Math.min(Math.max(Number(req.query.limite) || 200, 1), 1000);
  try {
    const { rows } = await pool.query(
      `SELECT id, dispositivo, tipo, bytes::float8 AS bytes, ops, recusadas, ocorrido_em
         FROM sincronizacoes
        WHERE ($1::text IS NULL OR dispositivo = $1::text)
        ORDER BY ocorrido_em DESC
        LIMIT $2`,
      [dispositivo, limite]
    );
    const { rows: totais } = await pool.query(
      `SELECT tipo, COUNT(*)::int AS n, COALESCE(SUM(bytes), 0)::float8 AS bytes
         FROM sincronizacoes
        WHERE ($1::text IS NULL OR dispositivo = $1::text)
        GROUP BY tipo`,
      [dispositivo]
    );
    res.json({ registros: rows, totais });
  } catch (err) {
    console.error('[sincronizacoes] erro', err);
    res.status(500).json({ erro: 'Falha ao consultar o histórico' });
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

// Migrações idempotentes (bancos novos e existentes), ver src/migracoes.js
await migrar(pool);

// Retenção do histórico de sincronizações (RETENCAO_SINCRONIZACOES_DIAS, padrão 180; 0 = guarda tudo).
// A trilha de auditoria não é apagada: é o registro de quem alterou o quê.
const RETENCAO_DIAS = Number(process.env.RETENCAO_SINCRONIZACOES_DIAS ?? 180);
async function aplicarRetencao() {
  if (!(RETENCAO_DIAS > 0)) return;
  try {
    const { rowCount } = await pool.query(`DELETE FROM sincronizacoes WHERE ocorrido_em < now() - make_interval(days => $1)`, [RETENCAO_DIAS]);
    if (rowCount) console.log(`[retenção] ${rowCount} sincronizações com mais de ${RETENCAO_DIAS} dias apagadas`);
  } catch (err) {
    console.warn('[retenção] falhou', err.message);
  }
}
aplicarRetencao();
setInterval(aplicarRetencao, 24 * 3600e3).unref();
app.listen(Number(PORT), () => console.log(`API ouvindo na porta ${PORT}`));
