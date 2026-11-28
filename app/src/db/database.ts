import { PowerSyncDatabase } from '@powersync/capacitor';
import { AppSchema } from './schema';
import { Connector, type Rejeicao } from './connector';
import { config } from '../config';

/** Banco local. No Android usa SQLite nativo; no navegador, SQLite em WebAssembly. */
export const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: 'estoque.sqlite' }
});

const ouvintesRejeicao = new Set<(r: Rejeicao[]) => void>();
export function aoRejeitar(fn: (r: Rejeicao[]) => void) {
  ouvintesRejeicao.add(fn);
  return () => ouvintesRejeicao.delete(fn);
}

const connector = new Connector((r) => ouvintesRejeicao.forEach((fn) => fn(r)));

/** Conecta (ou reconecta) ao servidor. Sem conexão, o app segue funcionando com o banco local. */
export async function conectar() {
  if (!config.completa) return;
  await db.disconnect();
  db.connect(connector);
}
