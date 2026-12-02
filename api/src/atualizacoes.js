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
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ORIGEM = process.env.ATUALIZACOES_ORIGEM || 'https://andreh-m.github.io/base-offline/latest.json';
const PASTA = process.env.ATUALIZACOES_PASTA || '/data/atualizacoes';
// Intervalo entre buscas no GitHub, em minutos (ATUALIZACOES_INTERVALO_MIN no .env; padrão 10, mínimo 1)
const INTERVALO_MIN = Math.max(1, Number(process.env.ATUALIZACOES_INTERVALO_MIN) || 10);
const INTERVALO_MS = INTERVALO_MIN * 60 * 1000;
// Versões publicadas só no servidor local têm decimal (ex.: bundle-28.1.zip, ver scripts/publicar-local.mjs)
const ARQUIVO_BUNDLE = /^bundle-\d+(\.\d+)?\.zip$/;
const ARQUIVO_APK = /^estoque-\d+\.apk$/;

let ultimaTentativa = null;
let ultimoErro = null;

async function manifestoLocal() {
  try {
    return JSON.parse(await readFile(join(PASTA, 'latest.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Avisa os aparelhos de versão nova: a cada 3 s confere o latest.json do espelho (que muda pelo
 * publicar-local ou pelo espelho do GitHub) e grava a versão na tabela versoes. O PowerSync
 * entrega a mudança aos aparelhos conectados em segundos (ver app/src/avisoVersao.ts).
 */
export function vigiarVersao(pool) {
  let ultima = null;
  const conferir = async () => {
    const m = await manifestoLocal();
    if (!m?.version) return;
    const chave = `${m.version}|${m.checksum ?? ''}`;
    if (chave === ultima) return;
    try {
      await pool.query(
        `INSERT INTO versoes (id, versao, exige_apk, notas, publicada_em) VALUES ('atual', $1, $2, $3, now())
         ON CONFLICT (id) DO UPDATE SET versao = EXCLUDED.versao, exige_apk = EXCLUDED.exige_apk,
           notas = EXCLUDED.notas, publicada_em = now()
         WHERE versoes.versao IS DISTINCT FROM EXCLUDED.versao OR versoes.notas IS DISTINCT FROM EXCLUDED.notas`,
        [String(m.version), Boolean(m.exige_apk), (m.notas ?? []).join('\n')]
      );
      if (ultima !== null) console.log(`[atualizações] aparelhos avisados da v${m.version}`);
      ultima = chave;
    } catch (err) {
      console.warn(`[atualizações] aviso de versão: ${err?.message ?? err}`);
    }
  };
  conferir();
  setInterval(conferir, 3000);
}

/**
 * Baixa um arquivo em fluxo (sem carregar tudo na memória), calculando o SHA-256 durante o
 * download, e só o põe no espelho se bater. Assim a API segue respondendo (ping, sincronização)
 * enquanto baixa o APK, que tem dezenas de MB.
 */
async function baixarConferido(url, sha256, nome, timeoutMs) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok || !res.body) throw new Error(`Download de ${nome} respondeu ${res.status}`);
  await mkdir(PASTA, { recursive: true });
  const tmp = join(PASTA, `${nome}.tmp`);
  const hash = createHash('sha256');
  let bytes = 0;
  const contar = new Transform({
    transform(pedaco, _enc, pronto) {
      hash.update(pedaco);
      bytes += pedaco.length;
      pronto(null, pedaco);
    }
  });
  try {
    await pipeline(Readable.fromWeb(res.body), contar, createWriteStream(tmp));
    if (hash.digest('hex') !== sha256) throw new Error(`${nome} baixado com checksum diferente do manifesto; descartado`);
    await rename(tmp, join(PASTA, nome));
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  return bytes;
}

const existe = (nome) => stat(join(PASTA, nome)).then(() => true, () => false);

/** Baixa a versão publicada (pacote e, se houver, APK) se ainda não estiver no espelho. */
export async function espelhar() {
  ultimaTentativa = new Date().toISOString();
  try {
    const res = await fetch(`${ORIGEM}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Origem respondeu ${res.status}`);
    const remoto = await res.json();
    if (!remoto?.version || !remoto?.url || !remoto?.checksum) throw new Error('Manifesto da origem incompleto');

    const atual = await manifestoLocal();
    // Versão publicada só no servidor local, mais nova que a do GitHub: fica até o GitHub passar dela
    if (atual?.local && Number(atual.version) > Number(remoto.version)) {
      ultimoErro = null;
      return;
    }
    const arquivo = `bundle-${remoto.version}.zip`;
    const urlPacote = new URL(remoto.url, ORIGEM).href;
    if (!(atual?.checksum === remoto.checksum && (await existe(arquivo)))) {
      const bytes = await baixarConferido(urlPacote, remoto.checksum, arquivo, 5 * 60 * 1000);
      console.log(`[atualizações] v${remoto.version} espelhada (${bytes} bytes)`);
    }

    // APK da versão (para o app instalar sozinho quando a versão exige APK novo).
    // Falha aqui não impede o pacote: o app baixa o APK pelo GitHub.
    let apkLocal;
    if (remoto.apk_url && remoto.apk_sha256) {
      const nomeApk = `estoque-${remoto.version}.apk`;
      try {
        if (!(atual?.apk_sha256 === remoto.apk_sha256 && (await existe(nomeApk)))) {
          const bytes = await baixarConferido(remoto.apk_url, remoto.apk_sha256, nomeApk, 10 * 60 * 1000);
          console.log(`[atualizações] APK v${remoto.version} espelhado (${bytes} bytes)`);
        }
        apkLocal = nomeApk;
      } catch (err) {
        console.warn(`[atualizações] APK não espelhado: ${err?.message ?? err}`);
      }
    }

    await gravarManifesto({ ...remoto, url: urlPacote, url_local: arquivo, ...(apkLocal && { apk_local: apkLocal }) });

    // Mantém só os arquivos da versão atual
    for (const nome of await readdir(PASTA)) {
      if ((ARQUIVO_BUNDLE.test(nome) && nome !== arquivo) || (ARQUIVO_APK.test(nome) && nome !== apkLocal)) {
        await rm(join(PASTA, nome), { force: true });
      }
    }
    ultimoErro = null;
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
    res.json({ origem: ORIGEM, versao: m?.version ?? null, apk: m?.apk_local ?? null, intervaloMin: INTERVALO_MIN, ultimaTentativa, ultimoErro });
  });

  app.get('/api/atualizacoes/:arquivo', (req, res) => {
    if (!ARQUIVO_BUNDLE.test(req.params.arquivo) && !ARQUIVO_APK.test(req.params.arquivo)) return res.status(404).json({ erro: 'Arquivo não encontrado' });
    if (ARQUIVO_APK.test(req.params.arquivo)) res.type('application/vnd.android.package-archive');
    res.sendFile(req.params.arquivo, { root: PASTA }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ erro: 'Arquivo não encontrado' });
    });
  });

  espelhar();
  setInterval(espelhar, INTERVALO_MS).unref();
}
