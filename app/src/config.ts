import { Capacitor } from '@capacitor/core';

/**
 * Configuração deste aparelho: endereço do servidor, chave do app, identificação e preferências.
 *
 * Na versão web, cada "aparelho simulado" é identificado por ?dispositivo=Nome na URL: ele ganha
 * configuração e banco local próprios, como se fosse outro aparelho (ver public/simulador.html).
 * Os parâmetros ?servidor= e ?chave= preenchem a configuração na primeira abertura.
 */
const parametros = new URLSearchParams(location.search);
const simulado = parametros.get('dispositivo')?.trim().replace(/[^\w-]/g, '').slice(0, 30) || '';
export const prefixo = simulado ? `cfg.${simulado}.` : 'cfg.';

function ler(chave: string): string {
  try {
    return localStorage.getItem(prefixo + chave) ?? '';
  } catch {
    return '';
  }
}

function gravar(chave: string, valor: string) {
  try {
    localStorage.setItem(prefixo + chave, valor);
  } catch {
    /* armazenamento indisponível: a configuração vale só nesta sessão */
  }
}

/** UUID v4 que funciona mesmo fora de contexto seguro (http://IP no navegador). */
export function novoUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const limparUrl = (u: string) => u.trim().replace(/\/+$/, '');

// Primeira abertura com parâmetros na URL (simulador ou link de configuração)
if (parametros.get('servidor') && !ler('servidor')) gravar('servidor', limparUrl(parametros.get('servidor')!));
if (parametros.get('chave') && !ler('appKey')) gravar('appKey', parametros.get('chave')!.trim());
// Versão web servida pelo próprio servidor: o endereço padrão é o dele
if (!Capacitor.isNativePlatform() && !ler('servidor') && !/^(5173|4173)$/.test(location.port)) {
  gravar('servidor', location.origin);
}

export const config = {
  /** Nome do aparelho simulado (só na versão web com ?dispositivo=), ou vazio. */
  simulado,
  get servidor() {
    return limparUrl(ler('servidor'));
  },
  get appKey() {
    return ler('appKey');
  },
  get dispositivo() {
    let id = ler('dispositivo');
    if (!id) {
      id = simulado ? `web-${simulado}` : novoUuid();
      gravar('dispositivo', id);
    }
    return id;
  },
  /** Modo usuário (servidor na nuvem): chave de renovação do login, guardada no lugar da senha. */
  get renovacao() {
    return ler('renovacao');
  },
  get usuario() {
    return ler('usuario');
  },
  entrou(usuario: string, renovacao: string) {
    gravar('usuario', usuario);
    gravar('renovacao', renovacao);
  },
  sair() {
    gravar('usuario', '');
    gravar('renovacao', '');
  },
  get completa() {
    return Boolean(this.servidor && (this.appKey || this.renovacao));
  },
  /** Sincronização pausada manualmente (útil para simular um aparelho sem conexão). */
  get pausada() {
    return ler('pausada') === '1';
  },
  set pausada(valor: boolean) {
    gravar('pausada', valor ? '1' : '');
  },
  /** Baixar atualizações automaticamente só em Wi-Fi (padrão: sim). */
  get atualizarSoWifi() {
    return ler('atualizarSoWifi') === '1';
  },
  set atualizarSoWifi(valor: boolean) {
    gravar('atualizarSoWifi', valor ? '1' : '0');
  },
  /** Tema da interface: automático (segue o aparelho), claro ou escuro. */
  get tema(): 'auto' | 'claro' | 'escuro' {
    const t = ler('tema');
    return t === 'claro' || t === 'escuro' ? t : 'auto';
  },
  set tema(valor: 'auto' | 'claro' | 'escuro') {
    gravar('tema', valor === 'auto' ? '' : valor);
    aplicarTema();
  },
  /** De quantos em quantos segundos medir o ping do servidor (padrão 1; ajustável no gráfico). */
  get intervaloPingSeg() {
    const v = Number(ler('intervaloPingSeg'));
    return Number.isFinite(v) && v >= 1 ? v : 1;
  },
  set intervaloPingSeg(valor: number) {
    gravar('intervaloPingSeg', String(Math.max(1, Math.round(valor))));
  },
  /** De quantos em quantos segundos medir o ping da internet (padrão 1). */
  get intervaloInternetSeg() {
    const v = Number(ler('intervaloInternetSeg'));
    return Number.isFinite(v) && v >= 1 ? v : 1;
  },
  set intervaloInternetSeg(valor: number) {
    gravar('intervaloInternetSeg', String(Math.max(1, Math.round(valor))));
  },
  /** De quantos em quantos minutos verificar atualizações com o app aberto (0 = só ao abrir e ao voltar). */
  get intervaloAtualizacaoMin() {
    const v = Number(ler('intervaloAtualizacaoMin'));
    return ler('intervaloAtualizacaoMin') !== '' && Number.isFinite(v) && v >= 0 ? v : 5;
  },
  set intervaloAtualizacaoMin(valor: number) {
    gravar('intervaloAtualizacaoMin', String(Math.max(0, Math.round(valor))));
  },
  /** Troca só o endereço (servidor achado na rede pela descoberta automática). */
  definirServidor(servidor: string) {
    gravar('servidor', limparUrl(servidor));
  },
  salvar(servidor: string, appKey: string) {
    gravar('servidor', limparUrl(servidor));
    gravar('appKey', appKey.trim());
  },
  /** Nome amigável de um aparelho a partir do seu identificador. */
  nomeAparelho(id: string | null | undefined) {
    if (!id) return 'Aparelho desconhecido';
    if (id === this.dispositivo) return 'Este aparelho';
    if (id.startsWith('web-')) return id.slice(4);
    return `Aparelho ${id.slice(0, 4).toUpperCase()}`;
  }
};

/** Aplica o tema escolhido em <html data-tema>; sem escolha, o CSS segue o tema do aparelho. */
export function aplicarTema() {
  const t = config.tema;
  if (t === 'auto') delete document.documentElement.dataset.tema;
  else document.documentElement.dataset.tema = t;
}

/** Leitura e gravação livres no armazenamento deste aparelho (separadas por aparelho simulado). */
export const lerLocal = (chave: string) => ler(chave);
export const gravarLocal = (chave: string, valor: string) => gravar(chave, valor);
