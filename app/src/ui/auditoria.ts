import { db, consultarApi } from '../db/database';
import { fmtBytes, trafegoTotal } from '../trafego';
import { config } from '../config';
import * as repo from '../repo';
import { esc, fmtQtd, fmtData, data, $, toast, ICONE, definirTopo, type Tela } from './base';
import { historicosHora } from './conexao';
import { enviarHistoricoSync } from './sync';

// ── auditoria e lixeira ────────────────────────────────────────────────
export interface RegistroAuditoria {
  id: number;
  tabela: string;
  registro_id: string;
  acao: string; // criou | editou | excluiu | restaurou | apagou
  campos: string[] | null;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  dispositivo: string | null;
  criado_em: string;
  produto_id: string | null;
  produto_nome: string | null;
  produto_unidade: string | null;
}

export const ROTULO_CAMPO: Record<string, string> = { nome: 'nome', sku: 'código', unidade: 'unidade' };
export const valorCampo = (v: unknown) => (v == null || v === '' ? '(vazio)' : `“${String(v)}”`);
export const qtdMov = (q: unknown, un: string | null) => {
  const n = Number(q ?? 0);
  return `${n > 0 ? '+' : ''}${fmtQtd.format(n)} ${un ?? ''}`.trim();
};
export const quem = (d: string | null) => (d ? config.nomeAparelho(d) : 'Alteração direta no banco');

export function descreverAuditoria(r: RegistroAuditoria): string {
  const dados = r.depois ?? r.antes ?? {};
  if (r.tabela === 'produtos') {
    if (r.acao === 'criou') return 'Cadastrou o produto';
    if (r.acao === 'excluiu') return 'Excluiu o produto';
    if (r.acao === 'restaurou') return 'Restaurou o produto';
    if (r.acao === 'apagou') return 'Apagou o produto do banco';
    const mudancas = (r.campos ?? [])
      .filter((c) => c !== 'excluido_em')
      .map((c) => `${ROTULO_CAMPO[c] ?? c}: ${valorCampo(r.antes?.[c])} → ${valorCampo(r.depois?.[c])}`);
    return `Editou ${mudancas.join('; ') || 'o cadastro'}`;
  }
  const q = qtdMov(dados.quantidade, r.produto_unidade);
  const tipo = dados.tipo === 'saida' ? 'saída' : 'entrada';
  if (r.acao === 'criou') return `Registrou ${tipo} de ${q}`;
  if (r.acao === 'excluiu') return `Excluiu o movimento de ${q}`;
  if (r.acao === 'restaurou') return `Restaurou o movimento de ${q}`;
  if (r.acao === 'apagou') return `Apagou do banco o movimento de ${q}`;
  return `Alterou o movimento de ${q} (${(r.campos ?? []).join(', ')})`;
}

/**
 * Bytes modificados por uma alteração: o registro inteiro ao criar/restaurar/apagar; ao editar ou
 * excluir (para a lixeira), só os campos que mudaram, com o valor novo.
 */
export function bytesAlterados(r: RegistroAuditoria): number {
  const tam = (v: unknown) => new TextEncoder().encode(JSON.stringify(v ?? null)).byteLength;
  if ((r.acao === 'editou' || r.acao === 'excluiu') && r.campos?.length && r.depois)
    return tam(Object.fromEntries(r.campos.map((c) => [c, r.depois![c]])));
  return tam(r.acao === 'apagou' ? r.antes : (r.depois ?? r.antes));
}

export function abasAuditoria(ativa: 'alteracoes' | 'sincronizacoes' | 'lixeira' | 'tabelas' | 'dados') {
  return `<nav class="segmentos" aria-label="Auditoria">
    <a href="#/auditoria" ${ativa === 'alteracoes' ? 'aria-current="page"' : ''}>Alterações</a>
    <a href="#/sincronizacoes" ${ativa === 'sincronizacoes' ? 'aria-current="page"' : ''}>Sincronizações</a>
    <a href="#/lixeira" ${ativa === 'lixeira' ? 'aria-current="page"' : ''}>Lixeira</a>
    <a href="#/tabelas" ${ativa === 'tabelas' ? 'aria-current="page"' : ''}>Tabelas</a>
    <a href="#/dados" ${ativa === 'dados' ? 'aria-current="page"' : ''}>Dados</a>
  </nav>`;
}

export interface RegistroSincronizacao {
  id: string;
  dispositivo: string;
  tipo: 'enviado' | 'recebido';
  bytes: number;
  ops: number | null;
  recusadas: number | null;
  ocorrido_em: string;
}

/** Histórico de sincronizações de todos os aparelhos, guardado no servidor. */
export const telaSincronizacoes: Tela = (signal) => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('sincronizacoes')}
    <div class="filtros"><label>Aparelho<select id="f-aparelho-sync"><option value="">Todos</option></select></label></div>
    <div class="minicards" id="sinc-totais"></div>
    <p class="nota" id="sinc-estado"></p>
    <ul class="log-sync-lista log-sync-auditoria" id="sinc-lista"></ul>`;
  const sel = $<HTMLSelectElement>('#f-aparelho-sync', tela);
  const aparelhos = new Set<string>([config.dispositivo]);
  const carregar = async () => {
    const estado = $('#sinc-estado', tela);
    if (!config.completa) {
      estado.textContent = 'Sem servidor configurado';
      return;
    }
    estado.textContent = 'Carregando…';
    await enviarHistoricoSync(); // o que este aparelho ainda não mandou entra na lista
    const q = new URLSearchParams({ limite: '300' });
    if (sel.value) q.set('dispositivo', sel.value);
    try {
      const { registros, totais } = await consultarApi<{ registros: RegistroSincronizacao[]; totais: { tipo: string; n: number; bytes: number }[] }>(`/api/sincronizacoes?${q}`);
      if (signal.aborted) return;
      registros.forEach((r) => aparelhos.add(r.dispositivo));
      const atual = sel.value;
      sel.innerHTML = `<option value="">Todos</option>` + [...aparelhos].map((d) => `<option value="${esc(d)}">${esc(config.nomeAparelho(d))}</option>`).join('');
      sel.value = atual;
      const tot = (tipo: string) => totais.find((t) => t.tipo === tipo) ?? { n: 0, bytes: 0 };
      const rec = tot('recebido'), env = tot('enviado');
      $('#sinc-totais', tela).innerHTML = `
        <div class="minicard"><span class="minicard-nome">Recebido</span><b class="minicard-atual">${fmtBytes(rec.bytes)}</b><span class="minicard-media">${rec.n} recebimentos</span></div>
        <div class="minicard"><span class="minicard-nome">Enviado</span><b class="minicard-atual">${fmtBytes(env.bytes)}</b><span class="minicard-media">${env.n} envios</span></div>`;
      estado.textContent = registros.length ? `${registros.length} mais recentes` : 'Nenhuma sincronização registrada';
      $('#sinc-lista', tela).innerHTML = registros
        .map(
          (r) => `<li class="log-${r.tipo}"><span class="log-seta" aria-hidden="true">${r.tipo === 'enviado' ? '↑' : '↓'}</span>
            <span class="log-txt">${
              r.tipo === 'enviado'
                ? `Enviou ${r.ops ?? 0} ${r.ops === 1 ? 'alteração' : 'alterações'}${r.recusadas ? ` (${r.recusadas} recusada${r.recusadas > 1 ? 's' : ''})` : ''}`
                : 'Recebeu dados do servidor'
            }<small>${esc(config.nomeAparelho(r.dispositivo))} · ${esc(fmtData.format(new Date(r.ocorrido_em)))}</small></span><b>${fmtBytes(r.bytes)}</b></li>`
        )
        .join('');
    } catch {
      if (!signal.aborted) estado.textContent = 'Sem conexão com o servidor';
    }
  };
  sel.addEventListener('change', carregar);
  carregar();
};

/**
 * Volume de dados deste aparelho: registrados (banco local e fila de envio) e trafegados
 * (download/upload do app por dia, 7 e 30 dias e desde que a contagem começou).
 */
export const telaDados: Tela = async (signal) => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('dados')}
    <section class="cartao"><h2 class="cartao-titulo">Registrados neste aparelho</h2><div id="d-registrados"><p class="nota">Calculando…</p></div></section>
    <section class="cartao"><h2 class="cartao-titulo">Trafegados pelo app</h2><div id="d-trafegados"></div></section>`;

  // Trafegados: resumos por hora (31 dias) e total acumulado
  const pintarTrafego = () => {
    const porDia = new Map<string, { down: number; up: number }>();
    const somarHist = (m: 'download' | 'upload') => {
      for (const r of historicosHora[m]) {
        const dia = new Date(r.t * 3600e3).toLocaleDateString('sv-SE'); // AAAA-MM-DD local
        const d = porDia.get(dia) ?? { down: 0, up: 0 };
        if (m === 'download') d.down += r.soma;
        else d.up += r.soma;
        porDia.set(dia, d);
      }
    };
    somarHist('download');
    somarHist('upload');
    const hoje = new Date();
    const chaveDia = (diasAtras: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - diasAtras).toLocaleDateString('sv-SE');
    const somaDias = (n: number) => {
      const t = { down: 0, up: 0 };
      for (let i = 0; i < n; i++) {
        const d = porDia.get(chaveDia(i));
        if (d) {
          t.down += d.down;
          t.up += d.up;
        }
      }
      return t;
    };
    const cartao = (nome: string, t: { down: number; up: number }) =>
      `<div class="minicard"><span class="minicard-nome">${nome}</span><b class="minicard-atual">${fmtBytes(t.down + t.up)}</b><span class="minicard-media">↓ ${fmtBytes(t.down)} · ↑ ${fmtBytes(t.up)}</span></div>`;
    const dias = [...porDia.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const fmtDia = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    $('#d-trafegados', tela).innerHTML = `
      <div class="minicards">
        ${cartao('Hoje', somaDias(1))}${cartao('7 dias', somaDias(7))}${cartao('30 dias', somaDias(30))}
        ${cartao(`Desde ${new Date(trafegoTotal.desde).toLocaleDateString('pt-BR')}`, { down: trafegoTotal.recebidos, up: trafegoTotal.enviados })}
      </div>
      <div class="tabela-rolagem"><table class="tabela-dados tabela-volume">
        <thead><tr><th>Dia</th><th>Download</th><th>Upload</th><th>Total</th></tr></thead>
        <tbody>${
          dias.length
            ? dias.map(([k, d]) => `<tr><td>${esc(fmtDia(k))}</td><td>${fmtBytes(d.down)}</td><td>${fmtBytes(d.up)}</td><td><b>${fmtBytes(d.down + d.up)}</b></td></tr>`).join('')
            : '<tr><td colspan="4">Sem tráfego registrado ainda.</td></tr>'
        }</tbody>
      </table></div>
      <p class="nota">Sincronização, API, pings e atualizações; aproximado (conteúdo e cabeçalhos, sem o que a rede acrescenta). Por dia: últimos 31 dias.</p>`;
  };
  pintarTrafego();
  const timer = setInterval(pintarTrafego, 5000);
  signal.addEventListener('abort', () => clearInterval(timer));

  // Registrados: linhas e tamanho de cada tabela do banco local e da fila de envio
  const tam = (linhas: unknown[]) => new TextEncoder().encode(JSON.stringify(linhas)).byteLength;
  const linhasTab: { nome: string; n: number; bytes: number }[] = [];
  try {
    for (const t of TABELAS) {
      const linhas = await db.getAll<Record<string, unknown>>(`SELECT * FROM ${t}`);
      const excl = linhas.filter((l) => l.excluido_em != null).length;
      linhasTab.push({ nome: `${t}${excl ? ` (${excl} na lixeira)` : ''}`, n: linhas.length, bytes: tam(linhas) });
    }
    const fila = await db.get<{ n: number; b: number }>('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)), 0) AS b FROM ps_crud').catch(() => null);
    if (fila) linhasTab.push({ nome: 'fila de envio (pendentes)', n: fila.n, bytes: fila.b });
  } catch (err) {
    if (!signal.aborted) $('#d-registrados', tela).innerHTML = `<p class="nota">Não foi possível ler o banco local: ${esc((err as Error)?.message ?? err)}</p>`;
    return;
  }
  if (signal.aborted) return;
  const total = linhasTab.reduce((a, l) => ({ n: a.n + l.n, bytes: a.bytes + l.bytes }), { n: 0, bytes: 0 });
  $('#d-registrados', tela).innerHTML = `
    <div class="tabela-rolagem"><table class="tabela-dados tabela-volume">
      <thead><tr><th>Tabela</th><th>Registros</th><th>Tamanho</th></tr></thead>
      <tbody>${linhasTab.map((l) => `<tr><td>${esc(l.nome)}</td><td>${l.n}</td><td>${fmtBytes(l.bytes)}</td></tr>`).join('')}
        <tr><td><b>Total</b></td><td><b>${total.n}</b></td><td><b>${fmtBytes(total.bytes)}</b></td></tr></tbody>
    </table></div>
    <p class="nota">Tamanho dos dados (sem índices e controle interno do banco).</p>`;
};

/** Trilha de auditoria do servidor: quem criou, editou, excluiu ou restaurou cada registro. */
export const telaAuditoria: Tela = (signal, produtoInicial = '') => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('alteracoes')}
    <div class="filtros">
      <label>Produto<select id="f-produto"><option value="">Todos</option></select></label>
      <label>Aparelho<select id="f-aparelho"><option value="">Todos</option></select></label>
    </div>
    <p class="nota" id="aud-estado"></p>
    <ul class="auditoria" aria-label="Alterações"></ul>`;

  const selProduto = $<HTMLSelectElement>('#f-produto', tela);
  const selAparelho = $<HTMLSelectElement>('#f-aparelho', tela);
  const aparelhos = new Set<string>([config.dispositivo]);

  const pintarAparelhos = () => {
    const atual = selAparelho.value;
    selAparelho.innerHTML =
      `<option value="">Todos</option>` +
      [...aparelhos].map((d) => `<option value="${esc(d)}">${esc(config.nomeAparelho(d))}</option>`).join('');
    selAparelho.value = atual;
  };

  const carregar = async () => {
    const estado = $('#aud-estado', tela);
    const ul = $('.auditoria', tela);
    if (!config.completa) {
      estado.textContent = 'Sem servidor configurado';
      ul.innerHTML = '';
      return;
    }
    estado.textContent = 'Carregando…';
    const q = new URLSearchParams({ limite: '200' });
    if (selProduto.value) q.set('produto', selProduto.value);
    if (selAparelho.value) q.set('dispositivo', selAparelho.value);
    try {
      const { registros } = await consultarApi<{ registros: RegistroAuditoria[] }>(`/api/auditoria?${q}`);
      if (signal.aborted) return;
      registros.forEach((r) => r.dispositivo && aparelhos.add(r.dispositivo));
      pintarAparelhos();
      estado.textContent = registros.length
        ? `${registros.length} ${registros.length > 1 ? 'alterações' : 'alteração'} (mais recentes primeiro)`
        : 'Nenhuma alteração';
      ul.innerHTML = registros
        .map(
          (r) => `
          <li class="aud aud-${esc(r.acao)}">
            <p class="aud-acao">${esc(descreverAuditoria(r))}</p>
            <p class="aud-info">${r.produto_nome ? `<a href="#/produto/${esc(r.produto_id)}">${esc(r.produto_nome)}</a> · ` : ''}${esc(quem(r.dispositivo))} · ${esc(fmtData.format(new Date(r.criado_em)))} · <span class="aud-bytes" title="Dados modificados">${fmtBytes(bytesAlterados(r))}</span></p>
          </li>`
        )
        .join('');
    } catch (err) {
      if (signal.aborted) return;
      estado.textContent = `Sem conexão com o servidor`;
    }
  };

  repo.todosProdutos().then((lista) => {
    if (signal.aborted) return;
    selProduto.innerHTML =
      `<option value="">Todos</option>` +
      lista.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}${p.excluido_em ? ' (excluído)' : ''}</option>`).join('');
    selProduto.value = produtoInicial;
    carregar();
  });
  selProduto.addEventListener('change', carregar);
  selAparelho.addEventListener('change', carregar);
};

/** Lixeira: produtos e movimentos excluídos, com opção de restaurar (dados locais, funciona offline). */
export const telaLixeira: Tela = (signal) => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('lixeira')}
    <h3 class="secao">Produtos excluídos</h3>
    <ul class="lixeira" id="lx-produtos"></ul>
    <h3 class="secao">Movimentos excluídos</h3>
    <ul class="lixeira" id="lx-movs"></ul>
`;

  repo.observarExcluidos(({ produtos, movimentos }) => {
    $('#lx-produtos', tela).innerHTML = produtos.length
      ? produtos
          .map(
            (p) => `
          <li class="lx">
            <span class="lx-info"><b>${esc(p.nome)}</b>
              <small>Excluído em ${esc(data(p.excluido_em))} · ${p.movimentos} ${p.movimentos === 1 ? 'movimento' : 'movimentos'} · saldo ${esc(fmtQtd.format(p.saldo))} ${esc(p.unidade)}</small></span>
            <a class="botao botao-secundario lx-restaurar" href="#/restaurar/${esc(p.id)}">${ICONE.restaurar}Restaurar…</a>
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum produto excluído.</li>`;
    $('#lx-movs', tela).innerHTML = movimentos.length
      ? movimentos
          .map(
            (m) => `
          <li class="lx">
            <span class="lx-info"><b>${esc(qtdMov(m.quantidade, m.produto_unidade))}</b> · ${esc(m.produto_nome ?? 'Produto desconhecido')}${m.produto_excluido ? ' (produto excluído)' : ''}
              <small>Registrado em ${esc(data(m.criado_em))} por ${esc(config.nomeAparelho(m.dispositivo_id))} · excluído em ${esc(data(m.excluido_em))}${m.excluido_por ? ` por ${esc(config.nomeAparelho(m.excluido_por))}` : ''}</small></span>
            ${m.produto_excluido
              ? `<a class="botao botao-secundario lx-restaurar" href="#/restaurar/${esc(m.produto_id)}">${ICONE.restaurar}Pelo produto…</a>`
              : `<button class="botao botao-secundario lx-restaurar" type="button" data-tipo="movimento" data-id="${esc(m.id)}">${ICONE.restaurar}Restaurar</button>`}
          </li>`
          )
          .join('')
      : `<li class="vazio">Nenhum movimento excluído.</li>`;
  }, signal);

  tela.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.lx-restaurar');
    if (!b?.dataset.id) return;
    b.disabled = true;
    if (b.dataset.tipo === 'produto') await repo.restaurarProduto(b.dataset.id);
    else await repo.restaurarMovimento(b.dataset.id);
    toast(b.dataset.tipo === 'produto' ? 'Produto restaurado' : 'Movimento restaurado');
  });
};

/**
 * Restaurar produto: lista os movimentos excluídos do produto para escolher quais voltam.
 * Vêm marcados os que foram excluídos junto com o produto; os excluídos antes, desmarcados.
 */
export const telaRestaurar: Tela = async (signal, id) => {
  definirTopo('Restaurar produto', { voltar: true });
  const tela = $('#tela');
  tela.innerHTML = `<p class="nota">Carregando…</p>`;
  const { produto, movimentos } = await repo.produtoParaRestaurar(id);
  if (signal.aborted) return;
  if (!produto) {
    tela.innerHTML = `<p class="vazio">Produto não encontrado neste aparelho.</p>`;
    return;
  }
  const un = produto.unidade ?? '';
  const ativos = movimentos.filter((m) => !m.excluido_em);
  const excluidos = movimentos.filter((m) => m.excluido_em);
  const saldoAtivo = ativos.reduce((s, m) => s + (m.quantidade ?? 0), 0);
  const juntos = excluidos.filter((m) => Number(m.excluido_com_produto) === 1).length;

  tela.innerHTML = `
    <section class="rs-resumo cartao">
      <h2>${esc(produto.nome)}</h2>
      <p>${produto.excluido_em ? `Excluído em ${esc(data(produto.excluido_em))}` : 'Este produto não está excluído'} · ${ativos.length} ${ativos.length === 1 ? 'movimento ativo' : 'movimentos ativos'}</p>
      <p>Saldo após restaurar</p>
      <p class="rs-saldo"><span id="rs-saldo"></span> ${esc(un)}</p>
    </section>
    <h3 class="secao">Movimentos excluídos: escolha quais restaurar</h3>
    ${excluidos.length
      ? `<p class="nota">${juntos ? `Marcamos os ${juntos === 1 ? '1 movimento excluído' : `${juntos} movimentos excluídos`} junto com o produto.` : 'Nenhum movimento foi excluído junto com o produto.'} Os excluídos antes vêm desmarcados.</p>
         <div class="rs-acoes-lista">
           <button class="botao botao-secundario" type="button" id="rs-todos">Marcar todos</button>
           <button class="botao botao-secundario" type="button" id="rs-nenhum">Desmarcar todos</button>
           <button class="botao botao-secundario" type="button" id="rs-sugeridos">Sugeridos</button>
         </div>`
      : ''}
    <ul class="rs-lista">
      ${excluidos.length
        ? excluidos
            .map((m) => {
              const q = m.quantidade ?? 0;
              const junto = Number(m.excluido_com_produto) === 1;
              return `
              <li><label class="rs-item">
                <input type="checkbox" value="${esc(m.id)}" data-q="${q}" data-sugerido="${junto ? 1 : 0}" ${junto ? 'checked' : ''} />
                <span class="lx-info"><b class="${q < 0 ? 'negativo' : ''}">${q > 0 ? '+' : ''}${esc(fmtQtd.format(q))} ${esc(un)}</b>${junto ? '<span class="rs-tag">excluído com o produto</span>' : ''}
                  <small>Registrado em ${esc(data(m.criado_em))} por ${esc(config.nomeAparelho(m.dispositivo_id))}${m.observacao ? ` · ${esc(m.observacao)}` : ''}</small>
                  <small>Excluído em ${esc(data(m.excluido_em))}${m.excluido_por ? ` por ${esc(config.nomeAparelho(m.excluido_por))}` : ''}</small></span>
              </label></li>`;
            })
            .join('')
        : `<li class="vazio">Nenhum movimento excluído deste produto.</li>`}
    </ul>
    <div class="rs-rodape">
      <a class="botao botao-secundario" href="#/lixeira">Cancelar</a>
      <button class="botao botao-primario" type="button" id="rs-confirmar"></button>
    </div>`;

  const caixas = () => [...tela.querySelectorAll<HTMLInputElement>('.rs-item input')];
  const pintar = () => {
    const marcadas = caixas().filter((c) => c.checked);
    const saldo = saldoAtivo + marcadas.reduce((s, c) => s + Number(c.dataset.q), 0);
    const el = $('#rs-saldo', tela);
    el.textContent = fmtQtd.format(saldo);
    el.classList.toggle('negativo', saldo < 0);
    $('#rs-confirmar', tela).textContent = marcadas.length
      ? `Restaurar produto e ${marcadas.length} ${marcadas.length === 1 ? 'movimento' : 'movimentos'}`
      : 'Restaurar só o produto';
  };
  tela.addEventListener('change', pintar);
  const marcar = (fn: (c: HTMLInputElement) => boolean) => {
    caixas().forEach((c) => (c.checked = fn(c)));
    pintar();
  };
  tela.querySelector('#rs-todos')?.addEventListener('click', () => marcar(() => true));
  tela.querySelector('#rs-nenhum')?.addEventListener('click', () => marcar(() => false));
  tela.querySelector('#rs-sugeridos')?.addEventListener('click', () => marcar((c) => c.dataset.sugerido === '1'));
  $('#rs-confirmar', tela).addEventListener('click', async (e) => {
    (e.target as HTMLButtonElement).disabled = true;
    const ids = caixas().filter((c) => c.checked).map((c) => c.value);
    await repo.restaurarProduto(id, ids);
    toast(ids.length ? `Produto e ${ids.length} ${ids.length === 1 ? 'movimento restaurados' : 'movimentos restaurados'}` : 'Produto restaurado');
    location.replace(`#/produto/${id}`);
  });
  pintar();
};

/** Tabelas do banco local deste aparelho, com todas as colunas e valores (funciona offline). */
export const TABELAS = ['produtos', 'movimentacoes'] as const;

export const telaTabelas: Tela = async (signal, escolhida = '') => {
  definirTopo('Auditoria', { aba: 'auditoria' });
  const tabela = (TABELAS as readonly string[]).includes(escolhida) ? escolhida : TABELAS[0];
  const tela = $('#tela');
  tela.innerHTML = `
    ${abasAuditoria('tabelas')}
    <div class="filtros"><label>Tabela<select id="t-tabela">${TABELAS.map((t) => `<option ${t === tabela ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <p class="nota" id="t-info">Carregando…</p>
    <div class="tabela-rolagem"><table class="tabela-dados"></table></div>`;
  $<HTMLSelectElement>('#t-tabela', tela).addEventListener('change', (e) => location.replace(`#/tabelas/${(e.target as HTMLSelectElement).value}`));
  // As tabelas do PowerSync são views (sem rowid): ordena pela data de criação
  let linhas: Record<string, unknown>[];
  let total: { n: number };
  try {
    linhas = await db.getAll<Record<string, unknown>>(`SELECT * FROM ${tabela} ORDER BY criado_em DESC LIMIT 500`);
    total = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabela}`);
  } catch (err) {
    if (!signal.aborted) $('#t-info', tela).textContent = `Não foi possível ler a tabela: ${(err as Error)?.message ?? err}`;
    return;
  }
  if (signal.aborted) return;
  const colunas = linhas.length ? Object.keys(linhas[0]) : [];
  $('#t-info', tela).textContent = `${total.n} ${total.n === 1 ? 'linha' : 'linhas'}${total.n > 500 ? ' (mostrando as 500 mais recentes)' : ''}`;
  $('.tabela-dados', tela).innerHTML = linhas.length
    ? `<thead><tr>${colunas.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
       <tbody>${linhas.map((l) => `<tr>${colunas.map((c) => `<td>${l[c] == null ? '<i>null</i>' : esc(l[c])}</td>`).join('')}</tr>`).join('')}</tbody>`
    : `<tbody><tr><td>Tabela vazia.</td></tr></tbody>`;
};
