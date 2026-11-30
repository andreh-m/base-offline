import { htmlDocumentacao } from '../documentacao';
import { $, definirTopo, type Tela } from './base';

/** Documentação interna (src/docs/*.md, embutida no pacote; funciona offline). */
export const telaDocs: Tela = (_signal, slug = '') => {
  definirTopo('Documentação', { voltar: true });
  const tela = $('#tela');
  tela.innerHTML = htmlDocumentacao(slug);
  $<HTMLSelectElement>('#doc-topico', tela)?.addEventListener('change', (e) => location.replace(`#/docs/${(e.target as HTMLSelectElement).value}`));
};
