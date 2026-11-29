# Changelog

Mudanças relevantes por versão. A partir do build 13, cada versão tem também um registro automático com métricas em [auditoria/INDICE.md](auditoria/INDICE.md). O número da versão é o número do build exibido no app.

## [18] — 28/11/2026
- Tela **Status**: versão instalada e mais recente, situação da atualização, última verificação e erro, com os botões "Verificar agora" e "Atualizar agora".
- Aviso de versão nova pronta na tela inicial, com aplicação em um toque.
- Verificação de atualização também ao voltar para o app e a cada 30 minutos.
- Builds 15 a 17 cancelados automaticamente durante esta publicação.
- Entrega: atualização automática.

## [14] — 28/11/2026
- Título da tela inicial passa a mostrar a versão, como "Meu Estoque (v14)".
- Entrega: atualização automática.

## [13] — 28/11/2026
- Documentação técnica (`docs/`) e trilha de auditoria automática por build (`auditoria/`, `scripts/auditoria.py`).
- Releases passam a trazer o relatório de auditoria da versão.
- Entrega: atualização automática.

## [12] — 28/11/2026
- Título da tela inicial alterado para "Meu Estoque", como teste da atualização automática.
- Entrega: atualização automática (primeira versão entregue sem reinstalar).

## [11] — 28/11/2026
- Atualização automática das funcionalidades (`@capgo/capacitor-updater` + GitHub Pages).
- Exibição da versão do app na tela Sincronização.
- Repositório tornado público (ver DT-04).
- Builds em sequência passam a cancelar os anteriores.
- Entrega: **novo APK** (última instalação necessária).
- Builds 6 a 10 foram cancelados automaticamente durante esta publicação.

## [5] — 28/11/2026
- Cada build passa a ser publicado como Release, com link fixo para o APK mais recente.
- APK: 16,1 MB.
- Entrega: novo APK.

## [4] — 28/11/2026
- Aviso "não enviado" deixa de aparecer quando a sincronização está desativada.
- Entrega: novo APK.

## [3] — 28/11/2026
- App abre direto na lista de produtos, sem exigir configuração; sincronização torna-se opcional.
- Entrega: novo APK.

## [2] — 28/11/2026
- Primeiro APK instalável, assinado com chave de teste gerada pelo pipeline.

## [1] — 28/11/2026
- Primeiro build; falhou na assinatura por falta de chave, como esperado.
