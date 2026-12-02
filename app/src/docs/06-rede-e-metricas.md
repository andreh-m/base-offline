# Rede e métricas
> O que o app mede, como guarda e como acha o servidor.

## Medições

| Métrica | Como | Intervalo padrão |
|---|---|---|
| Ping do servidor | `GET /api/health` | 1 s |
| Ping da internet | `HEAD` no manifesto do GitHub Pages | 1 s |
| Download / upload | `trafego.ts` soma os bytes de todo fetch e WebSocket | contínuo |
| Sinal do Wi-Fi | Plugin `WifiInfo` | com o ping da internet |

## Do dado ao gráfico

```fluxo
Medição | Ping, bytes trafegados
Por segundo | Memória, últimos 15 min
Por minuto | IndexedDB, 24 h
Por hora | IndexedDB, 31 dias
> período e zoom escolhem a fonte mais fina que cobre a janela
Gráfico de Conexão | Faixas Ping e Dados, cada uma com os mini cards (atual e média) ao lado; período na barra do Monitor
```

## Período único

```fluxo
Botão, datas ou pinça | Muda o zoom do gráfico (conexao.ts)
janelaSelecionada() | Início, fim e nome da janela
Evento periodo-monitor | Tráfego e histórico repintam (histórico espera 400 ms)
GET /api/sincronizacoes?desde&ate | Envios e recebimentos de todos os aparelhos no período
```

| Dado | Resolução no período |
|---|---|
| Gráfico | Segundo (15 min), minuto (24 h), hora (31 dias) |
| Tráfego por categoria | Hora cheia (aviso quando o período tem menos de 2 h) |
| Envios e recebimentos | Exato (cada evento) |
| Por dia | Dias que tocam o período |

## Tráfego por categoria

Aba **Sincronização › Monitor** (`#/sync`): uma tela só, tudo no mesmo período.

```camadas
## Sincronização (ui/sync.ts: duas abas)
Monitor #/sync | monitor.ts: barra de período + os módulos abaixo
Período | Botões m h d s M, datas de/até (31 dias) ou pinça no gráfico
Conexão | conexao.ts: pings e tráfego (gráfico)
Tráfego | trafego.ts: total, por categoria (horas cheias) e por dia
= categoria Sincronização abre o detalhamento
Envios e recebimentos | historico.ts: este aparelho (offline) ou servidor (desde/ate)
Servidor #/sync/servidor | servidor.ts: estado e configuração
## Auditoria
Alterações · Lixeira · Tabelas · Dados | Registros dos dados (não de rede)
```

```fluxo
fetch / WebSocket | trafego.ts envolve antes de qualquer requisição
categoria(url) | Classifica pelo endereço
contar(cat, ↓, ↑) | Soma no total (gráfico) e na categoria
> a cada 1 s (ui.ts)
trafegoDetalhe.ts | Uma linha por hora, 31 dias, IndexedDB
trafegoTotal | Total por categoria desde o início (localStorage)
```

| Categoria | Endereços |
|---|---|
| Sincronização | `/powersync/*`, `/api/upload` |
| Autenticação | `/api/auth/*` |
| Ping do servidor | `/api/health` |
| Ping da internet | Pedido `no-cors` (resposta opaca) |
| Descoberta | `/api/descoberta` |
| Atualizações | Manifestos, `/api/atualizacoes`, GitHub; pacote e APK pelo tamanho do manifesto (download nativo) |
| Auditoria e históricos | `/api/auditoria`, `/api/sincronizacoes` |
| Outros | O resto |

A categoria Sincronização abre os envios e recebimentos: eles são parte do que foi trafegado. O histórico (`historicoSync.ts`) mede só o conteúdo de cada envio e recebimento; a categoria soma também cabeçalhos, tokens de controle e a conexão aberta, por isso é maior.

| Fora da contagem | Por quê |
|---|---|
| TCP, IP, TLS | Abaixo da camada web (≈ 5–15% a mais) |
| Cabeçalhos do WebView | Acrescentados pelo sistema, invisíveis ao app |
| Resposta do ping da internet | Opaca (`no-cors`) |
| Verificação em segundo plano | Nativa (Java), com o app fechado |
| Sincronização na versão web | Roda num worker |

## Descoberta do servidor

```fluxo
Gatilho | Abrir sem servidor, ou 3 pings sem resposta (no máx. a cada 2 min)
Servidores já usados | Endereço exato
Sub-rede do aparelho | IP pelo plugin WifiInfo (APK v33+)
Sub-redes conhecidas e comuns | Só sem o IP do aparelho
> GET /api/descoberta nas portas 8090 e 80, 48 em paralelo
Servidor encontrado | Troca o endereço e reconecta
```

## Ícone do topo

| Ping | Barras |
|---|---|
| < 100 ms | 4 |
| < 250 ms | 3 |
| < 500 ms | 2 |
| ≥ 500 ms | 1 |
| sem resposta | 0 |
