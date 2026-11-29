# Build 23

| Item | Valor |
|---|---|
| Data | 28/11/2026 23:20 (horário de Brasília) |
| Commit | `5a0e54904d1a` |
| Comparado com | `1a6176f214b0` |
| Entrega | **Atualização automática** (chega aos aparelhos sem reinstalar) |
| Duração do build | 2 min 12 s |
| Pacote de atualização | 2.97 MB (+0.0 KB vs. build anterior) |
| APK | 17.20 MB (+0.0 KB vs. build anterior) |
| Linhas | +10 / −3 em 2 arquivo(s) |

## Commits incluídos

- `5a0e549` Pipeline: publica o checksum SHA-256 do pacote no latest.json (andreh-m, 28/11/2026 23:18)
- `e43b415` Corrige atualização: envia o checksum SHA-256 exigido pelo plugin (andreh-m, 28/11/2026 23:17)

## Arquivos alterados

| Arquivo | Adicionadas | Removidas |
|---|---|---|
| `.github/workflows/apk.yml` | +2 | −1 |
| `app/src/atualizacao.ts` | +8 | −2 |

## Integridade dos artefatos (SHA-256)

- Pacote de atualização `bundle-23.zip`: `91882c9e1856c73b07c7d2ddd5f0078a07fff13ca6b4c2b87a87c305c6bf7bf1`
- APK `estoque.apk`: `2861851738b07f9dac17ab108507647944b272484cfb50d6f06a0f44cab53385`

## Links

- Diff completo: https://github.com/andreh-m/base-offline/compare/1a6176f214b0...5a0e54904d1a
- Execução do build (logs): https://github.com/andreh-m/base-offline/actions/runs/46215142511
