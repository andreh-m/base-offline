import './trafego'; // primeiro: conta os bytes de todas as requisições do app
import './style.css';
import { db, conectar } from './db/database';
import { iniciarUI, chavesHistorico } from './ui';
import { carregarArmazem } from './armazem';
import { CHAVE_DETALHE } from './trafegoDetalhe';
import { iniciarAtualizacoes } from './atualizacao';
import { vigiarVersaoNova } from './avisoVersao';
import { iniciarConexao } from './conexao';
import { aplicarTema, config } from './config';

aplicarTema(); // antes de desenhar, para não piscar no tema errado

async function main() {
  await iniciarConexao(); // indicador de internet
  await db.init(); // abre o SQLite local; a partir daqui o app funciona offline
  config.pausada = false; // a pausa manual saiu da interface; nada fica preso pausado
  await carregarArmazem([...chavesHistorico(), CHAVE_DETALHE]); // históricos de Conexão e Tráfego (IndexedDB)
  iniciarUI();
  conectar(); // tenta sincronizar em segundo plano; sem servidor, segue offline
  iniciarAtualizacoes(); // verifica e baixa funcionalidades novas em segundo plano
  vigiarVersaoNova(); // o servidor avisa versão nova pela sincronização (tabela versoes)
}

main().catch((err) => {
  console.error(err);
  document.body.textContent = `Não foi possível abrir o banco local: ${err?.message ?? err}`;
});
