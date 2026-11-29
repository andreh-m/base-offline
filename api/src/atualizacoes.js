/**
 * Espelho local das atualizações do app.
 *
 * Quando o servidor tem internet, ele baixa a última versão publicada no GitHub Pages
 * (latest.json + bundle-N.zip), confere o SHA-256 e guarda no volume. Os aparelhos da
 * rede local passam a baixar a atualização deste servidor, sem precisar de internet.
 *
 * O manifesto servido é o mesmo do GitHub (mesma versão, checksum e notas). O campo `url`
 * continua apontando para o GitHub, para que apps antigos (até a v7), que só tentam `url`,
 * consigam baixar; o pacote local vai em `url_local` ("bundle-N.zip"), que o app resolve a
 * partir do endereço do servidor e tenta primeiro.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ORIGEM = process.env.ATUALIZACOES_ORIGEM || 'https://andreh-m.github.io/base-offline/latest.json';
const PASTA = process.env.ATUALIZACOES_PASTA || '/data/atualizacoes';
// Intervalo entre buscas no GitHub, em minutos (ATUALIZACOES_INTERVALO_MIN no .env; padrão 10, mínimo 1)
const INTERVALO_MIN = Math.max(1, Number(process.env.ATUALIZACOES_INTERVALO_MIN) || 10);
const INTERVALO_MS = INTERVALO_MIN * 60 * 1000;
const ARQUIVO_BUNDLE = /^bundle-\d+\.zip$/;

let ultimaTentativa = null;
let ultimoErro = null;

async function manifestoLocal() {
  try {
    return JSON.parse(await readFile(join(PASTA, 'latest.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Baixa a versão publicada se ela ainda não estiver no espelho. */
export async function espelhar() {
  ultimaTentativa = new Date().toISOString();
  try {
    const res = await fetch(`${ORIGEM}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Origem respondeu ${res.status}`);
    const remoto = await res.json();
    if (!remoto?.version || !remoto?.url || !remoto?.checksum) throw new Error('Manifesto da origem incompleto');

    const atual = await manifestoLocal();
    const arquivo = `bundle-${remoto.version}.zip`;
    if (atual?.version === String(remoto.version) && atual?.checksum === remoto.checksum) {
      // Mesma versão: só atualiza notas e histórico, se mudaram
      await gravarManifesto({ ...remoto, url: new URL(remoto.url, ORIGEM).href, url_local: arquivo });
      ultimoErro = null;
      return;
    }

    const pacote = await fetch(new URL(remoto.url, ORIGEM), { signal: AbortSignal.timeout(5 * 60 * 1000) });
    if (!pacote.ok) throw new Error(`Download do pacote respondeu ${pacote.status}`);
    const dados = Buffer.from(await pacote.arrayBuffer());
    const sha = createHash('sha256').update(dados).digest('hex');
    if (sha !== remoto.checksum) throw new Error('Pacote baixado com checksum diferente do manifesto; descartado');

    await mkdir(PASTA, { recursive: true });
    await writeFile(join(PASTA, `${arquivo}.tmp`), dados);
    await rename(join(PASTA, `${arquivo}.tmp`), join(PASTA, arquivo));
    await gravarManifesto({ ...remoto, url: new URL(remoto.url, ORIGEM).href, url_local: arquivo });

    // Mantém só o pacote da versão atual
    for (const nome of await readdir(PASTA)) {
      if (ARQUIVO_BUNDLE.test(nome) && nome !== arquivo) await rm(join(PASTA, nome), { force: true });
    }
    ultimoErro = null;
    console.log(`[atualizações] v${remoto.version} espelhada (${dados.length} bytes)`);
  } catch (err) {
    ultimoErro = err?.message ?? String(err);
    // Sem internet é esperado: os aparelhos seguem usando a última versão espelhada
    console.warn(`[atualizações] não foi possível espelhar: ${ultimoErro}`);
  }
}

async function gravarManifesto(manifesto) {
  await mkdir(PASTA, { recursive: true });
  const tmp = join(PASTA, 'latest.json.tmp');
  await writeFile(tmp, JSON.stringify(manifesto, null, 2));
  await rename(tmp, join(PASTA, 'latest.json'));
}

/** Rotas públicas (o pacote já é público no GitHub Pages). */
export function rotasAtualizacoes(app) {
  app.get('/api/atualizacoes/latest.json', async (_req, res) => {
    const m = await manifestoLocal();
    res.set('cache-control', 'no-store');
    if (!m) return res.status(404).json({ erro: 'Nenhuma versão espelhada ainda' });
    res.json(m);
  });

  app.get('/api/atualizacoes/status', async (_req, res) => {
    const m = await manifestoLocal();
    res.json({ origem: ORIGEM, versao: m?.version ?? null, intervaloMin: INTERVALO_MIN, ultimaTentativa, ultimoErro });
  });

  app.get('/api/atualizacoes/:arquivo', (req, res) => {
    if (!ARQUIVO_BUNDLE.test(req.params.arquivo)) return res.status(404).json({ erro: 'Arquivo não encontrado' });
    res.sendFile(req.params.arquivo, { root: PASTA }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ erro: 'Arquivo não encontrado' });
    });
  });

  espelhar();
  setInterval(espelhar, INTERVALO_MS).unref();
}
