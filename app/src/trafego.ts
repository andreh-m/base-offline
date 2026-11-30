/**
 * Volume de dados que o app troca pela rede (cartão Conexão): conta os bytes enviados e recebidos
 * em toda requisição feita pelo app — sincronização, API, pings, atualizações.
 *
 * Envolve o fetch e o WebSocket da página. Conta corpo + endereço + cabeçalhos visíveis, então é
 * uma aproximação do tráfego real (sem TLS/TCP). Respostas opacas (no-cors, o ping da internet)
 * não mostram o corpo: entram só pelo tamanho do endereço. Na versão web do navegador a
 * sincronização roda num worker e não é contada; no app instalado roda na página e é.
 */
export const trafego = { enviados: 0, recebidos: 0 };
/** Bytes recebidos pelo stream de sincronização (/powersync/), acumulados; para o log de sincronização. */
export const recebidosSync = { bytes: 0 };

const codificador = new TextEncoder();
const tamTexto = (s: string) => codificador.encode(s).byteLength;

function tamCorpo(corpo: unknown): number {
  if (corpo == null) return 0;
  if (typeof corpo === 'string') return tamTexto(corpo);
  if (corpo instanceof Blob) return corpo.size;
  if (corpo instanceof ArrayBuffer) return corpo.byteLength;
  if (ArrayBuffer.isView(corpo)) return corpo.byteLength;
  if (corpo instanceof URLSearchParams) return tamTexto(corpo.toString());
  return 0; // FormData e streams: tamanho desconhecido
}

const tamCabecalhos = (h: Headers) => {
  let n = 0;
  h.forEach((v, k) => (n += k.length + v.length + 4));
  return n;
};

const fetchOriginal = window.fetch.bind(window);
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = entrada instanceof Request ? entrada.url : String(entrada);
  const cab = new Headers(init?.headers ?? (entrada instanceof Request ? entrada.headers : undefined));
  trafego.enviados += tamTexto(url) + tamCabecalhos(cab) + 16 + tamCorpo(init?.body);
  const res = await fetchOriginal(entrada, init);
  trafego.recebidos += tamCabecalhos(res.headers) + 16;
  if (!res.body || res.type === 'opaque' || res.type === 'opaqueredirect') return res;
  // Conta o corpo conforme chega (serve também para o stream contínuo da sincronização)
  const ehSync = url.includes('/powersync/');
  const contador = new TransformStream<Uint8Array, Uint8Array>({
    transform(pedaco, ctrl) {
      trafego.recebidos += pedaco.byteLength;
      if (ehSync) recebidosSync.bytes += pedaco.byteLength;
      ctrl.enqueue(pedaco);
    }
  });
  const nova = new Response(res.body.pipeThrough(contador), { status: res.status, statusText: res.statusText, headers: res.headers });
  Object.defineProperties(nova, { url: { value: res.url }, redirected: { value: res.redirected } });
  return nova;
};

const tamMensagem = (d: unknown) => (typeof d === 'string' ? tamTexto(d) : tamCorpo(d));
const WsOriginal = window.WebSocket;
window.WebSocket = class extends WsOriginal {
  constructor(url: string | URL, protocolos?: string | string[]) {
    super(url, protocolos);
    trafego.enviados += tamTexto(String(url)) + 200; // handshake HTTP
    this.addEventListener('message', (e) => (trafego.recebidos += tamMensagem(e.data)));
  }
  send(dados: string | ArrayBufferLike | Blob | ArrayBufferView) {
    trafego.enviados += tamMensagem(dados);
    super.send(dados);
  }
};

/** Total acumulado neste aparelho desde que a contagem começou (guardado, para a Auditoria). */
const CHAVE_TOTAL = 'trafegoTotal';
export const trafegoTotal: { enviados: number; recebidos: number; desde: string } = (() => {
  try {
    const t = JSON.parse(localStorage.getItem(CHAVE_TOTAL) || 'null');
    if (t && typeof t.enviados === 'number' && typeof t.recebidos === 'number' && t.desde) return t;
  } catch {
    /* sem armazenamento */
  }
  return { enviados: 0, recebidos: 0, desde: new Date().toISOString() };
})();
let gravarTotal: ReturnType<typeof setTimeout> | undefined;

/** Bytes trocados desde a última chamada (e zera a contagem); soma no total acumulado. */
export function lerTrafego() {
  const r = { ...trafego };
  trafego.enviados = 0;
  trafego.recebidos = 0;
  if (r.enviados || r.recebidos) {
    trafegoTotal.enviados += r.enviados;
    trafegoTotal.recebidos += r.recebidos;
    gravarTotal ??= setTimeout(() => {
      gravarTotal = undefined;
      try {
        localStorage.setItem(CHAVE_TOTAL, JSON.stringify(trafegoTotal));
      } catch {
        /* sem armazenamento */
      }
    }, 10000);
  }
  return r;
}

/** 1536 → "1,5 KB". */
export function fmtBytes(b: number) {
  if (b < 1024) return `${Math.round(b)} B`;
  const un = ['KB', 'MB', 'GB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < un.length - 1) {
    v /= 1024;
    i++;
  }
  return `${(v < 10 ? v.toFixed(1) : String(Math.round(v))).replace('.', ',')} ${un[i]}`;
}
