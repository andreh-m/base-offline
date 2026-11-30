/**
 * Documentação interna do app (menu do perfil › Documentação).
 *
 * Os textos ficam em src/docs/*.md e entram no próprio pacote (funcionam offline). O nome do
 * arquivo define a ordem ("01-visao-geral.md"); o título é o primeiro "# " do arquivo.
 * O Markdown é convertido por um conversor mínimo: títulos, parágrafos, listas, tabelas, código,
 * negrito, itálico, código em linha e links.
 */
const arquivos = import.meta.glob('./docs/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export interface TopicoDoc {
  slug: string;
  titulo: string;
  /** Linha "> ..." logo abaixo do título: aparece no cartão do índice. */
  resumo: string;
  texto: string;
}

export const TOPICOS: TopicoDoc[] = Object.entries(arquivos)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([caminho, texto]) => ({
    slug: caminho.replace(/^.*\/\d*-?/, '').replace(/\.md$/, ''),
    titulo: texto.match(/^# (.+)$/m)?.[1] ?? caminho,
    resumo: texto.match(/^> (.+)$/m)?.[1] ?? '',
    // Sem o título e o resumo: a tela mostra os dois no cabeçalho
    texto: texto.replace(/^# .+\r?\n/m, '').replace(/^> .+\r?\n/m, '')
  }));

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function emLinha(s: string): string {
  // Código em linha primeiro (o conteúdo não recebe outras marcações)
  return s
    .split(/(`[^`]+`)/)
    .map((parte) =>
      parte.startsWith('`') && parte.endsWith('`') && parte.length > 1
        ? `<code>${esc(parte.slice(1, -1))}</code>`
        : esc(parte)
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
            .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, txt: string, url: string) =>
              /^(https?:|#)/.test(url) ? `<a href="${url}"${url.startsWith('#') ? '' : ' target="_blank" rel="noopener"'}>${txt}</a>` : txt
            )
    )
    .join('');
}

/**
 * Diagrama de fluxo (bloco ```fluxo): uma etapa por linha, "Título | detalhe".
 * Uma linha "> texto" entre etapas vira o rótulo da seta. Desenhado em caixas empilhadas,
 * legível na largura do celular.
 */
function diagramaFluxo(linhas: string[]): string {
  const partes: string[] = [];
  let rotulo = '';
  let primeira = true;
  for (const l of linhas.map((x) => x.trim()).filter(Boolean)) {
    if (l.startsWith('> ')) {
      rotulo = l.slice(2);
      continue;
    }
    if (!primeira) partes.push(`<div class="dg-seta"><span aria-hidden="true">↓</span>${rotulo ? `<small>${emLinha(rotulo)}</small>` : ''}</div>`);
    const [titulo, detalhe] = l.split('|').map((x) => x.trim());
    partes.push(`<div class="dg-etapa"><b>${emLinha(titulo)}</b>${detalhe ? `<span>${emLinha(detalhe)}</span>` : ''}</div>`);
    rotulo = '';
    primeira = false;
  }
  return `<div class="dg-fluxo">${partes.join('')}</div>`;
}

/**
 * Diagrama de camadas (bloco ```camadas): "## Nome do bloco" abre um bloco; as linhas seguintes,
 * "Item | detalhe", são os componentes dele. "= texto" entre blocos desenha a ligação (⇅ texto).
 */
function diagramaCamadas(linhas: string[]): string {
  const partes: string[] = [];
  let itens: string[] = [];
  let titulo = '';
  let n = 0;
  const fechar = () => {
    if (!titulo) return;
    partes.push(`<div class="dg-bloco dg-cor-${n++ % 4}"><div class="dg-bloco-titulo">${emLinha(titulo)}</div>${itens.length ? `<div class="dg-itens">${itens.join('')}</div>` : ''}</div>`);
    titulo = '';
    itens = [];
  };
  for (const l of linhas.map((x) => x.trim()).filter(Boolean)) {
    if (l.startsWith('## ')) {
      fechar();
      titulo = l.slice(3);
    } else if (l.startsWith('= ')) {
      fechar();
      partes.push(`<div class="dg-ligacao"><span aria-hidden="true">⇅</span><small>${emLinha(l.slice(2))}</small></div>`);
    } else {
      const [nome, detalhe] = l.split('|').map((x) => x.trim());
      itens.push(`<div class="dg-item"><b>${emLinha(nome)}</b>${detalhe ? `<span>${emLinha(detalhe)}</span>` : ''}</div>`);
    }
  }
  fechar();
  return `<div class="dg-camadas">${partes.join('')}</div>`;
}

/** Markdown → HTML (subconjunto usado em src/docs). */
export function markdown(md: string): string {
  const linhas = md.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) {
      i++;
    } else if (l.startsWith('```')) {
      const tipo = l.slice(3).trim();
      const bloco: string[] = [];
      i++;
      while (i < linhas.length && !linhas[i].startsWith('```')) bloco.push(linhas[i++]);
      i++;
      html.push(tipo === 'fluxo' ? diagramaFluxo(bloco) : tipo === 'camadas' ? diagramaCamadas(bloco) : `<pre><code>${esc(bloco.join('\n'))}</code></pre>`);
    } else if (/^#{1,4} /.test(l)) {
      const n = l.match(/^#+/)![0].length;
      html.push(`<h${n + 1}>${emLinha(l.slice(n + 1))}</h${n + 1}>`);
      i++;
    } else if (l.startsWith('|')) {
      const tabela: string[][] = [];
      while (i < linhas.length && linhas[i].startsWith('|')) {
        const celulas = linhas[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!celulas.every((c) => /^:?-+:?$/.test(c))) tabela.push(celulas);
        i++;
      }
      const [cab, ...corpo] = tabela;
      html.push(
        `<div class="doc-tabela"><table><thead><tr>${cab.map((c) => `<th>${emLinha(c)}</th>`).join('')}</tr></thead><tbody>${corpo
          .map((r) => `<tr>${r.map((c) => `<td>${emLinha(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      );
    } else if (/^(\s*[-*] |\s*\d+\. )/.test(l)) {
      const ordenada = /^\s*\d+\. /.test(l);
      const itens: string[] = [];
      while (i < linhas.length && /^(\s*[-*] |\s*\d+\. )/.test(linhas[i])) itens.push(linhas[i++].replace(/^\s*([-*]|\d+\.) /, ''));
      html.push(`<${ordenada ? 'ol' : 'ul'}>${itens.map((t) => `<li>${emLinha(t)}</li>`).join('')}</${ordenada ? 'ol' : 'ul'}>`);
    } else {
      const par: string[] = [];
      while (i < linhas.length && linhas[i].trim() && !/^(#|```|\||\s*[-*] |\s*\d+\. )/.test(linhas[i])) par.push(linhas[i++]);
      html.push(`<p>${emLinha(par.join(' '))}</p>`);
    }
  }
  return html.join('\n');
}

/**
 * Conteúdo da tela. Sem tópico: índice com um cartão por tópico (título e resumo).
 * Com tópico: o texto, com "Todos os tópicos" no alto e anterior/próximo no fim.
 */
export function htmlDocumentacao(slug: string): string {
  if (!TOPICOS.length) return '<p class="nota">Sem documentação neste pacote.</p>';
  const atual = TOPICOS.find((t) => t.slug === slug);
  if (!atual) {
    return `<p class="doc-intro">Toque num assunto para ler.</p>
      <ul class="doc-indice">${TOPICOS.map(
        (t, i) => `<li><a class="cartao doc-cartao" href="#/docs/${t.slug}"><span class="doc-num">${i + 1}</span><span><b>${esc(t.titulo)}</b><small>${esc(t.resumo)}</small></span><span class="doc-seta" aria-hidden="true">›</span></a></li>`
      ).join('')}</ul>`;
  }
  const indice = TOPICOS.indexOf(atual);
  const ant = TOPICOS[indice - 1], prox = TOPICOS[indice + 1];
  return `
    <a class="doc-voltar" href="#/docs">‹ Todos os assuntos</a>
    <article class="cartao doc">
      <h2>${esc(atual.titulo)}</h2>${atual.resumo ? `<p class="doc-resumo">${esc(atual.resumo)}</p>` : ''}
      ${markdown(atual.texto)}
    </article>
    <nav class="doc-nav">${ant ? `<a href="#/docs/${ant.slug}">‹ ${esc(ant.titulo)}</a>` : '<span></span>'}${prox ? `<a href="#/docs/${prox.slug}">${esc(prox.titulo)} ›</a>` : ''}</nav>`;
}
