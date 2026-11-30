#!/usr/bin/env node
/**
 * Assinatura do manifesto de atualização (latest.json).
 *
 * O app só confia num manifesto vindo do servidor local (http) se a assinatura conferir com a
 * chave pública embutida nele (app/src/atualizacao.ts, CHAVE_PUBLICA). Assim ninguém na rede
 * consegue se passar pelo servidor e entregar um pacote com um checksum "próprio".
 *
 *   node scripts/assinar-manifesto.mjs pages/latest.json
 *
 * Chave privada (ECDSA P-256, PEM): variável ATUALIZACAO_CHAVE_PRIVADA (segredo do GitHub, no
 * pipeline) ou o arquivo .chaves/atualizacao-privada.pem (fora do git, no notebook).
 * Sem chave, não assina e avisa (o manifesto do GitHub, servido por https, continua valendo).
 */
import { createPrivateKey, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Texto assinado: os campos que decidem o que é baixado e instalado. */
export const textoAssinado = (m) =>
  ['base-offline', m.version, m.checksum, m.apk_sha256 ?? '', m.exige_apk ? '1' : '0'].join('|');

export function chavePrivada() {
  const pem = process.env.ATUALIZACAO_CHAVE_PRIVADA || (existsSync(join(raiz, '.chaves/atualizacao-privada.pem')) ? readFileSync(join(raiz, '.chaves/atualizacao-privada.pem'), 'utf8') : '');
  return pem ? createPrivateKey(pem) : null;
}

/** Devolve o manifesto com o campo `assinatura` (base64, ECDSA P-256 SHA-256 em r||s). */
export function assinar(manifesto, chave = chavePrivada()) {
  if (!chave) return null;
  const assinatura = sign('sha256', Buffer.from(textoAssinado(manifesto)), { key: chave, dsaEncoding: 'ieee-p1363' }).toString('base64');
  return { ...manifesto, assinatura };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arquivo = process.argv[2];
  if (!arquivo) throw new Error('Uso: node scripts/assinar-manifesto.mjs <latest.json>');
  const m = JSON.parse(readFileSync(arquivo, 'utf8'));
  const assinado = assinar(m);
  if (!assinado) {
    console.warn('::warning::Sem ATUALIZACAO_CHAVE_PRIVADA: manifesto publicado sem assinatura (o servidor local não será aceito para decidir versões).');
  } else {
    writeFileSync(arquivo, JSON.stringify(assinado, null, 2) + '\n');
    console.log(`Manifesto v${m.version} assinado.`);
  }
}
