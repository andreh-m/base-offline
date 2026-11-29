#!/usr/bin/env python3
"""
Gera o registro de auditoria de um build (executado pelo GitHub Actions).

Para cada build, registra: commits incluídos, arquivos alterados (linhas +/-),
tamanho e SHA-256 dos artefatos, duração do build, tipo de entrega
(atualização automática ou novo APK) e o link do diff completo.

Saídas (versionadas no repositório, pasta auditoria/):
  historico.json   registro estruturado de todos os builds (para ferramentas)
  build-N.md       relatório legível do build N
  INDICE.md        tabela com todos os builds, do mais recente ao mais antigo
E também relatorio.md na raiz, usado como descrição da Release.
"""
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import subprocess
import time
from zoneinfo import ZoneInfo

FUSO = ZoneInfo("America/Sao_Paulo")
IGNORAR = [":(exclude)auditoria", ":(exclude)relatorio.md"]
# Mudanças nestes caminhos exigem reinstalar o APK (código nativo/plugins/configuração)
NATIVO = re.compile(r"^app/(package\.json|capacitor\.config\.ts|android/)")


def sh(*args: str) -> str:
    return subprocess.run(args, capture_output=True, text=True, check=True).stdout.strip()


def sha256(caminho: pathlib.Path) -> str:
    h = hashlib.sha256()
    with caminho.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def tamanho(n: int | None) -> str:
    if n is None:
        return "—"
    if n >= 1 << 20:
        return f"{n / (1 << 20):.2f} MB"
    return f"{n / 1024:.1f} KB"


def delta(atual: int | None, anterior: int | None) -> str:
    if atual is None or anterior is None:
        return ""
    d = atual - anterior
    sinal = "+" if d >= 0 else "−"
    return f" ({sinal}{tamanho(abs(d))} vs. build anterior)"


def duracao(seg: int) -> str:
    return f"{seg // 60} min {seg % 60:02d} s"


def main() -> None:
    n = int(os.environ["BUILD"])
    commit = os.environ["GITHUB_SHA"]
    repo = os.environ["GITHUB_REPOSITORY"]
    run_url = f"{os.environ['GITHUB_SERVER_URL']}/{repo}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    inicio = int(os.environ["INICIO"])

    pasta = pathlib.Path("auditoria")
    pasta.mkdir(exist_ok=True)
    arq_hist = pasta / "historico.json"
    historico = json.loads(arq_hist.read_text(encoding="utf-8")) if arq_hist.exists() else []
    anterior = historico[-1] if historico else None

    # Ponto de comparação: o último build auditado; senão, a última Release anterior
    if anterior:
        base = anterior["commit"]
    else:
        tags = sorted(
            (t for t in sh("git", "tag", "--list", "build-*").split() if int(t.split("-")[1]) < n),
            key=lambda t: int(t.split("-")[1]),
        )
        base = sh("git", "rev-list", "-n1", tags[-1]) if tags else sh("git", "rev-list", "--max-parents=0", "HEAD")

    arquivos = []
    for linha in sh("git", "diff", "--numstat", base, commit, "--", ".", *IGNORAR).splitlines():
        add, rem, caminho = linha.split("\t", 2)
        arquivos.append({
            "arquivo": caminho,
            "linhas_adicionadas": None if add == "-" else int(add),
            "linhas_removidas": None if rem == "-" else int(rem),
        })

    commits = []
    formato = "%H%x1f%an%x1f%aI%x1f%s"
    for linha in sh("git", "log", f"--format={formato}", f"{base}..{commit}", "--", ".", *IGNORAR).splitlines():
        h, autor, data, msg = linha.split("\x1f")
        commits.append({"commit": h, "autor": autor, "data": data, "mensagem": msg})

    bundle = pathlib.Path(f"pages/bundle-{n}.zip")
    apk = pathlib.Path("app/estoque.apk")
    exige_apk = any(NATIVO.match(a["arquivo"]) for a in arquivos)
    agora = int(time.time())

    registro = {
        "build": n,
        "data_utc": dt.datetime.fromtimestamp(agora, dt.timezone.utc).isoformat(timespec="seconds"),
        "commit": commit,
        "commit_base": base,
        "entrega": "novo_apk" if exige_apk else "atualizacao_automatica",
        "duracao_segundos": agora - inicio,
        "bundle_bytes": bundle.stat().st_size if bundle.exists() else None,
        "bundle_sha256": sha256(bundle) if bundle.exists() else None,
        "apk_bytes": apk.stat().st_size if apk.exists() else None,
        "apk_sha256": sha256(apk) if apk.exists() else None,
        "linhas_adicionadas": sum(a["linhas_adicionadas"] or 0 for a in arquivos),
        "linhas_removidas": sum(a["linhas_removidas"] or 0 for a in arquivos),
        "arquivos": arquivos,
        "commits": commits,
        "execucao": run_url,
        "diff": f"https://github.com/{repo}/compare/{base[:12]}...{commit[:12]}",
    }

    data_local = dt.datetime.fromtimestamp(agora, FUSO).strftime("%d/%m/%Y %H:%M")
    entrega = (
        "**Novo APK necessário** (mudança em código nativo, plugins ou configuração do app)"
        if exige_apk
        else "**Atualização automática** (chega aos aparelhos sem reinstalar)"
    )
    linhas_arquivos = "\n".join(
        f"| `{a['arquivo']}` | {'—' if a['linhas_adicionadas'] is None else '+' + str(a['linhas_adicionadas'])} "
        f"| {'—' if a['linhas_removidas'] is None else '−' + str(a['linhas_removidas'])} |"
        for a in arquivos
    ) or "| (nenhum arquivo alterado) | | |"
    linhas_commits = "\n".join(
        f"- `{c['commit'][:7]}` {c['mensagem']} ({c['autor']}, "
        f"{dt.datetime.fromisoformat(c['data']).astimezone(FUSO).strftime('%d/%m/%Y %H:%M')})"
        for c in commits
    ) or "- (nenhum commit novo; build executado manualmente)"

    relatorio = f"""# Build {n}

| Item | Valor |
|---|---|
| Data | {data_local} (horário de Brasília) |
| Commit | `{commit[:12]}` |
| Comparado com | `{base[:12]}` |
| Entrega | {entrega} |
| Duração do build | {duracao(registro['duracao_segundos'])} |
| Pacote de atualização | {tamanho(registro['bundle_bytes'])}{delta(registro['bundle_bytes'], anterior and anterior.get('bundle_bytes'))} |
| APK | {tamanho(registro['apk_bytes'])}{delta(registro['apk_bytes'], anterior and anterior.get('apk_bytes'))} |
| Linhas | +{registro['linhas_adicionadas']} / −{registro['linhas_removidas']} em {len(arquivos)} arquivo(s) |

## Commits incluídos

{linhas_commits}

## Arquivos alterados

| Arquivo | Adicionadas | Removidas |
|---|---|---|
{linhas_arquivos}

## Integridade dos artefatos (SHA-256)

- Pacote de atualização `bundle-{n}.zip`: `{registro['bundle_sha256'] or '—'}`
- APK `estoque.apk`: `{registro['apk_sha256'] or '—'}`

## Links

- Diff completo: {registro['diff']}
- Execução do build (logs): {run_url}
"""

    historico.append(registro)
    arq_hist.write_text(json.dumps(historico, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (pasta / f"build-{n}.md").write_text(relatorio, encoding="utf-8")
    pathlib.Path("relatorio.md").write_text(relatorio, encoding="utf-8")

    linhas_indice = []
    for r in reversed(historico):
        quando = dt.datetime.fromisoformat(r["data_utc"]).astimezone(FUSO).strftime("%d/%m/%Y %H:%M")
        tipo = "Novo APK" if r["entrega"] == "novo_apk" else "Automática"
        linhas_indice.append(
            f"| [{r['build']}](build-{r['build']}.md) | {quando} | {tipo} | {len(r['arquivos'])} "
            f"| +{r['linhas_adicionadas']} / −{r['linhas_removidas']} | {tamanho(r['bundle_bytes'])} "
            f"| {tamanho(r['apk_bytes'])} | {duracao(r['duracao_segundos'])} |"
        )
    (pasta / "INDICE.md").write_text(
        "# Índice de auditoria\n\n"
        "Gerado automaticamente a cada build. Não edite à mão. Detalhes em [docs/auditoria.md](../docs/auditoria.md).\n\n"
        "| Build | Data (Brasília) | Entrega | Arquivos | Linhas | Pacote | APK | Duração |\n"
        "|---|---|---|---|---|---|---|---|\n" + "\n".join(linhas_indice) + "\n",
        encoding="utf-8",
    )
    print(relatorio)


if __name__ == "__main__":
    main()
