import { Network, type ConnectionType } from '@capacitor/network';

/** Estado da conexão com a internet do aparelho (Wi-Fi, dados móveis ou sem conexão). */
export interface EstadoConexao {
  online: boolean;
  tipo: ConnectionType;
}

export const conexao: EstadoConexao = { online: navigator.onLine, tipo: 'unknown' };
const ouvintes = new Set<() => void>();

export function aoMudarConexao(fn: () => void) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function aplicar(online: boolean, tipo: ConnectionType) {
  const mudou = online !== conexao.online || tipo !== conexao.tipo;
  conexao.online = online;
  conexao.tipo = tipo;
  if (mudou) ouvintes.forEach((fn) => fn());
}

export async function iniciarConexao() {
  try {
    const s = await Network.getStatus();
    aplicar(s.connected, s.connectionType);
    Network.addListener('networkStatusChange', (s) => aplicar(s.connected, s.connectionType));
  } catch {
    // Sem o plugin (navegador antigo): usa os eventos do navegador
    aplicar(navigator.onLine, 'unknown');
    addEventListener('online', () => aplicar(true, 'unknown'));
    addEventListener('offline', () => aplicar(false, 'none'));
  }
}

export const textoConexao = () =>
  !conexao.online ? 'Sem internet' : conexao.tipo === 'wifi' ? 'Wi-Fi' : conexao.tipo === 'cellular' ? 'Dados móveis' : 'Conectado';
