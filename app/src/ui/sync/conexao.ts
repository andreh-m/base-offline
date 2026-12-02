/**
 * Módulo Conexão (Sincronização): gráfico de ping (servidor e internet) e de dados trafegados,
 * com período em botões, zoom, tipo de gráfico e intervalos dos pings.
 */
import { config, gravarLocal } from '../../config';
import { permitirLocalizacaoWifi } from '../../rede';
import { $, toast, ICONE } from '../base';
import {
  OPCOES_PING_SEG,
  reagendarRede,
  PERIODOS,
  type Periodo,
  periodoGrafico,
  tipoGrafico,
  definirZoomGrafico,
  NOME_PERIODO,
  ativarZoomGrafico,
  reiniciarPing,
  pintarIndicadores
} from '../conexao';

export function moduloConexao(tela: HTMLElement, signal: AbortSignal) {
  tela.insertAdjacentHTML('beforeend', `
  <section class="cartao painel-conexao" aria-labelledby="t-conexao">
    <div class="cartao-cabecalho">
      <h2 class="cartao-titulo" id="t-conexao">Conexão</h2>
      <div class="cabecalho-acoes">
        <div class="alternador alternador-periodo" id="s-periodo" role="group" aria-label="Período do gráfico">
          ${(Object.keys(PERIODOS) as Periodo[])
            .map((p) => `<button type="button" data-periodo="${p}" aria-pressed="${p === periodoGrafico()}" aria-label="${NOME_PERIODO[p]}" title="${NOME_PERIODO[p]}">${PERIODOS[p].rotulo}</button>`)
            .join('')}
        </div>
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
  </section>`);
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
  const seletorPeriodo = $('#s-periodo', tela);
  seletorPeriodo.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-periodo]');
    if (!b) return;
    gravarLocal('periodoGrafico', b.dataset.periodo!);
    seletorPeriodo.querySelectorAll<HTMLButtonElement>('[data-periodo]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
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
}
