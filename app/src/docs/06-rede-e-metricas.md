# Rede e métricas
> O que o app mede, como guarda e como acha o servidor.

## Medições

| Métrica | Como | Intervalo padrão |
|---|---|---|
| Ping do servidor | `GET /api/health` | 5 s |
| Ping da internet | `HEAD` no manifesto do GitHub Pages | 15 s |
| Download / upload | `trafego.ts` soma os bytes de todo fetch e WebSocket | contínuo |
| Sinal do Wi-Fi | Plugin `WifiInfo` | com o ping da internet |

## Do dado ao gráfico

```fluxo
Medição | Ping, bytes trafegados
Por segundo | Memória, últimos 15 min
Por minuto | IndexedDB, 24 h
Por hora | IndexedDB, 31 dias
> período e zoom escolhem a fonte mais fina que cobre a janela
Gráfico de Conexão | Faixas Ping e Dados + mini cards (atual e média)
```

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
