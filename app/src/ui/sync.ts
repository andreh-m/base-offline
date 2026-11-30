import { conectar, postarApi, entrar, modoAutenticacao } from '../db/database';
import { fmtBytes } from '../trafego';
import { historicoSync, aoMudarHistoricoSync, pendentesServidor, marcarNoServidor } from '../historicoSync';
import { config, gravarLocal } from '../config';
import { conexao } from '../conexao';
import { permitirLocalizacaoWifi } from '../rede';
import { esc, fmtData, $, toast, ICONE, definirTopo, enquantoAberta, aoIndicadores, type Tela } from './base';
import {
  ultimoStatus,
  qtdPendentes,
  estadoSync,
  OPCOES_PING_SEG,
  reagendarRede,
  PERIODOS,
  type Periodo,
  periodoGrafico,
  tipoGrafico,
  definirZoomGrafico,
  NOME_PERIODO,
  ativarZoomGrafico,
  progressoDescoberta,
  definirAoProgressoDescoberta,
  descobrirServidor,
  reiniciarPing,
  pintarIndicadores,
  atualizarPendentes
} from './conexao';

export const telaSync: Tela = (signal) => {
  definirTopo('Sincronização', { aba: 'sync' });
  const tela = $('#tela');
  tela.innerHTML = `
    <div class="sync-compacta">
    <section class="cartao cartao-sync" aria-labelledby="s-titulo">
      <div class="cartao-estado">
        <span class="estado-icone ind-sync">${ICONE.sync}</span>
        <div><p class="estado-titulo" id="s-titulo"></p><p class="estado-sub" id="s-sub"></p></div>
      </div>
      <div class="dados-sync">
        <p><span>Última sincronização</span><b id="s-ultima"></b></p>
        <p><span>Aguardando envio</span><b id="s-pend"></b></p>
        <p><span>Erro</span><b id="s-erro"></b></p>
        <p><span>Este aparelho</span><b class="id">${esc(config.simulado ? `${config.simulado} (simulado)` : config.dispositivo.slice(0, 8))}</b></p>
      </div>
      <details class="log-sync">
        <summary>Histórico de sincronização <small id="s-log-resumo"></small></summary>
        <ul class="log-sync-lista" id="s-log"></ul>
      </details>
      <details class="editar-servidor" ${config.completa ? '' : 'open'}>
        <summary>${config.completa ? 'Editar servidor' : 'Configurar servidor'}</summary>
        <form class="formulario" id="form-config">
          <label>Endereço do servidor
            <input name="servidor" type="url" inputmode="url" required placeholder="http://192.168.0.10" value="${esc(config.servidor)}" />
          </label>
          <button class="botao" type="button" id="b-procurar-servidor">Procurar servidor na rede</button>
          <p class="nota" id="s-modo"></p>
          <div id="campos-chave">
            <label>Chave do app
              <input name="appKey" autocomplete="off" value="${esc(config.appKey)}" />
            </label>
          </div>
          <div id="campos-usuario" hidden>
            <p class="nota" id="s-conectado"></p>
            <label>Usuário<input name="usuario" autocomplete="username" autocapitalize="none" value="${esc(config.usuario)}" /></label>
            <label>Senha<input name="senha" type="password" autocomplete="current-password" /></label>
          </div>
          <button class="botao botao-primario" type="submit">Salvar e conectar</button>
          <button class="botao" type="button" id="b-sair" hidden>Sair deste aparelho</button>
        </form>
      </details>
    </section>

    <section class="cartao painel-conexao" aria-labelledby="t-conexao">
      <div class="cartao-cabecalho">
        <h2 class="cartao-titulo" id="t-conexao">Conexão</h2>
        <div class="cabecalho-acoes">
          <select class="seletor-periodo" id="s-periodo" aria-label="Período do gráfico">
            ${(Object.keys(PERIODOS) as Periodo[]).map((p) => `<option value="${p}" ${p === periodoGrafico() ? 'selected' : ''}>${NOME_PERIODO[p]}</option>`).join('')}
          </select>
          <button class="botao-icone botao-config-grafico" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Configurar gráfico" title="Configurar gráfico">${ICONE.config}</button>
          <div class="menu-grafico" hidden>
            <div class="alternador alternador-icones" role="group" aria-label="Tipo de gráfico">
              <button type="button" data-tipo-grafico="linha" aria-label="Linha" title="Linha">${ICONE.grafLinha}</button>
              <button type="button" data-tipo-grafico="barras" aria-label="Barras" title="Barras">${ICONE.grafBarras}</button>
              <button type="button" data-tipo-grafico="blocos" aria-label="Blocos" title="Blocos">${ICONE.grafBlocos}</button>
            </div>
            <label class="ping-intervalo">Ping do servidor a cada
              <select id="s-intervalo-ping">
                ${OPCOES_PING_SEG.map((s) => `<option value="${s}" ${s === config.intervaloPingSeg ? 'selected' : ''}>${s} s</option>`).join('')}
              </select>
            </label>
            <label class="ping-intervalo">Ping da internet a cada
              <select id="s-intervalo-internet">
                ${OPCOES_PING_SEG.map((s) => `<option value="${s}" ${s === config.intervaloInternetSeg ? 'selected' : ''}>${s} s</option>`).join('')}
              </select>
            </label>
          </div>
        </div>
      </div>
      <div id="painel-conexao"></div>
    </section>
    </div>


`;

  // Log de sincronização: envios e recebimentos com os bytes transferidos
  const pintarLog = () => {
    const hoje = new Date().toDateString();
    const deHoje = historicoSync.filter((e) => new Date(e.t).toDateString() === hoje);
    const soma = (tipo: string) => deHoje.filter((e) => e.tipo === tipo).reduce((a, e) => a + e.bytes, 0);
    $('#s-log-resumo', tela).textContent = deHoje.length ? `hoje ↓ ${fmtBytes(soma('recebido'))} · ↑ ${fmtBytes(soma('enviado'))}` : '';
    $('#s-log', tela).innerHTML = historicoSync.length
      ? historicoSync
          .map(
            (e) => `<li class="log-${e.tipo}"><span class="log-seta" aria-hidden="true">${e.tipo === 'enviado' ? '↑' : '↓'}</span>
              <span class="log-txt">${
                e.tipo === 'enviado'
                  ? `Enviou ${e.ops ?? 0} ${e.ops === 1 ? 'alteração' : 'alterações'}${e.recusadas ? ` (${e.recusadas} recusada${e.recusadas > 1 ? 's' : ''})` : ''}`
                  : 'Recebeu dados do servidor'
              }<small>${esc(fmtData.format(new Date(e.t)))}</small></span><b>${fmtBytes(e.bytes)}</b></li>`
          )
          .join('')
      : '<li class="log-vazio">Nenhuma sincronização registrada ainda.</li>';
  };
  pintarLog();
  const pararLog = aoMudarHistoricoSync(pintarLog);
  signal.addEventListener('abort', () => pararLog());

  enquantoAberta(signal, aoIndicadores, () => {
    const { texto } = estadoSync();
    const s = ultimoStatus;
    $('.cartao-estado .ind-sync', tela).dataset.estado = estadoSync().estado;
    $('#s-titulo', tela).textContent = texto;
    $('#s-sub', tela).textContent = !config.completa ? 'Configure um servidor abaixo para sincronizar.' : config.servidor;
    $('#s-ultima', tela).textContent = s?.lastSyncedAt ? fmtData.format(s.lastSyncedAt) : 'Nunca';
    $('#s-pend', tela).textContent = qtdPendentes ? `${qtdPendentes} ${qtdPendentes === 1 ? 'alteração' : 'alterações'}` : 'Nada';
    const erro = s?.dataFlowStatus.downloadError ?? s?.dataFlowStatus.uploadError;
    $('#s-erro', tela).textContent = erro ? erro.message : 'Nenhum';
  });

  // "Permitir" pede a localização para o Wi-Fi; "Ampliado ✕" volta ao período inteiro
  const painelCx = $('#painel-conexao', tela);
  painelCx.addEventListener('click', async (e) => {
    const alvo = e.target as HTMLElement;
    if (alvo.closest('[data-acao="zoom-reset"]')) {
      definirZoomGrafico(null);
      pintarIndicadores();
    } else if (alvo.closest('[data-acao="permitir-wifi"]')) {
      await permitirLocalizacaoWifi();
      pintarIndicadores();
    }
  });
  ativarZoomGrafico(painelCx, signal);
  $<HTMLSelectElement>('#s-periodo', tela).addEventListener('change', (e) => {
    gravarLocal('periodoGrafico', (e.target as HTMLSelectElement).value);
    definirZoomGrafico(null);
    pintarIndicadores();
  });
  // Engrenagem: tipo de gráfico (linha, barras, blocos) e intervalo do ping
  const botaoCfg = $<HTMLButtonElement>('.botao-config-grafico', tela);
  const menuCfg = $('.menu-grafico', tela);
  const pintarCfg = () =>
    menuCfg.querySelectorAll<HTMLButtonElement>('[data-tipo-grafico]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tipoGrafico === tipoGrafico())));
  botaoCfg.addEventListener('click', (e) => {
    e.stopPropagation();
    menuCfg.hidden = !menuCfg.hidden;
    botaoCfg.setAttribute('aria-expanded', String(!menuCfg.hidden));
    pintarCfg();
  });
  menuCfg.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tipo-grafico]');
    if (!b) return;
    gravarLocal('tipoGrafico', b.dataset.tipoGrafico!);
    pintarCfg();
    pintarIndicadores();
  });
  const fecharCfg = () => {
    menuCfg.hidden = true;
    botaoCfg.setAttribute('aria-expanded', 'false');
  };
  document.addEventListener('click', fecharCfg);
  signal.addEventListener('abort', () => document.removeEventListener('click', fecharCfg));
  pintarIndicadores();

  $<HTMLSelectElement>('#s-intervalo-ping', tela).addEventListener('change', (e) => {
    config.intervaloPingSeg = Number((e.target as HTMLSelectElement).value);
    reiniciarPing();
    toast(`Ping do servidor a cada ${config.intervaloPingSeg} s`);
    pintarIndicadores();
  });
  $<HTMLSelectElement>('#s-intervalo-internet', tela).addEventListener('change', (e) => {
    config.intervaloInternetSeg = Number((e.target as HTMLSelectElement).value);
    reagendarRede();
    toast(`Ping da internet a cada ${config.intervaloInternetSeg} s`);
  });
  // Procurar servidor: varre a rede local e mostra o progresso no próprio botão
  const botaoProcurar = $<HTMLButtonElement>('#b-procurar-servidor', tela);
  const pintarProcurar = () => {
    const p = progressoDescoberta;
    botaoProcurar.disabled = Boolean(p);
    botaoProcurar.textContent = p ? `Procurando… ${Math.round((p.feitos * 100) / Math.max(p.total, 1))}%` : 'Procurar servidor na rede';
  };
  definirAoProgressoDescoberta(pintarProcurar);
  signal.addEventListener('abort', () => definirAoProgressoDescoberta(() => {}));
  pintarProcurar();
  botaoProcurar.addEventListener('click', () => descobrirServidor(true));
  // Modo do servidor: chave do app (rede local) ou usuário e senha (nuvem). Perguntado ao servidor.
  const form = $<HTMLFormElement>('#form-config', tela);
  const campoServidor = form.elements.namedItem('servidor') as HTMLInputElement;
  let modo: 'chave' | 'usuario' = config.renovacao ? 'usuario' : 'chave';
  const pintarModo = () => {
    $('#campos-chave', tela).hidden = modo !== 'chave';
    $('#campos-usuario', tela).hidden = modo !== 'usuario';
    $('#s-modo', tela).textContent = modo === 'usuario' ? 'Este servidor pede usuário e senha.' : '';
    $('#s-conectado', tela).textContent = config.renovacao ? `Conectado como ${config.usuario}. Para trocar, entre com outro usuário.` : '';
    $<HTMLButtonElement>('#b-sair', tela).hidden = !config.renovacao;
  };
  const detectarModo = async () => {
    const url = campoServidor.value.trim();
    if (!url) return;
    const m = await modoAutenticacao(url);
    if (m && !signal.aborted) {
      modo = m;
      pintarModo();
    }
  };
  pintarModo();
  detectarModo();
  campoServidor.addEventListener('change', detectarModo);
  $('#b-sair', tela).addEventListener('click', async () => {
    config.sair();
    await conectar();
    atualizarPendentes();
    pintarModo();
    toast('Saiu deste aparelho. Os dados locais continuam aqui.');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const servidor = String(f.get('servidor'));
    if (modo === 'usuario') {
      const usuario = String(f.get('usuario') ?? '').trim();
      const senha = String(f.get('senha') ?? '');
      if (!usuario || (!senha && !config.renovacao)) return toast('Informe usuário e senha', 'erro');
      config.definirServidor(servidor);
      if (senha) {
        try {
          await entrar(usuario, senha);
        } catch (err) {
          return toast(`Não entrou: ${(err as Error).message}`, 'erro');
        }
        (form.elements.namedItem('senha') as HTMLInputElement).value = '';
      }
    } else {
      if (!String(f.get('appKey') ?? '').trim()) return toast('Informe a chave do app', 'erro');
      config.salvar(servidor, String(f.get('appKey')));
    }
    config.pausada = false;
    pintarModo();
    await conectar();
    atualizarPendentes();
    toast('Configuração salva. Conectando…');
    reiniciarPing();
  });
};

/** Grava no servidor os eventos do log de sincronização que ainda não foram (em lotes de 200). */
let enviandoHistorico = false;
export async function enviarHistoricoSync() {
  if (enviandoHistorico || !config.completa || !conexao.online) return;
  const lote = pendentesServidor().slice(0, 200);
  if (!lote.length) return;
  enviandoHistorico = true;
  try {
    await postarApi('/api/sincronizacoes', {
      eventos: lote.map(({ id, t, tipo, bytes, ops, recusadas }) => ({ id, t, tipo, bytes, ops: ops ?? null, recusadas: recusadas ?? null }))
    });
    marcarNoServidor(lote.map((e) => e.id));
  } catch {
    /* servidor fora ou versão antiga da API: tenta de novo depois */
  } finally {
    enviandoHistorico = false;
  }
}
