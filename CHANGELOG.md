# Changelog

Mudanças relevantes por versão. Cada versão tem também um registro automático com métricas em [auditoria/INDICE.md](auditoria/INDICE.md). O número da versão é o exibido no título do app.

A numeração foi reiniciada em 29/11/2026, depois da validação da infraestrutura (24 versões, removidas).

## [1] — 29/11/2026
- Base do app: controle de estoque offline, com produtos e movimentos de entrada e saída salvos no aparelho.
- Abas Estoque, Sincronização e Atualizações.
- Indicador de conexão com a internet (Wi-Fi, dados móveis ou sem internet) e ícone de sincronização com estado e contador de pendências.
- Atualizações com tamanho do download, barra de progresso, tempo decorrido e estimado, notas da versão, opção de baixar só no Wi-Fi e histórico de atualizações aplicadas com tempos.
- Busca de produtos, aviso antes de saída que deixa o saldo negativo e indicação do aparelho de origem de cada movimento.
- Pausa da sincronização e teste de conexão com o servidor.
- Servidor de teste para notebook com um clique, versão web do app e simulador de vários aparelhos.
- Atualização automática das funcionalidades, com verificação de integridade (SHA-256) e tela Status.
- Sincronização opcional entre aparelhos por servidor próprio.
- O número de build do Android passa a crescer a cada versão, para que um APK novo instalado por cima seja sempre reconhecido.
- Entrega: instalação manual do APK por cima do atual (mesma chave; os dados são mantidos).
