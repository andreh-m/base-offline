#!/usr/bin/env node
/**
 * Publica a versão atual do app SÓ no servidor local (Docker), sem passar pelo GitHub.
 *
 *   node scripts/publicar-local.mjs "nota 1" "nota 2"
 *
 * Compila o app, empacota (bundle-<versão>.zip), calcula o SHA-256 e grava no espelho de
 * atualizações do container `api` (/data/atualizacoes). Os aparelhos com esse servidor
 * configurado veem a versão nova pela rede local (o app consulta o servidor local antes do GitHub).
 *
 * A versão ganha um decimal sobre a do espelho (29 → 29.1 → 29.2…), então a próxima versão
 * publicada pelo GitHub (30) passa na frente e o espelho volta a seguir o GitHub.
 * Só serve para mudanças da camada web: mudanças nativas exigem APK (pipeline do GitHub).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assinar } from './assinar-manifesto.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const pastaApp = join(raiz, 'app');
const JSZip = createRequire(join(pastaApp, 'package.json'))('jszip');
const notas = process.argv.slice(2);

const docker = (...args) => execFileSync('docker', ['compose', ...args], { cwd: raiz, encoding: 'utf8' });

// 1. Versão atual do espelho → próxima versão local
let atual = null;
try {
  atual = JSON.parse(docker('exec', '-T', 'api', 'cat', '/data/atualizacoes/latest.json'));
} catch {
  /* espelho vazio */
}
if (!atual?.version) throw new Error('O espelho do servidor local ainda não tem versão (o servidor precisa ter baixado uma do GitHub).');
const [inteiro, dec] = String(atual.version).split('.');
const versao = `${inteiro}.${dec ? Number(dec) + 1 : 1}`;
console.log(`Espelho em v${atual.version} → publicando v${versao} só no servidor local`);

// 2. Build do app com o número da versão
execFileSync('npm', ['run', 'build'], { cwd: pastaApp, stdio: 'inherit', shell: true, env: { ...process.env, VITE_BUILD: versao } });

// 3. Pacote (arquivos de dist na raiz do zip, como no pipeline)
const dist = join(pastaApp, 'dist');
const zip = new JSZip();
const adicionar = (pasta) => {
  for (const nome of readdirSync(pasta)) {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) adicionar(caminho);
    // Sem o SQLite em WebAssembly: no Android o banco é o SQLite nativo (pacote ~70% menor)
    else if (nome.endsWith('.wasm')) continue;
    else zip.file(relative(dist, caminho).split(sep).join('/'), readFileSync(caminho));
  }
};
adicionar(dist);
const conteudo = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
const arquivo = `bundle-${versao}.zip`;
const checksum = createHash('sha256').update(conteudo).digest('hex');

// 4. Manifesto (mesmo formato do GitHub, com local: true)
const info = { version: versao, data: new Date().toISOString(), tamanho: conteudo.length, exige_apk: false, notas: notas.length ? notas : ['Versão publicada no servidor local'] };
const semAssinatura = {
  ...info,
  url: arquivo,
  url_local: arquivo,
  checksum,
  local: true,
  historico: [info, ...(atual.historico ?? [])].slice(0, 10)
};
// Assinado com .chaves/atualizacao-privada.pem: o app só aceita manifesto local assinado
const manifesto = assinar(semAssinatura);
if (!manifesto) throw new Error('Sem chave de assinatura (.chaves/atualizacao-privada.pem ou ATUALIZACAO_CHAVE_PRIVADA): o app recusaria esta versão.');

// 5. Copia para o volume do container api
const tmp = mkdtempSync(join(tmpdir(), 'publicar-local-'));
writeFileSync(join(tmp, arquivo), conteudo);
writeFileSync(join(tmp, 'latest.json'), JSON.stringify(manifesto, null, 2));
docker('cp', join(tmp, arquivo), `api:/data/atualizacoes/${arquivo}`);
docker('cp', join(tmp, 'latest.json'), 'api:/data/atualizacoes/latest.json.tmp');
docker('exec', '-T', 'api', 'mv', '/data/atualizacoes/latest.json.tmp', '/data/atualizacoes/latest.json');
console.log(`Publicado: v${versao} (${(conteudo.length / 1024 / 1024).toFixed(2)} MB, sha256 ${checksum.slice(0, 12)}…)`);
