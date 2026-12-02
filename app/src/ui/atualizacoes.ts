import {
  VERSAO,
  PAGINA_APK,
  estado as atualizacao,
  aoMudarAtualizacao,
  verificarAtualizacao,
  baixarAgora,
  aplicarAgora,
  reagendarVerificacao,
  instaladorDisponivel,
  baixarApkAgora,
  instalarApk,
  limparHistoricoAplicadas,
  OPCOES_INTERVALO_MIN,
  type InfoVersao
} from '../atualizacao';
import { config } from '../config';
import { esc, fmtData, data, tamanho, duracao, ROTULO_VERSAO, $, toast, definirTopo, enquantoAberta, type Tela } from './base';

/** Abre a instalação do APK; na primeira vez, explica a permissão que o Android pede. */
export async function instalarComAviso() {
  try {
    const r = await instalarApk();
    if (r === 'permissao') {
      toast('Permita que o Auto Sync instale apps e depois toque em Instalar agora de novo');
    }
  } catch (err) {
    toast(`Não foi possível abrir a instalação: ${(err as Error)?.message ?? err}`, 'erro');
  }
}

export const TEXTO_STATUS: Record<string, string> = {
  indisponivel: 'Só no app instalado',
  verificando: 'Verificando…',
  disponivel: 'Versão nova disponível',
  baixando: 'Baixando…',
  pronta: 'Baixada e conferida, pronta para uso',
  exige_apk: 'Esta versão precisa de APK novo',
  baixando_apk: 'Baixando o APK…',
  apk_pronto: 'APK baixado e conferido: toque em Instalar agora',
  atualizado: 'Você está na versão mais recente',
  offline: 'Sem internet',
  erro: 'Falha na verificação'
};

export const telaAtualizacoes: Tela = (signal) => {
  definirTopo('Atualizações', { aba: 'atualizacoes' });
  const tela = $('#tela');
  tela.innerHTML = `
    <section class="cartao">
      <p class="rotulo">Versão instalada</p>
      <p class="versao-grande">${esc(ROTULO_VERSAO)}</p>
      <p class="estado-sub" id="a-status"></p>
      <div id="a-novidade"></div>
      <div class="progresso" id="a-progresso" hidden>
        <div class="barra" role="progressbar" aria-label="Progresso do download" aria-valuemin="0" aria-valuemax="100"><span></span></div>
        <p class="progresso-info"><span id="a-bytes"></span><span id="a-tempo"></span></p>
      </div>
      <div class="acoes acoes-cartao">
        <button class="botao botao-secundario" type="button" id="a-verificar">Verificar agora</button>
        <button class="botao botao-primario" type="button" id="a-baixar" hidden>Baixar agora</button>
        <button class="botao botao-primario" type="button" id="a-aplicar" hidden>Atualizar agora</button>
        <button class="botao botao-primario" type="button" id="a-baixar-apk" hidden>Baixar APK</button>
        <button class="botao botao-primario" type="button" id="a-instalar-apk" hidden>Instalar agora</button>
        <a class="botao botao-primario" id="a-apk" href="${PAGINA_APK}" target="_blank" rel="noopener" hidden>Baixar APK no navegador</a>
      </div>
      <p class="nota" id="a-ultima"></p>
    </section>

    <label class="opcao">
      <input type="checkbox" id="a-wifi" ${config.atualizarSoWifi ? 'checked' : ''} />
      <span>Baixar atualizações só no Wi-Fi</span>
    </label>

    <label class="opcao opcao-select">
      <span>Verificar atualizações</span>
      <select id="a-intervalo">
        ${OPCOES_INTERVALO_MIN.map((m) => `<option value="${m}" ${m === config.intervaloAtualizacaoMin ? 'selected' : ''}>${m ? `A cada ${m} min` : 'Só ao abrir'}</option>`).join('')}
      </select>
    </label>

    <h2 class="secao">Atualizações aplicadas neste aparelho</h2>
    <ul class="registros" id="a-aplicadas"></ul>
    <button class="botao botao-secundario botao-limpar" type="button" id="a-limpar">Limpar histórico</button>

    <h2 class="secao">Versões publicadas</h2>
    <ul class="registros" id="a-historico"></ul>`;

  const notas = (v: InfoVersao) =>
    v.notas?.length ? `<ul class="notas">${v.notas.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';

  // Listas mostram só as 3 mais recentes; "Ver mais" expande
  const expandidas = new Set<string>();
  const recentes = <T,>(lista: T[], nome: string) => (expandidas.has(nome) ? lista : lista.slice(0, 3));
  const verMais = (total: number, nome: string) =>
    total > 3 ? `<li class="ver-mais"><button type="button" data-expandir="${nome}">${expandidas.has(nome) ? 'Ver menos' : `Ver mais (${total - 3})`}</button></li>` : '';
  tela.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-expandir]');
    if (!b) return;
    const nome = b.dataset.expandir!;
    if (expandidas.has(nome)) expandidas.delete(nome);
    else expandidas.add(nome);
    pintar();
  });

  const pintar = () => {
    const a = atualizacao;
    const d = a.disponivel;
    const nova = d && Number(d.version) > Number(VERSAO) ? d : null;
    $('#a-status', tela).textContent = TEXTO_STATUS[a.status] + (a.status === 'erro' && a.erro ? `: ${a.erro}` : '');
    $('#a-novidade', tela).innerHTML = nova
      ? `<div class="novidade"><p><b>v${esc(nova.version)}</b> · ${tamanho(nova.exige_apk && nova.apk_tamanho ? nova.apk_tamanho : nova.tamanho)} para baixar${nova.exige_apk ? ' (APK)' : ''}${nova.data ? ` · publicada em ${esc(data(nova.data))}` : ''}</p>${notas(nova)}</div>`
      : '';

    const prog = $('#a-progresso', tela);
    const baixando = a.status === 'baixando' || a.status === 'baixando_apk';
    prog.hidden = !baixando;
    if (baixando) {
      const pct = a.progresso ?? 0;
      const barra = $('.barra', prog);
      barra.setAttribute('aria-valuenow', String(pct));
      $<HTMLElement>('.barra span', prog).style.width = `${pct}%`;
      const total = a.status === 'baixando_apk' ? nova?.apk_tamanho : nova?.tamanho;
      $('#a-bytes', tela).textContent = total ? `${tamanho((total * pct) / 100)} de ${tamanho(total)} (${pct}%)` : `${pct}%`;
      const decorrido = a.inicioDownload ? Date.now() - a.inicioDownload : 0;
      const restante = pct > 3 ? (decorrido * (100 - pct)) / pct : null;
      $('#a-tempo', tela).textContent = `${duracao(decorrido)} decorridos${restante != null ? ` · faltam ~${duracao(restante)}` : ''}`;
    }

    $<HTMLButtonElement>('#a-verificar', tela).disabled = ['verificando', 'baixando', 'baixando_apk', 'indisponivel'].includes(a.status);
    $<HTMLButtonElement>('#a-baixar', tela).hidden = a.status !== 'disponivel';
    $<HTMLButtonElement>('#a-aplicar', tela).hidden = a.status !== 'pronta';
    const comInstalador = instaladorDisponivel();
    $<HTMLButtonElement>('#a-baixar-apk', tela).hidden = !(a.status === 'exige_apk' && comInstalador);
    $<HTMLButtonElement>('#a-instalar-apk', tela).hidden = a.status !== 'apk_pronto';
    $<HTMLAnchorElement>('#a-apk', tela).hidden = !(a.status === 'exige_apk' && !comInstalador);
    const origem =
      a.fonte === 'github' ? ' · pela internet (GitHub)' : a.fonte === 'local' ? ' · sem internet, pelo servidor local' : '';
    $('#a-ultima', tela).textContent = a.ultimaVerificacao ? `Última verificação: ${fmtData.format(new Date(a.ultimaVerificacao))}${origem}` : '';

    $('#a-aplicadas', tela).innerHTML = a.aplicadas.length
      ? recentes(a.aplicadas, 'aplicadas')
          .map(
            (r) => `<li><p><b>v${esc(r.de)} → v${esc(r.para)}</b><span>${esc(data(r.aplicadaEm))}</span></p>
              <small>${tamanho(r.tamanho)} · download em ${duracao(r.duracaoDownloadMs)}${r.baixadaDe === 'local' ? ' pelo servidor local' : r.baixadaDe === 'github' ? ' pela internet' : ''}${r.duracaoAplicacaoMs != null ? ` · aplicação em ${duracao(r.duracaoAplicacaoMs)}` : ''}</small></li>`
          )
          .join('') + verMais(a.aplicadas.length, 'aplicadas')
      : `<li class="vazio">Nenhuma ainda</li>`;

    $('#a-historico', tela).innerHTML = a.historico.length
      ? recentes(a.historico, 'historico')
          .map(
            (v) => `<li class="${v.version === VERSAO ? 'atual' : ''}"><p><b>v${esc(v.version)}</b>${v.version === VERSAO ? '<em>instalada</em>' : ''}<span>${esc(data(v.data))}</span></p>
              <small>${tamanho(v.tamanho)}${v.exige_apk ? ' · exige APK' : ''}</small>${notas(v)}</li>`
          )
          .join('') + verMais(a.historico.length, 'historico')
      : `<li class="vazio">${atualizacao.status === 'indisponivel' ? 'Só no app instalado' : 'Nenhuma carregada'}</li>`;
  };

  enquantoAberta(signal, aoMudarAtualizacao, pintar);
  // Atualiza o tempo decorrido a cada segundo durante o download
  const relogio = setInterval(() => atualizacao.status === 'baixando' && pintar(), 1000);
  signal.addEventListener('abort', () => clearInterval(relogio));

  $('#a-verificar', tela).addEventListener('click', () => verificarAtualizacao());
  $('#a-baixar', tela).addEventListener('click', () => baixarAgora());
  $('#a-aplicar', tela).addEventListener('click', () => aplicarAgora());
  $('#a-baixar-apk', tela).addEventListener('click', () => baixarApkAgora());
  $('#a-instalar-apk', tela).addEventListener('click', instalarComAviso);
  $('#a-limpar', tela).addEventListener('click', () => {
    if (!atualizacao.aplicadas.length) return toast('O histórico já está vazio');
    if (!confirm('Apagar a lista de atualizações aplicadas neste aparelho? Não dá para desfazer.')) return;
    limparHistoricoAplicadas();
    toast('Histórico de atualizações apagado');
  });
  $<HTMLSelectElement>('#a-intervalo', tela).addEventListener('change', (e) => {
    config.intervaloAtualizacaoMin = Number((e.target as HTMLSelectElement).value);
    reagendarVerificacao();
    toast(config.intervaloAtualizacaoMin ? `Verificação a cada ${config.intervaloAtualizacaoMin} min` : 'Verificação só ao abrir o app');
  });
  $<HTMLInputElement>('#a-wifi', tela).addEventListener('change', (e) => {
    config.atualizarSoWifi = (e.target as HTMLInputElement).checked;
    if (!config.atualizarSoWifi && atualizacao.status === 'disponivel') baixarAgora();
  });
};
