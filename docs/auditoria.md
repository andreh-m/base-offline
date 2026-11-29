# Auditoria

Cada build gera automaticamente um registro do que mudou, sem intervenção manual. O registro é produzido por `scripts/auditoria.py` durante o pipeline e fica disponível nos seguintes lugares:

| Onde | Formato | Uso |
|---|---|---|
| [`auditoria/INDICE.md`](../auditoria/INDICE.md) | Tabela | Visão geral de todos os builds |
| `auditoria/build-N.md` | Relatório | Detalhes de um build |
| `auditoria/historico.json` | JSON | Análise por ferramentas e planilhas |
| Página da Release `build-N` | Relatório | O mesmo relatório, junto do APK |

Os arquivos de `auditoria/` são versionados pelo próprio pipeline (commits "Auditoria: build N"), o que garante que o histórico não pode ser alterado sem deixar rastro no Git.

## O que é registrado

| Campo | Descrição |
|---|---|
| Build e data | Número sequencial e momento da geração |
| Commit e base | Versão do código e versão com que foi comparada (o build auditado anterior) |
| Commits incluídos | Hash, autor, data e mensagem de cada commit desde o build anterior |
| Arquivos alterados | Cada arquivo, com linhas adicionadas e removidas |
| Entrega | Atualização automática ou novo APK necessário |
| Duração | Tempo do build, do início até os artefatos prontos |
| Tamanhos | Pacote de atualização e APK, com a variação em relação ao build anterior |
| SHA-256 | Impressão digital do pacote e do APK, para verificar integridade |
| Links | Diff completo no GitHub e logs da execução |

## Como auditar

**Saber o que mudou entre duas versões:** abra o relatório do build e use o link "Diff completo", que mostra linha a linha cada alteração.

**Confirmar que um APK é o oficial:** compare o SHA-256 do arquivo com o do relatório.

```bash
sha256sum estoque.apk                         # Linux
shasum -a 256 estoque.apk                     # macOS
Get-FileHash estoque.apk -Algorithm SHA256    # Windows PowerShell
```

**Analisar o histórico em planilha:** baixe `auditoria/historico.json` (também publicado em `https://andreh-m.github.io/base-offline/auditoria/historico.json`) e importe no Excel ou Google Sheets.

**Ver quem mudou o quê:** cada commit registra autor, data e mensagem; o relatório de cada build lista os commits incluídos.

## O que não é registrado

- Quando cada aparelho recebeu uma atualização (não há telemetria; ver [atualizacoes.md](atualizacoes.md#limitações)).
- Alterações nos dados dos usuários (produtos e movimentos). Com o servidor de sincronização ativo, as recusas ficam em `sync_rejeicoes`; uma trilha completa de alterações de dados exigiria uma tabela de histórico no PostgreSQL.
- Builds anteriores ao build 13, quando a auditoria automática começou. O histórico desses builds está reconstruído manualmente no [CHANGELOG](../CHANGELOG.md).
