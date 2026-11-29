import type { SyncStatus } from '@powersync/web';
import { db, conectar, aoRejeitar } from './db/database';
import { config } from './config';
import { VERSAO, estado as atualizacao, aoMudarAtualizacao, verificarAtualizacao, aplicarAgora } from './atualizacao';
import * as repo from './repo';
import type { Movimentacao } from './db/schema';

// ── utilidades ─────────────────────────────────────────────────────────
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const fmtQtd = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const fmtData = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const data = (s?: string | null) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? s : fmtData.format(d);
};
const numero = (s: string) => Number(s.replace(',', '.'));

const $ = <T extends HTMLElement = HTMLElement>(sel: string, raiz: ParentNode = document) => raiz.querySelector(sel) as T;

function toast(msg: string, tipo: 'ok' | 'erro' = 'ok') {
  const el = document.createElement('div');
  el.className = `toast toast-${tipo}`;
  el.setAttribute('role', 'status');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4000);
}

// ── estrutura ──────────────────────────────────────────────────────────
function montarEstrutura() {
  $('#app').innerHTML = `
    <header class="topo">
      <a class="voltar" href="#/" aria-label="Voltar" hidden>‹</a>
      <h1 class="titulo">Estoque</h1>
      <a class="status" href="#/config" aria-live="polite"><span class="ponto"></span><span class="status-texto"></span></a>
    </header>
    <main id="tela"></main>
    <div id="toasts" class="toasts"></div>`;
}

function definirTopo(titulo: string, voltar: boolean) {
  $('.titulo').textContent = titulo;
  $<HTMLAnchorElement>('.voltar').hidden = !voltar;
}

// ── status de sincronização ────────────────────────────────────────────
let ultimoStatus: SyncStatus | null = null;
let qtdPendentes = 0;

function textoStatus(): { texto: string; estado: string } {
  if (!config.completa) return { texto: 'Só neste aparelho', estado: 'local' };
  const s = ultimoStatus;
  const pend = qtdPendentes ? `, ${qtdPendentes} pendente${qtdPendentes > 1 ? 's' : ''}` : '';
  if (!s?.connected) return { texto: `Offline${pend}`, estado: 'offline' };
  if (s.dataFlowStatus.uploading || s.dataFlowStatus.downloading || qtdPendentes) {
    return { texto: `Sincronizando${pend}`, estado: 'ativo' };
  }
  return { texto: 'Sincronizado', estado: 'ok' };
}

async function atualizarStatus() {
  try {
    qtdPendentes = await repo.pendentes();
  } catch {
    /* banco ainda iniciando */
  }
  const { texto, estado } = textoStatus();
  const el = $('.status');
  el.dataset.estado = estado;
  $('.status-texto').textContent = texto;
  document.dispatchEvent(new CustomEvent('status-atualizado'));
}

// ── telas ──────────────────────────────────────────────────────────────
type Tela = (signal: AbortSignal, ...args: string[]) => void;

const telaLista: Tela = (signal) => {
  definirTopo(`Meu Estoque (v${VERSAO})`, false);
  const tela = $('#tela');
  tela.innerHTML = `
    <div class="aviso-atualizacao" hidden></div>
    <ul class="lista" aria-label="Produtos"></ul>
    <div class="barra-acao"><a class="botao botao-primario" href="#/novo">Novo produto</a></div>`;

  const aviso = $('.aviso-atualizacao', tela);
  const mostrarAviso = () => {
    const pronta = atualizacao.status === 'pronta';
    aviso.hidden = !pronta;
    if (pronta) {
      aviso.innerHTML = `<span>Nova versão (v${esc(atualizacao.disponivel)}) pronta para uso.</span><button class="botao botao-primario" type="button">Atualizar agora</button>`;
      $('button', aviso).addEventListener('click', aplicarAgora);
    }
  };
  mostrarAviso();
  const cancelarAviso = aoMudarAtualizacao(mostrarAviso);
  signal.addEventListener('abort', () => cancelarAviso());

  repo.observarProdutos((produtos) => {
    const ul = $('.lista', tela);
    if (produtos.length === 0) {
      ul.innerHTML = `<li class="vazio">Nenhum produto ainda. Cadastre o primeiro para começar a registrar entradas e saídas.</li>`;
      return;
    }
    ul.innerHTML = produtos
      .map(
        (p) => `
        <li><a class="linha" href="#/produto/${esc(p.id)}">
          <span class="linha-nome">${esc(p.nome)}${p.sku ? `<small>${esc(p.sku)}</small>` : ''}</span>
          <span class="saldo ${p.saldo < 0 ? 'negativo' : ''}">${fmtQtd.format(p.saldo)}<small>${esc(p.unidade)}</small></span>
        </a></li>`
      )
      .join('');
  }, signal);
};

const telaNovo: Tela = () => {
  definirTopo('Novo produto', true);
  $('#tela').innerHTML = `
    <form class="formulario" id="form-novo">
      <label>Nome<input name="nome" required autocomplete="off" /></label>
      <label>Código (SKU)<input name="sku" autocomplete="off" /></label>
      <label>Unidade<input name="unidade" value="un" autocomplete="off" /></label>
      <button class="botao botao-primario" type="submit">Cadastrar produto</button>
    </form>`;
  $<HTMLFormElement>('#form-novo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    const id = await repo.criarProduto({
      nome: String(f.get('nome')).trim(),
      sku: String(f.get('sku')).trim(),
      unidade: String(f.get('unidade')).trim()
    });
    toast('Produto cadastrado');
    location.replace(`#/produto/${id}`);
  });
};

const telaProduto: Tela = (signal, id) => {
  definirTopo('Produto', true);
  const tela = $('#tela');
  tela.innerHTML = `
    <section class="cabecalho-produto">
      <h2 class="produto-nome"></h2>
      <p class="saldo-grande"><span class="saldo-valor"></span><span class="saldo-unidade"></span></p>
    </section>

    <form class="movimento" id="form-mov">
      <label class="campo-qtd">Quantidade
        <input name="qtd" inputmode="decimal" required autocomplete="off" placeholder="0" />
      </label>
      <label>Observação<input name="obs" autocomplete="off" /></label>
      <div class="botoes-mov">
        <button class="botao botao-entrada" type="submit" value="entrada">Registrar entrada</button>
        <button class="botao botao-saida" type="submit" value="saida">Registrar saída</button>
      </div>
    </form>

    <h3 class="secao">Histórico</h3>
    <ul class="historico"></ul>

    <details class="editar">
      <summary>Editar cadastro</summary>
      <form class="formulario" id="form-edit">
        <label>Nome<input name="nome" required autocomplete="off" /></label>
        <label>Código (SKU)<input name="sku" autocomplete="off" /></label>
        <label>Unidade<input name="unidade" autocomplete="off" /></label>
        <button class="botao botao-primario" type="submit">Salvar alterações</button>
        <button class="botao botao-perigo" type="button" id="excluir">Excluir produto</button>
      </form>
    </details>`;

  let produto: repo.ProdutoComSaldo | null = null;
  let formPreenchido = false;

  repo.observarProduto(id, (p) => {
    if (!p || p.excluido_em) {
      tela.innerHTML = `<p class="vazio">Este produto foi excluído ou ainda não chegou neste aparelho.</p>`;
      return;
    }
    produto = p;
    $('.produto-nome', tela).textContent = p.nome ?? '';
    $('.saldo-valor', tela).textContent = fmtQtd.format(p.saldo);
    $('.saldo-valor', tela).classList.toggle('negativo', p.saldo < 0);
    $('.saldo-unidade', tela).textContent = p.unidade ?? '';
    // Preenche o formulário só uma vez para não apagar o que a pessoa está digitando
    const form = $<HTMLFormElement>('#form-edit', tela);
    if (!formPreenchido && form) {
      (form.elements.namedItem('nome') as HTMLInputElement).value = p.nome ?? '';
      (form.elements.namedItem('sku') as HTMLInputElement).value = p.sku ?? '';
      (form.elements.namedItem('unidade') as HTMLInputElement).value = p.unidade ?? '';
      formPreenchido = true;
    }
  }, signal);

  repo.observarMovimentos(id, (movs: Movimentacao[]) => {
    const ul = $('.historico', tela);
    if (!ul) return;
    ul.innerHTML = movs.length
      ? movs
          .map(
            (m) => `
          <li class="mov">
            <span class="mov-qtd ${(m.quantidade ?? 0) < 0 ? 'negativo' : 'positivo'}">${(m.quantidade ?? 0) > 0 ? '+' : ''}${fmtQtd.format(m.quantidade ?? 0)}</span>
            <span class="mov-info">${esc(data(m.criado_em))}${m.observacao ? `<small>${esc(m.observacao)}</small>` : ''}</span>
            ${m.recebido_em || !config.completa ? '' : '<span class="mov-pendente" title="Ainda não enviado ao servidor">não enviado</span>'}
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum movimento registrado.</li>`;
  }, signal);

  $<HTMLFormElement>('#form-mov', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const tipo = ((e as SubmitEvent).submitter as HTMLButtonElement)?.value as 'entrada' | 'saida';
    const qtd = numero((form.elements.namedItem('qtd') as HTMLInputElement).value);
    if (!Number.isFinite(qtd) || qtd <= 0) return toast('Informe uma quantidade maior que zero', 'erro');
    const obs = (form.elements.namedItem('obs') as HTMLInputElement).value.trim();
    await repo.registrarMovimento(id, tipo, qtd, obs);
    form.reset();
    toast(tipo === 'entrada' ? 'Entrada registrada' : 'Saída registrada');
  });

  $<HTMLFormElement>('#form-edit', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!produto) return;
    const f = new FormData(e.target as HTMLFormElement);
    const mudou = await repo.atualizarProduto(produto, {
      nome: String(f.get('nome')).trim(),
      sku: String(f.get('sku')).trim() || null,
      unidade: String(f.get('unidade')).trim() || 'un'
    });
    toast(mudou ? 'Alterações salvas' : 'Nada para salvar');
  });

  $('#excluir', tela).addEventListener('click', async () => {
    if (!confirm('Excluir este produto? O histórico de movimentos é mantido no servidor.')) return;
    await repo.excluirProduto(id);
    toast('Produto excluído');
    location.replace('#/');
  });
};

const TEXTO_STATUS: Record<string, string> = {
  indisponivel: 'Disponível só no app instalado',
  verificando: 'Verificando…',
  baixando: 'Baixando versão nova…',
  pronta: 'Versão nova pronta para uso',
  atualizado: 'Em dia',
  offline: 'Sem internet; nova verificação quando houver conexão',
  erro: 'Falha na verificação'
};

const telaConfig: Tela = (signal) => {
  definirTopo('Status', true);
  const tela = $('#tela');
  tela.innerHTML = `
    <h2 class="secao">Atualizações do app</h2>
    <dl class="detalhes">
      <dt>Versão instalada</dt><dd id="a-instalada"></dd>
      <dt>Versão mais recente</dt><dd id="a-disponivel"></dd>
      <dt>Situação</dt><dd id="a-status"></dd>
      <dt>Última verificação</dt><dd id="a-ultima"></dd>
      <dt>Erro</dt><dd id="a-erro"></dd>
    </dl>
    <div class="acoes">
      <button class="botao botao-secundario" type="button" id="a-verificar">Verificar agora</button>
      <button class="botao botao-primario" type="button" id="a-aplicar" hidden>Atualizar agora</button>
    </div>

    <h2 class="secao">Sincronização de dados</h2>
    <dl class="detalhes">
      <dt>Conexão</dt><dd id="d-conexao"></dd>
      <dt>Última sincronização</dt><dd id="d-sync"></dd>
      <dt>Alterações aguardando envio</dt><dd id="d-pend"></dd>
      <dt>Erro</dt><dd id="d-erro"></dd>
      <dt>Identificador deste aparelho</dt><dd class="id">${esc(config.dispositivo)}</dd>
    </dl>
    <p class="nota">Seus dados ficam salvos neste aparelho e o app funciona sem internet. Preencha abaixo só se quiser sincronizar com outros aparelhos por meio de um servidor.</p>
    <form class="formulario" id="form-config">
      <label>Endereço do servidor
        <input name="servidor" type="url" inputmode="url" required placeholder="http://192.168.0.10" value="${esc(config.servidor)}" />
      </label>
      <label>Chave do app
        <input name="appKey" required autocomplete="off" value="${esc(config.appKey)}" />
      </label>
      <button class="botao botao-primario" type="submit">Salvar e conectar</button>
    </form>`;

  const preencherAtualizacao = () => {
    const a = atualizacao;
    $('#a-instalada', tela).textContent = `v${a.instalada}`;
    $('#a-disponivel', tela).textContent = a.disponivel ? `v${a.disponivel}` : 'Ainda não verificado';
    $('#a-status', tela).textContent =
      a.status === 'baixando' && a.progresso != null ? `${TEXTO_STATUS.baixando} ${a.progresso}%` : TEXTO_STATUS[a.status];
    $('#a-ultima', tela).textContent = a.ultimaVerificacao ? fmtData.format(new Date(a.ultimaVerificacao)) : 'Nunca';
    $('#a-erro', tela).textContent = a.erro ?? 'Nenhum';
    $<HTMLButtonElement>('#a-verificar', tela).disabled = a.status === 'verificando' || a.status === 'baixando' || a.status === 'indisponivel';
    $<HTMLButtonElement>('#a-aplicar', tela).hidden = a.status !== 'pronta';
  };
  preencherAtualizacao();
  const cancelar = aoMudarAtualizacao(preencherAtualizacao);
  signal.addEventListener('abort', () => cancelar());
  $('#a-verificar', tela).addEventListener('click', () => verificarAtualizacao());
  $('#a-aplicar', tela).addEventListener('click', () => aplicarAgora());

  const preencher = () => {
    const s = ultimoStatus;
    $('#d-conexao', tela).textContent = !config.completa ? 'Desativada (dados só neste aparelho)' : s?.connected ? 'Conectado' : s?.connecting ? 'Conectando…' : 'Sem conexão com o servidor';
    $('#d-sync', tela).textContent = s?.lastSyncedAt ? fmtData.format(s.lastSyncedAt) : 'Nunca';
    $('#d-pend', tela).textContent = String(qtdPendentes);
    const erro = s?.dataFlowStatus.downloadError ?? s?.dataFlowStatus.uploadError;
    $('#d-erro', tela).textContent = erro ? erro.message : 'Nenhum';
  };
  preencher();
  document.addEventListener('status-atualizado', preencher, { signal });

  $<HTMLFormElement>('#form-config', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    config.salvar(String(f.get('servidor')), String(f.get('appKey')));
    await conectar();
    atualizarStatus();
    toast('Configuração salva. Conectando…');
  });
};

// ── roteamento ─────────────────────────────────────────────────────────
let abortAtual: AbortController | null = null;

function rotear() {
  abortAtual?.abort();
  abortAtual = new AbortController();
  const [, rota, param] = (location.hash.replace(/^#/, '') || '/').split('/');
  window.scrollTo(0, 0);
  if (rota === 'produto' && param) telaProduto(abortAtual.signal, param);
  else if (rota === 'novo') telaNovo(abortAtual.signal);
  else if (rota === 'config') telaConfig(abortAtual.signal);
  else telaLista(abortAtual.signal);
}

export function iniciarUI() {
  montarEstrutura();
  db.registerListener({
    statusChanged: (s) => {
      ultimoStatus = s;
      atualizarStatus();
    }
  });
  aoRejeitar((r) =>
    toast(`${r.length} alteração${r.length > 1 ? 'ões recusadas' : ' recusada'} pelo servidor: ${r[0].motivo}`, 'erro')
  );
  setInterval(atualizarStatus, 3000);
  window.addEventListener('hashchange', rotear);
  rotear();
  atualizarStatus();
}
