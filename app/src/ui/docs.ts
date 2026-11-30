import { htmlDocumentacao, TOPICOS } from '../documentacao';
import { $, definirTopo, type Tela } from './base';

/** Documentação interna (src/docs/*.md, embutida no pacote; funciona offline). */
export const telaDocs: Tela = (_signal, slug = '') => {
  const topico = TOPICOS.find((t) => t.slug === slug);
  definirTopo(topico ? topico.titulo : 'Documentação', { voltar: true });
  $('#tela').innerHTML = htmlDocumentacao(slug);
};
