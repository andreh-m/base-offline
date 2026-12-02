/**
 * Módulo Servidor (Sincronização): estado da sincronização, última vez, fila de envio, erro,
 * configuração do servidor (chave do app ou usuário e senha) e busca do servidor na rede.
 */
import { conectar, entrar, modoAutenticacao } from '../../db/database';
import { config } from '../../config';
import { esc, fmtData, $, toast, ICONE, enquantoAberta, aoIndicadores } from '../base';
import {
  ultimoStatus,
  qtdPendentes,
  estadoSync,
  progressoDescoberta,
  definirAoProgressoDescoberta,
  descobrirServidor,
  reiniciarPing,
  atualizarPendentes
} from '../conexao';

export function moduloServidor(tela: HTMLElement, signal: AbortSignal) {
  tela.insertAdjacentHTML('beforeend', `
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
  </section>`);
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
}
