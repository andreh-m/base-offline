/**
 * Configuração do aparelho (endereço do servidor, chave do app e id do aparelho).
 * Fica no armazenamento do WebView, que persiste dentro do APK.
 */
const CHAVES = { servidor: 'cfg.servidor', appKey: 'cfg.appKey', dispositivo: 'cfg.dispositivo' };

function ler(chave: string): string {
  try {
    return localStorage.getItem(chave) ?? '';
  } catch {
    return '';
  }
}

function gravar(chave: string, valor: string) {
  try {
    localStorage.setItem(chave, valor);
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

export const config = {
  get servidor() {
    return ler(CHAVES.servidor).replace(/\/+$/, '');
  },
  get appKey() {
    return ler(CHAVES.appKey);
  },
  get dispositivo() {
    let id = ler(CHAVES.dispositivo);
    if (!id) {
      id = novoUuid();
      gravar(CHAVES.dispositivo, id);
    }
    return id;
  },
  get completa() {
    return Boolean(this.servidor && this.appKey);
  },
  salvar(servidor: string, appKey: string) {
    gravar(CHAVES.servidor, servidor.trim().replace(/\/+$/, ''));
    gravar(CHAVES.appKey, appKey.trim());
  }
};
