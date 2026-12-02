/**
 * Monitor (Sincronização): uma tela só com o gráfico em tempo real (pings e tráfego), o tráfego
 * por categoria, o histórico de envios e recebimentos e o total por dia, todos no mesmo período.
 *
 * O período é escolhido uma vez, no topo: botões (m h d s M = minuto, hora, dia, semana, mês),
 * datas de/até (até 31 dias atrás) ou pinça/roda no gráfico. Tudo vem do zoom do gráfico
 * (ui/conexao.ts › janelaSelecionada) e cada módulo escuta EVENTO_PERIODO.
 */
import { gravarLocal } from '../../config';
import { $, ICONE } from '../base';
import { PERIODOS, type Periodo, periodoGrafico, definirZoomGrafico, NOME_PERIODO, pintarIndicadores, janelaSelecionada, EVENTO_PERIODO, ZOOM_MAX } from '../conexao';
import { moduloConexao } from './conexao';
import { moduloTrafego } from './trafego';

/** Valor de <input type="datetime-local"> no fuso do aparelho. */
const paraCampo = (t: number) => {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60e3);
  return d.toISOString().slice(0, 16);
};

export function moduloMonitor(tela: HTMLElement, signal: AbortSignal) {
  tela.insertAdjacentHTML(
    'beforeend',
    `<section class="cartao barra-periodo" aria-label="Período">
      <div class="barra-periodo-linha">
        <div class="alternador alternador-periodo" id="s-periodo" role="group" aria-label="Período">
          ${(Object.keys(PERIODOS) as Periodo[])
            .map((p) => `<button type="button" data-periodo="${p}" aria-label="${NOME_PERIODO[p]}" title="${NOME_PERIODO[p]}">${PERIODOS[p].rotulo}</button>`)
            .join('')}
          <button type="button" data-periodo="datas" aria-label="Escolher datas" title="Escolher datas">${ICONE.calendario}</button>
        </div>
        <span class="periodo-nome" id="p-nome"></span>
      </div>
      <form class="periodo-datas" id="p-datas" hidden>
        <label>De <input type="datetime-local" id="p-de" required></label>
        <label>Até <input type="datetime-local" id="p-ate" required></label>
        <button class="botao botao-primario" type="submit">Aplicar</button>
      </form>
    </section>`
  );
  const seletor = $('#s-periodo', tela);
  const form = $<HTMLFormElement>('#p-datas', tela);
  const de = $<HTMLInputElement>('#p-de', tela);
  const ate = $<HTMLInputElement>('#p-ate', tela);

  const pintar = () => {
    const j = janelaSelecionada();
    const ativo = j.zoom ? 'datas' : periodoGrafico();
    seletor.querySelectorAll<HTMLButtonElement>('[data-periodo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.periodo === ativo)));
    $('#p-nome', tela).textContent = j.nome;
  };

  seletor.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-periodo]');
    if (!b) return;
    if (b.dataset.periodo === 'datas') {
      form.hidden = !form.hidden;
      if (!form.hidden) {
        const j = janelaSelecionada();
        const agora = Date.now();
        de.min = ate.min = paraCampo(agora - ZOOM_MAX);
        de.max = ate.max = paraCampo(agora);
        de.value = paraCampo(j.inicio);
        ate.value = paraCampo(j.fim);
        de.focus();
      }
      return;
    }
    form.hidden = true;
    gravarLocal('periodoGrafico', b.dataset.periodo!);
    definirZoomGrafico(null);
    pintarIndicadores();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const agora = Date.now();
    const inicio = Math.max(new Date(de.value).getTime(), agora - ZOOM_MAX);
    const fim = Math.min(new Date(ate.value).getTime(), agora);
    if (!(fim > inicio)) {
      ate.setCustomValidity('O fim precisa ser depois do início');
      ate.reportValidity();
      return;
    }
    ate.setCustomValidity('');
    form.hidden = true;
    definirZoomGrafico({ inicio, fim });
    pintarIndicadores();
  });
  ate.addEventListener('input', () => ate.setCustomValidity(''));

  document.addEventListener(EVENTO_PERIODO, pintar);
  signal.addEventListener('abort', () => document.removeEventListener(EVENTO_PERIODO, pintar));
  pintar();

  moduloConexao(tela, signal);
  moduloTrafego(tela, signal);
}
