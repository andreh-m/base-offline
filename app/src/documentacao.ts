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
  texto: string;
}

export const TOPICOS: TopicoDoc[] = Object.entries(arquivos)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([caminho, texto]) => ({
    slug: caminho.replace(/^.*\/\d*-?/, '').replace(/\.md$/, ''),
    titulo: texto.match(/^# (.+)$/m)?.[1] ?? caminho,
    texto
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
      const bloco: string[] = [];
      i++;
      while (i < linhas.length && !linhas[i].startsWith('```')) bloco.push(linhas[i++]);
      i++;
      html.push(`<pre><code>${esc(bloco.join('\n'))}</code></pre>`);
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

/** Conteúdo da tela: seletor de tópico e o texto do tópico escolhido. */
export function htmlDocumentacao(slug: string): string {
  const atual = TOPICOS.find((t) => t.slug === slug) ?? TOPICOS[0];
  if (!atual) return '<p class="nota">Sem documentação neste pacote.</p>';
  const indice = TOPICOS.indexOf(atual);
  const ant = TOPICOS[indice - 1], prox = TOPICOS[indice + 1];
  return `
    <div class="filtros"><label>Tópico<select id="doc-topico">${TOPICOS.map((t) => `<option value="${t.slug}" ${t === atual ? 'selected' : ''}>${esc(t.titulo)}</option>`).join('')}</select></label></div>
    <article class="cartao doc">${markdown(atual.texto)}</article>
    <nav class="doc-nav">${ant ? `<a href="#/docs/${ant.slug}">← ${esc(ant.titulo)}</a>` : '<span></span>'}${prox ? `<a href="#/docs/${prox.slug}">${esc(prox.titulo)} →</a>` : ''}</nav>`;
}
