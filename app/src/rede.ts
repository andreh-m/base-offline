import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Informações da rede para o balão do sinal: Wi-Fi conectado (nome e sinal) e qualidade da internet.
 *
 * O nome do Wi-Fi e o sinal vêm de um plugin nativo próprio (app/nativo/android/WifiInfoPlugin.java),
 * que só existe a partir do APK da v9. O Android só revela o nome da rede com a permissão de
 * localização concedida e a localização do aparelho ligada.
 */
export interface InfoWifi {
  ligado?: boolean;
  ssid?: string | null;
  rssi?: number;
  nivel?: number;
  niveis?: number;
  velocidadeMbps?: number;
  frequenciaMHz?: number;
  /** IP do aparelho na rede Wi-Fi (APK da v33 em diante). */
  ip?: string;
  permissaoLocalizacao?: boolean;
}

interface WifiInfoPlugin {
  obter(): Promise<InfoWifi>;
  pedirPermissao(): Promise<InfoWifi>;
}
const WifiInfo = registerPlugin<WifiInfoPlugin>('WifiInfo');

/** Endereço usado para medir a latência até a internet (o mesmo das atualizações). */
const ALVO_INTERNET = 'https://andreh-m.github.io/base-offline/latest.json';
const MAX_MEDICOES = 30;

export const rede = {
  wifi: null as InfoWifi | null,
  /** Motivo de não haver dados do Wi-Fi (navegador, APK antigo), ou vazio. */
  wifiIndisponivel: '',
  internet: { ms: null as number | null, falhou: false, medicoes: [] as number[], serie: [] as { t: number; ms: number | null }[] }
};

export async function lerWifi() {
  if (!Capacitor.isNativePlatform()) {
    rede.wifiIndisponivel = 'Nome do Wi-Fi e sinal só aparecem no app instalado';
    return;
  }
  try {
    rede.wifi = await WifiInfo.obter();
    rede.wifiIndisponivel = '';
  } catch {
    rede.wifiIndisponivel = 'Instale o APK mais recente para ver o nome do Wi-Fi e o sinal';
  }
}

export async function permitirLocalizacaoWifi() {
  try {
    rede.wifi = await WifiInfo.pedirPermissao();
  } catch {
    /* plugin ausente ou permissão negada: segue sem o nome */
  }
}

function guardarInternet(ms: number | null) {
  rede.internet.serie.push({ t: Date.now(), ms });
  if (rede.internet.serie.length > MAX_MEDICOES) rede.internet.serie.shift();
}

/** Mede o tempo de resposta até a internet (GitHub Pages), sem depender do servidor local. */
export async function medirInternet() {
  const inicio = performance.now();
  try {
    await fetch(`${ALVO_INTERNET}?t=${Date.now()}`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const ms = Math.round(performance.now() - inicio);
    rede.internet.ms = ms;
    rede.internet.falhou = false;
    rede.internet.medicoes.push(ms);
    guardarInternet(ms);
    if (rede.internet.medicoes.length > MAX_MEDICOES) rede.internet.medicoes.shift();
  } catch {
    rede.internet.ms = null;
    guardarInternet(null);
    rede.internet.falhou = true;
  }
}

/** Estimativa do próprio Android/Chrome (tipo efetivo, banda e latência), quando disponível. */
export function estimativaConexao(): { tipo?: string; mbps?: number; rtt?: number } | null {
  const c = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number } }).connection;
  if (!c) return null;
  return { tipo: c.effectiveType, mbps: c.downlink, rtt: c.rtt };
}

export const media = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
