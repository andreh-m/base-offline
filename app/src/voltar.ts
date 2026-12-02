/**
 * Botão voltar do Android. Sem tratamento, o Android fecha o app em qualquer tela.
 *
 * Ordem: fecha o menu do perfil, se aberto → nas telas internas volta para a anterior (ou para o
 * início, se não houver) → na tela inicial pergunta antes de sair.
 */
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

const naInicial = () => ['', '#', '#/'].includes(location.hash);

export function iniciarVoltar() {
  if (!Capacitor.isNativePlatform()) return;
  App.addListener('backButton', ({ canGoBack }) => {
    const menu = document.querySelector<HTMLElement>('.menu-perfil');
    if (menu && !menu.hidden) {
      document.querySelector<HTMLButtonElement>('.botao-perfil')?.click();
      return;
    }
    if (!naInicial()) {
      if (canGoBack) history.back();
      else location.replace('#/');
      return;
    }
    if (confirm('Sair do app?')) App.exitApp();
  }).catch(() => {
    /* APK sem o plugin App (anterior à versão que o trouxe): fica o comportamento do Android */
  });
}
