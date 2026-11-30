import type {
  CommonPowerSyncDatabase,
  PowerSyncBackendConnector,
  PowerSyncCredentials
} from '@powersync/web';
import { config } from '../config';
import { registrarSync } from '../historicoSync';

export interface Rejeicao {
  table: string;
  id: string;
  op: string;
  motivo: string;
}

/** Liga o PowerSync à API: busca token e envia a fila de alterações locais. */
export class Connector implements PowerSyncBackendConnector {
  private token: string | null = null;

  constructor(private aoRejeitar: (r: Rejeicao[]) => void = () => {}) {}

  private async pedirToken(): Promise<string> {
    // Modo chave: APP_KEY. Modo usuário (nuvem): chave de renovação recebida no login
    const res = await fetch(`${config.servidor}/api/auth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ app_key: config.appKey || undefined, renovacao: config.renovacao || undefined, device_id: config.dispositivo })
    });
    if (res.status === 401) {
      const { erro, login } = (await res.json().catch(() => ({}))) as { erro?: string; login?: boolean };
      if (login && config.renovacao) config.sair(); // acesso revogado: pede login de novo
      throw new Error(erro ?? 'Chave do app recusada pelo servidor');
    }
    if (res.status === 429) throw new Error('Muitas tentativas; aguarde alguns minutos');
    if (!res.ok) throw new Error(`Servidor respondeu ${res.status} ao pedir token`);
    const { token } = await res.json();
    this.token = token;
    return token;
  }

  /** Login (modo usuário): guarda a chave de renovação, nunca a senha. */
  async entrar(usuario: string, senha: string): Promise<void> {
    const res = await fetch(`${config.servidor}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ usuario, senha, device_id: config.dispositivo }),
      signal: AbortSignal.timeout(15000)
    });
    const j = (await res.json().catch(() => ({}))) as { erro?: string; renovacao?: string; usuario?: string; token?: string };
    if (!res.ok || !j.renovacao) throw new Error(j.erro ?? `Servidor respondeu ${res.status}`);
    config.entrou(j.usuario ?? usuario, j.renovacao);
    this.token = j.token ?? null;
  }

  /** GET autenticado na API do servidor (ex.: auditoria). Renova o token se expirou. */
  async consultar<T>(caminho: string): Promise<T> {
    if (!config.completa) throw new Error('Servidor não configurado');
    const pedir = async (token: string) =>
      fetch(`${config.servidor}${caminho}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    let res = await pedir(this.token ?? (await this.pedirToken()));
    if (res.status === 401) res = await pedir(await this.pedirToken());
    if (!res.ok) throw new Error(`Servidor respondeu ${res.status}`);
    return (await res.json()) as T;
  }

  /** POST autenticado (JSON) na API do servidor. Renova o token se expirou. */
  async postar<T>(caminho: string, corpo: unknown): Promise<T> {
    if (!config.completa) throw new Error('Servidor não configurado');
    const texto = JSON.stringify(corpo);
    const pedir = async (token: string) =>
      fetch(`${config.servidor}${caminho}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: texto,
        signal: AbortSignal.timeout(15000)
      });
    let res = await pedir(this.token ?? (await this.pedirToken()));
    if (res.status === 401) res = await pedir(await this.pedirToken());
    if (!res.ok) throw new Error(`Servidor respondeu ${res.status}`);
    return (await res.json()) as T;
  }

  async fetchCredentials(): Promise<PowerSyncCredentials | null> {
    if (!config.completa) return null;
    // O Caddy encaminha /powersync para o serviço de sincronização (ver Caddyfile)
    return { endpoint: `${config.servidor}/powersync`, token: await this.pedirToken() };
  }

  async uploadData(db: CommonPowerSyncDatabase): Promise<void> {
    const transacao = await db.getNextCrudTransaction();
    if (!transacao) return;

    const batch = transacao.crud.map((op) => ({
      op: op.op,
      table: op.table,
      id: op.id,
      data: op.opData
    }));

    const corpo = JSON.stringify({ batch });
    const enviar = async (token: string) =>
      fetch(`${config.servidor}/api/upload`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: corpo
      });

    let res = await enviar(this.token ?? (await this.pedirToken()));
    if (res.status === 401) res = await enviar(await this.pedirToken());

    // Qualquer erro aqui faz o PowerSync tentar de novo em alguns segundos, sem perder nada
    if (!res.ok) throw new Error(`Envio falhou: ${res.status}`);

    const resposta = await res.text();
    const { rejeitadas = [] } = JSON.parse(resposta || '{}') as { rejeitadas?: Rejeicao[] };
    if (rejeitadas.length) this.aoRejeitar(rejeitadas);
    // Log de sincronização: bytes do lote enviado (e da resposta) e quantas alterações
    const tam = (s: string) => new TextEncoder().encode(s).byteLength;
    registrarSync({ tipo: 'enviado', bytes: tam(corpo) + tam(resposta), ops: batch.length, recusadas: rejeitadas.length });

    // Recusadas também saem da fila: o aparelho volta ao estado do servidor no próximo sync
    await transacao.complete();
  }
}
