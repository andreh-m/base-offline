import { estado as atualizacao, aoMudarAtualizacao, aplicarAgora } from '../atualizacao';
import { config } from '../config';
import * as repo from '../repo';
import type { Movimentacao } from '../db/schema';
import { esc, fmtQtd, data, numero, $, toast, ICONE, definirTopo, enquantoAberta, type Tela } from './base';
import { instalarComAviso } from './atualizacoes';

export const telaEstoque: Tela = (signal) => {
  definirTopo('Meu Estoque', { aba: 'estoque' });
  const tela = $('#tela');
  tela.innerHTML = `
    <div class="aviso-atualizacao" hidden></div>
    <div class="busca">
      ${ICONE.busca}
      <input type="search" placeholder="Buscar por nome ou código" aria-label="Buscar produtos" autocomplete="off" />
    </div>
    <p class="resumo"></p>
    <ul class="lista" aria-label="Produtos"></ul>
    <a class="botao-flutuante" href="#/novo" aria-label="Novo produto">${ICONE.mais}<span>Novo produto</span></a>`;

  const aviso = $('.aviso-atualizacao', tela);
  enquantoAberta(signal, aoMudarAtualizacao, () => {
    const pronta = atualizacao.status === 'pronta';
    const apk = atualizacao.status === 'apk_pronto';
    aviso.hidden = !pronta && !apk;
    if (apk) {
      aviso.innerHTML = `<span>Nova versão <b>v${esc(atualizacao.disponivel?.version)}</b> baixada. Falta instalar o APK.</span><button class="botao botao-primario" type="button">Instalar agora</button>`;
      $('button', aviso).addEventListener('click', instalarComAviso);
    } else if (pronta) {
      aviso.innerHTML = `<span>Nova versão <b>v${esc(atualizacao.disponivel?.version)}</b> pronta para uso.</span><button class="botao botao-primario" type="button">Atualizar agora</button>`;
      $('button', aviso).addEventListener('click', aplicarAgora);
    }
  });

  let todos: repo.ProdutoComSaldo[] = [];
  const campo = $<HTMLInputElement>('input', tela);
  const desenhar = () => {
    const termo = campo.value.trim().toLocaleLowerCase('pt-BR');
    const lista = termo
      ? todos.filter((p) => `${p.nome ?? ''} ${p.sku ?? ''}`.toLocaleLowerCase('pt-BR').includes(termo))
      : todos;
    $('.resumo', tela).textContent = todos.length
      ? termo
        ? `${lista.length} de ${todos.length} produto${todos.length > 1 ? 's' : ''}`
        : `${todos.length} produto${todos.length > 1 ? 's' : ''}`
      : '';
    const ul = $('.lista', tela);
    if (!todos.length) {
      ul.innerHTML = `<li class="vazio">Nenhum produto</li>`;
      return;
    }
    if (!lista.length) {
      ul.innerHTML = `<li class="vazio">Nenhum produto encontrado para “${esc(campo.value.trim())}”.</li>`;
      return;
    }
    ul.innerHTML = lista
      .map(
        (p) => `
        <li><a class="linha" href="#/produto/${esc(p.id)}">
          <span class="linha-nome">${esc(p.nome)}${p.sku ? `<small>${esc(p.sku)}</small>` : ''}</span>
          <span class="saldo-coluna">
            <span class="saldo ${p.saldo < 0 ? 'negativo' : ''}">${fmtQtd.format(p.saldo)}<small>${esc(p.unidade)}</small></span>
            ${p.saldo < 0 ? '<span class="etiqueta etiqueta-saida">negativo</span>' : p.saldo === 0 ? '<span class="etiqueta">sem estoque</span>' : ''}
          </span>
          <span class="chevron" aria-hidden="true">${ICONE.avancar}</span>
        </a></li>`
      )
      .join('');
  };
  campo.addEventListener('input', desenhar);
  repo.observarProdutos((produtos) => {
    todos = produtos;
    desenhar();
  }, signal);
};

export const telaNovo: Tela = () => {
  definirTopo('Novo produto', { voltar: true });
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

export const telaProduto: Tela = (signal, id) => {
  definirTopo('Produto', { voltar: true });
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
    <a class="link-auditoria" href="#/auditoria/${esc(id)}">${ICONE.auditoria}<span>Ver quem alterou este produto</span></a>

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
      tela.innerHTML = `<p class="vazio">Produto não encontrado</p>`;
      return;
    }
    produto = p;
    $('.produto-nome', tela).textContent = p.nome ?? '';
    $('.titulo').textContent = p.nome || 'Produto';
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
            <span class="mov-info">${esc(data(m.criado_em))}<small>${esc(config.nomeAparelho(m.dispositivo_id))}${m.observacao ? ` · ${esc(m.observacao)}` : ''}</small></span>
            ${m.recebido_em || !config.completa ? '' : '<span class="mov-pendente" title="Ainda não enviado ao servidor">não enviado</span>'}
            <button class="mov-excluir" type="button" data-id="${esc(m.id)}" aria-label="Excluir movimento" title="Excluir movimento">${ICONE.lixeira}</button>
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum movimento</li>`;
  }, signal);

  // Excluir movimento: toque na lixeira de uma linha do histórico
  $('.historico', tela).addEventListener('click', async (e) => {
    const botao = (e.target as HTMLElement).closest<HTMLButtonElement>('.mov-excluir');
    if (!botao?.dataset.id) return;
    const linha = botao.closest('.mov');
    const qtd = linha?.querySelector('.mov-qtd')?.textContent ?? '';
    if (!confirm(`Excluir o movimento de ${qtd} ${produto?.unidade ?? ''}? Ele sai do saldo em todos os aparelhos.`)) return;
    await repo.excluirMovimento(botao.dataset.id);
    toast('Movimento excluído');
  });

  $<HTMLFormElement>('#form-mov', tela).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const tipo = ((e as SubmitEvent).submitter as HTMLButtonElement)?.value as 'entrada' | 'saida';
    const qtd = numero((form.elements.namedItem('qtd') as HTMLInputElement).value);
    if (!Number.isFinite(qtd) || qtd <= 0) return toast('Informe uma quantidade maior que zero', 'erro');
    if (tipo === 'saida' && produto && qtd > produto.saldo) {
      const ok = confirm(
        `O saldo atual é ${fmtQtd.format(produto.saldo)} ${produto.unidade ?? ''}. Registrar a saída de ${fmtQtd.format(qtd)} deixará o saldo negativo. Continuar?`
      );
      if (!ok) return;
    }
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
    const saldo = produto?.saldo ?? 0;
    const n = await repo.contarMovimentosAtivos(id);
    const movs = n ? ` e ${n === 1 ? 'o movimento dele' : `os ${n} movimentos dele`}` : '';
    const aviso = saldo ? ` O saldo atual é ${fmtQtd.format(saldo)} ${produto?.unidade ?? ''}.` : '';
    if (!confirm(`Excluir este produto${movs}?${aviso} Dá para restaurar pela Lixeira (aba Auditoria), escolhendo quais movimentos voltam.`)) return;
    await repo.excluirProduto(id);
    toast(n ? `Produto e ${n} ${n === 1 ? 'movimento excluídos' : 'movimentos excluídos'}` : 'Produto excluído');
    location.replace('#/');
  });
};
