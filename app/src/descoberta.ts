/**
 * Descoberta automática do servidor na rede local.
 *
 * O WebView não informa o IP do aparelho, então a busca segue uma ordem de prioridade:
 * 1. servidores já usados por este aparelho (endereço exato);
 * 2. as sub-redes desses servidores (x.y.z.1–254);
 * 3. sub-redes comuns de roteadores e hotspots.
 * Com o IP do aparelho (APK v33+), varre primeiro a sub-rede dele e dispensa as comuns.
 * Em cada endereço tenta GET /api/descoberta (resposta { servico: 'base-offline' }), nas portas
 * conhecidas (8090 primeiro, depois 80). Para no primeiro que responder.
 */
const CHAVE_CONHECIDOS = 'servidoresConhecidos';
const PORTAS = [8090, 80];
const SUBREDES_COMUNS = ['192.168.1', '192.168.0', '192.168.15', '192.168.100', '192.168.2', '10.0.0', '192.168.137', '192.168.43', '172.20.10', '10.0.1'];
const SIMULTANEAS = 48;
const TIMEOUT_MS = 1200;

function lerConhecidos(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_CONHECIDOS) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Guarda um servidor que respondeu (os mais recentes primeiro, até 5). */
export function lembrarServidor(url: string) {
  if (!url) return;
  const lista = [url, ...lerConhecidos().filter((u) => u !== url)].slice(0, 5);
  try {
    localStorage.setItem(CHAVE_CONHECIDOS, JSON.stringify(lista));
  } catch {
    /* sem armazenamento */
  }
}

/** Responde como servidor deste app? */
export async function ehServidor(url: string, timeoutMs = TIMEOUT_MS, signal?: AbortSignal): Promise<boolean> {
  try {
    const sinais = [AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])];
    const r = await fetch(`${url}/api/descoberta`, { cache: 'no-store', signal: AbortSignal.any(sinais) });
    if (!r.ok) return false;
    const j = await r.json();
    return j?.servico === 'base-offline';
  } catch {
    return false;
  }
}

const urlDe = (host: string, porta: number) => (porta === 80 ? `http://${host}` : `http://${host}:${porta}`);

function subredeDe(url: string): string | null {
  try {
    const m = new URL(url).hostname.match(/^(\d+\.\d+\.\d+)\.\d+$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function portaDe(url: string): number | null {
  try {
    const u = new URL(url);
    return u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
  } catch {
    return null;
  }
}

let buscaAtual: Promise<string | null> | null = null;

/**
 * Procura o servidor na rede. `atual` (o endereço configurado) entra como primeiro candidato.
 * Devolve a URL encontrada ou null.
 */
export function procurarServidor(atual = '', aoProgredir?: (feitos: number, total: number) => void, ipAparelho = ''): Promise<string | null> {
  buscaAtual ??= (async () => {
    const conhecidos = [...new Set([atual, ...lerConhecidos()].filter(Boolean))];
    const portas = [...new Set([...conhecidos.map(portaDe).filter((p): p is number => p != null && p !== 443), ...PORTAS])];
    const subredes = [...new Set([...conhecidos.map(subredeDe).filter((s): s is string => Boolean(s)), ...SUBREDES_COMUNS])];
    // Com o IP do aparelho (plugin de Wi-Fi, APK v33+), a sub-rede dele vem primeiro e as comuns saem
    const daRede = ipAparelho.match(/^(d+.d+.d+).d+$/)?.[1];
    if (daRede) subredes.splice(0, subredes.length, daRede, ...subredes.filter((x) => x !== daRede && conhecidos.some((c) => subredeDe(c) === x)));
    const proprias = new Set([...(daRede ? [daRede] : []), ...conhecidos.map(subredeDe).filter(Boolean)]);

    // Ordem: conhecidos → sub-redes conhecidas (todas as portas) → sub-redes comuns, porta a porta
    const candidatos: string[] = [...conhecidos];
    for (const s of subredes.filter((x) => proprias.has(x))) for (const p of portas) for (let i = 1; i < 255; i++) candidatos.push(urlDe(`${s}.${i}`, p));
    for (const p of portas) for (const s of subredes.filter((x) => !proprias.has(x))) for (let i = 1; i < 255; i++) candidatos.push(urlDe(`${s}.${i}`, p));
    const fila = [...new Set(candidatos)];

    const parar = new AbortController();
    let achado: string | null = null;
    let feitos = 0;
    let proximo = 0;
    const trabalhador = async () => {
      while (!achado && proximo < fila.length) {
        const url = fila[proximo++];
        if (await ehServidor(url, TIMEOUT_MS, parar.signal)) {
          achado ??= url;
          parar.abort();
        }
        aoProgredir?.(++feitos, fila.length);
      }
    };
    await Promise.all(Array.from({ length: SIMULTANEAS }, trabalhador));
    if (achado) lembrarServidor(achado);
    return achado;
  })().finally(() => (buscaAtual = null));
  return buscaAtual;
}
