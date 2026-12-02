import { db, conectar, aoRejeitar } from './db/database';
import { lerTrafego, recebidosSync } from './trafego';
import { somarDetalhe } from './trafegoDetalhe';
import { registrarSync, aoMudarHistoricoSync } from './historicoSync';
import { config } from './config';
import { conexao, aoMudarConexao } from './conexao';
import { aoMudarAtualizacao } from './atualizacao';
import { rede, lerWifi, medirInternet } from './rede';
import { $, toast, montarEstrutura } from './ui/base';
import {
  definirUltimoStatus,
  definirReagendarRede,
  reagendarRede,
  ORDEM_METRICAS,
  METRICAS,
  lerHist,
  historicos,
  historicosHora,
  registrar,
  descobrirServidor,
  medirPing,
  reiniciarPing,
  pintarIndicadores,
  atualizarPendentes
} from './ui/conexao';
import { telaEstoque, telaNovo, telaProduto } from './ui/estoque';
import { telaSync, enviarHistoricoSync } from './ui/sync';
import { telaAtualizacoes } from './ui/atualizacoes';
import { telaDados, telaAuditoria, telaLixeira, telaRestaurar, telaTabelas } from './ui/auditoria';
import { telaDocs } from './ui/docs';
import { iniciarVoltar } from './voltar';

export { chavesHistorico } from './ui/conexao';

/** Wi-Fi e ping da internet (GitHub): a cada config.intervaloInternetSeg com o app aberto. */
let timerRede: ReturnType<typeof setInterval> | undefined;

// ── roteamento ─────────────────────────────────────────────────────────
let abortAtual: AbortController | null = null;

function rotear() {
  abortAtual?.abort();
  abortAtual = new AbortController();
  const [, rota, param] = (location.hash.replace(/^#/, '') || '/').split('/');
  document.getElementById('tela')?.scrollTo(0, 0);
  if (rota === 'produto' && param) telaProduto(abortAtual.signal, param);
  else if (rota === 'novo') telaNovo(abortAtual.signal);
  else if (rota === 'sync') telaSync(abortAtual.signal, param ?? '');
  // Endereços antigos: Tráfego e Sincronizações agora são abas da Sincronização
  else if (rota === 'config') location.replace('#/sync');
  else if (rota === 'trafego') location.replace('#/sync/trafego');
  else if (rota === 'sincronizacoes') location.replace('#/sync/historico');
  else if (rota === 'atualizacoes') telaAtualizacoes(abortAtual.signal);
  else if (rota === 'auditoria') telaAuditoria(abortAtual.signal, param ?? '');
  else if (rota === 'dados') telaDados(abortAtual.signal);
  else if (rota === 'docs') telaDocs(abortAtual.signal, param ?? '');
  else if (rota === 'lixeira') telaLixeira(abortAtual.signal);
  else if (rota === 'tabelas') telaTabelas(abortAtual.signal, param ?? '');
  else if (rota === 'restaurar' && param) telaRestaurar(abortAtual.signal, param);
  else telaEstoque(abortAtual.signal);
}

let ultimoRecebimento = 0;
let baseRecebidos = 0;

export function iniciarUI() {
  // Históricos já carregados do armazém (main.ts)
  for (const m of ORDEM_METRICAS) {
    historicos[m] = lerHist(METRICAS[m].chave);
    historicosHora[m] = lerHist(METRICAS[m].chave + 'Hora');
  }
  montarEstrutura();
  db.registerListener({
    statusChanged: (s) => {
      // Log de sincronização: a cada recebimento concluído, os bytes que chegaram pelo stream
      const t = s.lastSyncedAt?.getTime() ?? 0;
      if (t && t !== ultimoRecebimento) {
        const bytes = recebidosSync.bytes - baseRecebidos;
        if (ultimoRecebimento && bytes > 0) registrarSync({ tipo: 'recebido', bytes });
        ultimoRecebimento = t;
        baseRecebidos = recebidosSync.bytes;
      }
      definirUltimoStatus(s);
      atualizarPendentes();
    }
  });
  aoRejeitar((r) =>
    toast(`${r.length} alteração${r.length > 1 ? 'ões recusadas' : ' recusada'} pelo servidor: ${r[0].motivo}`, 'erro')
  );
  aoMudarConexao(reiniciarPing);
  // Histórico de sincronizações vai para o servidor: logo depois de cada evento e a cada minuto
  let timerHist: ReturnType<typeof setTimeout> | undefined;
  aoMudarHistoricoSync(() => {
    clearTimeout(timerHist);
    timerHist = setTimeout(enviarHistoricoSync, 3000);
  });
  setInterval(enviarHistoricoSync, 60e3);
  setTimeout(enviarHistoricoSync, 5000);
  // Sem servidor configurado: procura sozinho na rede ao abrir
  if (!config.servidor) setTimeout(() => descobrirServidor(), 1500);

  // Menu do perfil: versão, Atualizações, Auditoria e tema
  const botaoPerfil = $<HTMLButtonElement>('.botao-perfil');
  const menu = $('.menu-perfil');
  const pintarTema = () =>
    menu.querySelectorAll<HTMLButtonElement>('[data-tema]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tema === config.tema)));
  const abrirMenu = (abrir: boolean) => {
    menu.hidden = !abrir;
    botaoPerfil.setAttribute('aria-expanded', String(abrir));
    if (abrir) pintarTema();
  };
  botaoPerfil.addEventListener('click', (e) => {
    e.stopPropagation();
    abrirMenu(menu.hidden);
  });
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    const alvo = e.target as HTMLElement;
    const tema = alvo.closest<HTMLButtonElement>('[data-tema]');
    if (tema) {
      config.tema = tema.dataset.tema as 'auto' | 'claro' | 'escuro';
      pintarTema();
    } else if (alvo.closest('a')) abrirMenu(false);
  });
  document.addEventListener('click', () => !menu.hidden && abrirMenu(false));
  window.addEventListener('hashchange', () => abrirMenu(false));
  document.addEventListener('visibilitychange', () => !document.hidden && medirPing());
  // Wi-Fi e internet a cada 5 s com o app aberto: ícone do topo, cartão Conexão e histórico
  const medirRede = async () => {
    if (document.hidden) return;
    const comWifi = conexao.tipo === 'wifi';
    await Promise.all([comWifi ? lerWifi() : Promise.resolve(), conexao.online ? medirInternet() : Promise.resolve()]);
    if (conexao.online) registrar('internet', rede.internet.falhou ? null : rede.internet.ms);
    pintarIndicadores();
  };
  medirRede();
  definirReagendarRede(() => {
    clearInterval(timerRede);
    timerRede = setInterval(medirRede, config.intervaloInternetSeg * 1000);
  });
  reagendarRede();
  // Dados trafegados pelo app (download/upload), somados a cada segundo, mesmo em segundo plano
  setInterval(() => {
    const t = lerTrafego();
    registrar('download', t.recebidos);
    registrar('upload', t.enviados);
    somarDetalhe(t.categorias);
  }, 1000);
  // Simulador: o botão "Ficar offline" de cada aparelho pausa a sincronização dele (só na versão web)
  if (config.simulado) {
    window.addEventListener('message', async (e) => {
      if (e.origin !== location.origin || e.data?.tipo !== 'offline') return;
      config.pausada = Boolean(e.data.valor);
      await conectar();
      reiniciarPing();
      atualizarPendentes();
    });
  }
  aoMudarAtualizacao(pintarIndicadores);
  setInterval(atualizarPendentes, 3000);
  window.addEventListener('hashchange', rotear);
  iniciarVoltar(); // botão voltar do Android: tela anterior; na inicial, pergunta antes de sair
  rotear();
  atualizarPendentes();
  medirPing();
}
