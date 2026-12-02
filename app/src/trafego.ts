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

/** Para onde vai cada byte (tela Tráfego). A ordem é a da lista. */
export const CATEGORIAS = {
  sync: { nome: 'Sincronização', detalhe: 'Stream do PowerSync e envio da fila' },
  auth: { nome: 'Autenticação', detalhe: 'Tokens e login' },
  ping: { nome: 'Ping do servidor', detalhe: '/api/health' },
  internet: { nome: 'Ping da internet', detalhe: 'Só o pedido (resposta opaca)' },
  descoberta: { nome: 'Descoberta', detalhe: 'Busca do servidor na rede' },
  atualizacoes: { nome: 'Atualizações', detalhe: 'Manifestos, pacotes e APK' },
  auditoria: { nome: 'Auditoria e históricos', detalhe: 'Consultas e envio do histórico de sincronização' },
  outros: { nome: 'Outros', detalhe: 'Demais requisições' }
} as const;
export type Categoria = keyof typeof CATEGORIAS;
export const ORDEM_CATEGORIAS = Object.keys(CATEGORIAS) as Categoria[];
/** [recebidos, enviados] por categoria desde a última leitura. */
const porCategoria = {} as Partial<Record<Categoria, [number, number]>>;

/** Classifica a requisição pelo endereço. */
export function categoria(url: string, semCors = false): Categoria {
  if (url.includes('/powersync/') || url.includes('/api/upload')) return 'sync';
  if (url.includes('/api/auth/')) return 'auth';
  if (url.includes('/api/health')) return 'ping';
  if (url.includes('/api/descoberta')) return 'descoberta';
  if (url.includes('/api/atualizacoes') || url.includes('latest.json') || url.includes('github')) return 'atualizacoes';
  if (url.includes('/api/sincronizacoes') || url.includes('/api/auditoria')) return 'auditoria';
  if (semCors) return 'internet';
  return 'outros';
}

/** Soma bytes no total e na categoria. */
export function contar(cat: Categoria, recebidos: number, enviados: number) {
  trafego.recebidos += recebidos;
  trafego.enviados += enviados;
  const c = (porCategoria[cat] ??= [0, 0]);
  c[0] += recebidos;
  c[1] += enviados;
}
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
  const cat = categoria(url, (init?.mode ?? (entrada instanceof Request ? entrada.mode : undefined)) === 'no-cors');
  contar(cat, 0, tamTexto(url) + tamCabecalhos(cab) + 16 + tamCorpo(init?.body));
  const res = await fetchOriginal(entrada, init);
  contar(cat, tamCabecalhos(res.headers) + 16, 0);
  if (!res.body || res.type === 'opaque' || res.type === 'opaqueredirect') return res;
  // Conta o corpo conforme chega (serve também para o stream contínuo da sincronização)
  const ehSync = url.includes('/powersync/');
  const contador = new TransformStream<Uint8Array, Uint8Array>({
    transform(pedaco, ctrl) {
      contar(cat, pedaco.byteLength, 0);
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
    const cat = categoria(String(url));
    this.categoria = cat;
    contar(cat, 0, tamTexto(String(url)) + 200); // handshake HTTP
    this.addEventListener('message', (e) => {
      const n = tamMensagem(e.data);
      contar(cat, n, 0);
      if (cat === 'sync') recebidosSync.bytes += n;
    });
  }
  categoria: Categoria;
  send(dados: string | ArrayBufferLike | Blob | ArrayBufferView) {
    contar(this.categoria, 0, tamMensagem(dados));
    super.send(dados);
  }
};

/** Total acumulado neste aparelho desde que a contagem começou (guardado, para a Auditoria). */
const CHAVE_TOTAL = 'trafegoTotal';
export const trafegoTotal: {
  enviados: number;
  recebidos: number;
  desde: string;
  /** [recebidos, enviados] por categoria; existe a partir da versão com o detalhamento. */
  categorias: Partial<Record<Categoria, [number, number]>>;
  categoriasDesde: string;
} = (() => {
  const agora = new Date().toISOString();
  try {
    const t = JSON.parse(localStorage.getItem(CHAVE_TOTAL) || 'null');
    if (t && typeof t.enviados === 'number' && typeof t.recebidos === 'number' && t.desde) {
      return { categorias: {}, categoriasDesde: agora, ...t };
    }
  } catch {
    /* sem armazenamento */
  }
  return { enviados: 0, recebidos: 0, desde: agora, categorias: {}, categoriasDesde: agora };
})();
let gravarTotal: ReturnType<typeof setTimeout> | undefined;

/** Bytes trocados desde a última chamada (e zera a contagem); soma no total acumulado. */
export function lerTrafego() {
  const r = { ...trafego, categorias: { ...porCategoria } };
  trafego.enviados = 0;
  trafego.recebidos = 0;
  for (const k of Object.keys(porCategoria) as Categoria[]) delete porCategoria[k];
  if (r.enviados || r.recebidos) {
    trafegoTotal.enviados += r.enviados;
    trafegoTotal.recebidos += r.recebidos;
    for (const [k, [d, u]] of Object.entries(r.categorias) as [Categoria, [number, number]][]) {
      const t = (trafegoTotal.categorias[k] ??= [0, 0]);
      t[0] += d;
      t[1] += u;
    }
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
