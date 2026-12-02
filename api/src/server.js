import express from 'express';
import pg from 'pg';
import { timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify, base64url } from 'jose';
import { aplicarLote } from './upload.js';
import { rotasAtualizacoes, vigiarVersao } from './atualizacoes.js';
import { migrar } from './migracoes.js';
import { conferirSenha, hashRenovacao, novaRenovacao, bloqueado, registrarFalha, limparFalhas, acessoAtivo } from './acesso.js';

const { DATABASE_URL, JWT_SECRET, APP_KEY, PORT = '6060' } = process.env;
// chave (padrão, rede local): APP_KEY compartilhada. usuario (nuvem): login com usuário e senha,
// acesso revogável por aparelho (ver src/acesso.js e src/usuarios.js). misto (túnel no notebook):
// chave para quem chega pela rede local, usuário e senha para quem chega pelo túnel da internet.
const AUTENTICACAO = ['usuario', 'misto'].includes(process.env.AUTENTICACAO) ? process.env.AUTENTICACAO : 'chave';
const horas = (v, padrao) => Math.min(Math.max(Number(v) || padrao, 0.25), 24);
// Validade do token de sincronização, em horas (nuvem: curto, para revogação valer logo)
const TOKEN_HORAS = horas(process.env.TOKEN_HORAS, 12);
// Tokens obtidos por login (chave de renovação). No modo misto são curtos mesmo com TOKEN_HORAS longo.
const TOKEN_HORAS_LOGIN = horas(process.env.TOKEN_HORAS_LOGIN, AUTENTICACAO === 'misto' ? 1 : TOKEN_HORAS);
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
// Atrás do Caddy (rede interna do Docker): o IP real vem em X-Forwarded-For (limite de tentativas)
app.set('trust proxy', 'loopback, uniquelocal');
app.use(express.json({ limit: '5mb' }));

// O app roda em http://localhost dentro do APK, então precisa de CORS
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'content-type, authorization');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Pedidos vindos do túnel passam pelo site interno :8081 do Caddy, que marca X-Origem: tunel e
// repassa o IP real (Cf-Connecting-Ip). O site da rede local apaga esses cabeçalhos.
const peloTunel = (req) => req.get('x-origem') === 'tunel';
const ipCliente = (req) => (peloTunel(req) && req.get('x-cliente-ip')) || req.ip;
/** Modo de autenticação que vale para este pedido. */
const modoDoPedido = (req) => (AUTENTICACAO === 'misto' ? (peloTunel(req) ? 'usuario' : 'chave') : AUTENTICACAO);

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
    if (!(await acessoAtivo(pool, payload.acesso))) return res.status(401).json({ erro: 'Acesso revogado' });
    req.dispositivo = payload.sub;
    req.usuario = payload.usuario ?? null;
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
app.get('/api/descoberta', (req, res) => {
  // autenticacao diz ao app se pede a chave do app ou usuário e senha
  res.set('Cache-Control', 'no-store').json({ servico: 'base-offline', autenticacao: modoDoPedido(req) });
});

/** Token curto de sincronização (o PowerSync valida com o mesmo segredo). */
async function emitirToken(dispositivo, extra = {}, validadeHoras = TOKEN_HORAS) {
  const expiraEm = Math.floor(Date.now() / 1000 + validadeHoras * 3600);
  const token = await new SignJWT(extra)
    .setProtectedHeader({ alg: 'HS256', kid: KID })
    .setSubject(dispositivo)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(expiraEm)
    .sign(segredo);
  return { token, expires_at: new Date(expiraEm * 1000).toISOString() };
}

const dispositivoValido = (d) => typeof d === 'string' && d.length > 0 && d.length <= 100;

// Login de um aparelho (modo usuario): usuário + senha → chave de renovação (guardada no
// aparelho no lugar da senha) e o primeiro token. Tentativas limitadas por IP e por usuário.
app.post('/api/auth/login', async (req, res) => {
  if (AUTENTICACAO === 'chave') return res.status(404).json({ erro: 'Este servidor usa a chave do app' });
  const { usuario, senha, device_id } = req.body ?? {};
  if (typeof usuario !== 'string' || typeof senha !== 'string' || !dispositivoValido(device_id)) {
    return res.status(400).json({ erro: 'usuario, senha e device_id obrigatórios' });
  }
  const nome = usuario.trim().toLowerCase();
  const chaves = [`ip:${ipCliente(req)}`, `u:${nome}`];
  if (bloqueado(...chaves)) return res.status(429).json({ erro: 'Muitas tentativas. Tente de novo em 15 minutos' });
  try {
    const { rows } = await pool.query('SELECT id, senha_hash, ativo FROM usuarios WHERE nome = $1', [nome]);
    const u = rows[0];
    if (!u || !u.ativo || !(await conferirSenha(senha, u.senha_hash))) {
      registrarFalha(...chaves);
      return res.status(401).json({ erro: 'Usuário ou senha incorretos' });
    }
    limparFalhas(...chaves);
    const renovacao = novaRenovacao();
    const { rows: [acesso] } = await pool.query(
      'INSERT INTO acessos (usuario_id, dispositivo, renovacao_hash, ultimo_uso) VALUES ($1, $2, $3, now()) RETURNING id',
      [u.id, device_id, hashRenovacao(renovacao)]
    );
    console.log(`[acesso] ${nome} entrou no aparelho ${device_id}`);
    res.json({ renovacao, usuario: nome, ...(await emitirToken(device_id, { usuario: nome, acesso: acesso.id }, TOKEN_HORAS_LOGIN)) });
  } catch (err) {
    console.error('[login] erro', err);
    res.status(500).json({ erro: 'Falha no login' });
  }
});

// Token de sincronização. Modo chave: APP_KEY + aparelho. Modo usuario: chave de renovação do login.
// Modo misto: a chave do app só vale na rede local; a chave de renovação vale dos dois lados.
app.post('/api/auth/token', async (req, res) => {
  const { app_key, renovacao, device_id } = req.body ?? {};
  if (!dispositivoValido(device_id)) return res.status(400).json({ erro: 'device_id obrigatório' });
  const ip = ipCliente(req);
  if (AUTENTICACAO === 'chave' || (modoDoPedido(req) === 'chave' && app_key !== undefined)) {
    if (!chaveConfere(app_key)) return res.status(401).json({ erro: 'Chave do app incorreta' });
    return res.json(await emitirToken(device_id));
  }
  if (typeof renovacao !== 'string' || !renovacao) return res.status(401).json({ erro: 'Entre com usuário e senha', login: true });
  if (bloqueado(`ip:${ip}`)) return res.status(429).json({ erro: 'Muitas tentativas. Tente de novo em 15 minutos' });
  try {
    const { rows } = await pool.query(
      `UPDATE acessos a SET ultimo_uso = now()
         FROM usuarios u
        WHERE a.renovacao_hash = $1 AND a.dispositivo = $2 AND a.revogado_em IS NULL
          AND u.id = a.usuario_id AND u.ativo
       RETURNING a.id, u.nome`,
      [hashRenovacao(renovacao), device_id]
    );
    if (!rows[0]) {
      registrarFalha(`ip:${ip}`);
      return res.status(401).json({ erro: 'Acesso revogado ou inválido. Entre de novo', login: true });
    }
    res.json(await emitirToken(device_id, { usuario: rows[0].nome, acesso: rows[0].id }, TOKEN_HORAS_LOGIN));
  } catch (err) {
    console.error('[token] erro', err);
    res.status(500).json({ erro: 'Falha ao emitir token' });
  }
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
  // Período opcional (tela Monitor): desde/ate em ISO; inválido = sem limite
  const data = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
  const desde = data(req.query.desde);
  const ate = data(req.query.ate);
  const filtro = `($1::text IS NULL OR dispositivo = $1::text)
          AND ($2::timestamptz IS NULL OR ocorrido_em >= $2::timestamptz)
          AND ($3::timestamptz IS NULL OR ocorrido_em <= $3::timestamptz)`;
  try {
    const { rows } = await pool.query(
      `SELECT id, dispositivo, tipo, bytes::float8 AS bytes, ops, recusadas, ocorrido_em
         FROM sincronizacoes
        WHERE ${filtro}
        ORDER BY ocorrido_em DESC
        LIMIT $4`,
      [dispositivo, desde, ate, limite]
    );
    const { rows: totais } = await pool.query(
      `SELECT tipo, COUNT(*)::int AS n, COALESCE(SUM(bytes), 0)::float8 AS bytes
         FROM sincronizacoes
        WHERE ${filtro}
        GROUP BY tipo`,
      [dispositivo, desde, ate]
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

// Versão nova no espelho → tabela versoes → aparelhos avisados pela sincronização
vigiarVersao(pool);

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
