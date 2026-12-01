#!/usr/bin/env node
/**
 * Túnel do notebook para a internet (Cloudflare), sem abrir portas no roteador.
 *
 *   node scripts/tunel.mjs           liga o túnel e mostra o endereço https://
 *   node scripts/tunel.mjs endereco  mostra o endereço atual
 *   node scripts/tunel.mjs parar     desliga o túnel e volta ao modo só rede local
 *
 * Ligar grava no .env:
 *   COMPOSE_PROFILES=tunel   (ou tunel-fixo, se TUNEL_TOKEN estiver preenchido)
 *   AUTENTICACAO=misto       (chave do app na rede local; usuário e senha pela internet)
 * Assim qualquer "docker compose up -d" depois mantém o túnel ligado.
 *
 * Sem TUNEL_TOKEN o endereço é aleatório (*.trycloudflare.com) e muda quando o túnel reinicia:
 * bom para testar. Para endereço fixo, ver documentação interna: Túnel.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const arquivoEnv = join(raiz, '.env');
const comando = process.argv[2] ?? 'ligar';

const docker = (...args) =>
  execFileSync('docker', ['compose', ...args], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const dockerVisivel = (...args) => execFileSync('docker', ['compose', ...args], { cwd: raiz, stdio: 'inherit' });

function lerEnv() {
  return readFileSync(arquivoEnv, 'utf8').replace(/\r\n/g, '\n');
}
function valorEnv(texto, nome) {
  return texto.match(new RegExp(`^${nome}=(.*)$`, 'm'))?.[1]?.trim() ?? '';
}
/** Define (ou remove, com valor null) uma variável do .env, mantendo o resto do arquivo. */
function definirEnv(texto, nome, valor) {
  const linha = new RegExp(`^${nome}=.*\\n?`, 'm');
  if (valor === null) return texto.replace(linha, '');
  if (linha.test(texto)) return texto.replace(new RegExp(`^${nome}=.*$`, 'm'), `${nome}=${valor}`);
  return `${texto.replace(/\n*$/, '\n')}${nome}=${valor}\n`;
}

async function endereco(tentativas = 1) {
  for (let i = 0; i < tentativas; i++) {
    const logs = docker('logs', '--no-log-prefix', 'tunel');
    const achados = logs.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g);
    if (achados) return achados.at(-1);
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

async function conferir(url) {
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch(`${url}/api/descoberta`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return (await r.json()).autenticacao;
    } catch {
      /* o DNS do endereço novo leva alguns segundos */
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

if (comando === 'parar') {
  let env = lerEnv();
  docker('--profile', 'tunel', '--profile', 'tunel-fixo', 'rm', '-sf', 'tunel', 'tunel-fixo');
  env = definirEnv(env, 'COMPOSE_PROFILES', null);
  if (valorEnv(env, 'AUTENTICACAO') === 'misto') env = definirEnv(env, 'AUTENTICACAO', null);
  writeFileSync(arquivoEnv, env);
  dockerVisivel('up', '-d', 'api');
  console.log('\nTúnel desligado. O servidor voltou a atender só a rede local (chave do app).');
} else if (comando === 'endereco') {
  console.log((await endereco()) ?? 'Túnel rápido desligado (ou com endereço fixo: veja o painel da Cloudflare).');
} else if (comando === 'ligar') {
  let env = lerEnv();
  const fixo = Boolean(valorEnv(env, 'TUNEL_TOKEN'));
  env = definirEnv(env, 'COMPOSE_PROFILES', fixo ? 'tunel-fixo' : 'tunel');
  env = definirEnv(env, 'AUTENTICACAO', 'misto');
  writeFileSync(arquivoEnv, env);
  dockerVisivel('up', '-d', '--build', 'api', 'caddy', fixo ? 'tunel-fixo' : 'tunel');
  if (fixo) {
    console.log('\nTúnel fixo ligado: use o endereço configurado no painel da Cloudflare.');
  } else {
    const url = await endereco(60);
    if (!url) throw new Error('O túnel não informou o endereço. Veja: docker compose logs tunel');
    const modo = await conferir(url);
    console.log(`\nEndereço do servidor na internet:\n\n   ${url}\n`);
    console.log(modo ? `Respondendo (autenticação pela internet: ${modo}).` : 'Ainda não respondeu; tente em alguns segundos.');
    console.log('Nos aparelhos: Sincronização › Configurar servidor › este endereço + usuário e senha.');
    console.log('Criar usuário:  docker compose exec api node src/usuarios.js criar NOME');
    console.log('O endereço muda se o túnel reiniciar (node scripts/tunel.mjs endereco mostra o atual).');
  }
} else {
  console.error('Uso: node scripts/tunel.mjs [ligar | endereco | parar]');
  process.exit(1);
}
