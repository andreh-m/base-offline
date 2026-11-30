# Visão geral

Aplicativo de **controle de estoque offline-first** para Android. Funciona sem internet; quando há um servidor configurado, troca as alterações com ele e com os outros aparelhos.

## Duas camadas

| Camada | O que contém | Como muda |
|---|---|---|
| **Nativa (APK)** | Capacitor 8, SQLite nativo, plugins próprios (Wi-Fi, instalador de APK, verificação em segundo plano) e o plugin de atualização (Capgo) | Só instalando um APK novo |
| **Web** | Toda a interface e as regras (TypeScript, sem framework) | Atualização automática, sem reinstalar |

A maior parte das mudanças é só da camada web. Mudanças em `app/package.json`, `app/capacitor.config.ts`, `app/android/` ou `app/nativo/` exigem APK (o pipeline detecta e marca a versão como **exige APK**).

## Telas

- **Estoque**: produtos, busca, cadastro e movimentos (entradas e saídas). O saldo é a soma dos movimentos não excluídos.
- **Sincronização**: estado da sincronização, servidor, histórico de envios e recebimentos (com bytes) e o cartão **Conexão** (ping, internet, dados trafegados).
- **Auditoria** (menu do perfil): Alterações, Sincronizações, Lixeira, Tabelas e Dados.
- **Atualizações** (menu do perfil): versão instalada, versão nova, download e histórico.
- **Documentação** (menu do perfil): este texto.

## Ícone do topo

Barras de sinal pelo **ping do servidor**: 4 barras abaixo de 100 ms, 3 até 250 ms, 2 até 500 ms, 1 acima disso e nenhuma sem resposta. A cor segue a qualidade (verde, amarelo, vermelho; cinza sem medição). Tocar abre a Sincronização.
