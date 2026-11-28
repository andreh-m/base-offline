import './style.css';
import { db, conectar } from './db/database';
import { iniciarUI } from './ui';

async function main() {
  await db.init(); // abre o SQLite local; a partir daqui o app funciona offline
  iniciarUI();
  conectar(); // tenta sincronizar em segundo plano; sem servidor, segue offline
}

main().catch((err) => {
  console.error(err);
  document.body.textContent = `Não foi possível abrir o banco local: ${err?.message ?? err}`;
});
