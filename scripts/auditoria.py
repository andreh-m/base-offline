#!/usr/bin/env python3
"""
Gera o registro de auditoria de um build (executado pelo GitHub Actions).

Para cada build, registra: commits incluídos, arquivos alterados (linhas +/-),
tamanho e SHA-256 dos artefatos, duração do build, tipo de entrega
(atualização automática ou novo APK) e o link do diff completo.

Saídas (versionadas no repositório, pasta auditoria/):
  historico.json   registro estruturado de todos os builds (para ferramentas)
  vN.md            relatório legível da versão N
  INDICE.md        tabela com todos os builds, do mais recente ao mais antigo
E também relatorio.md na raiz (descrição da Release) e pages/latest.json (manifesto lido pelo app).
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
# Hash padrão do Git para uma árvore vazia: base de comparação da primeira versão
ARVORE_VAZIA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
NATIVO = re.compile(r"^app/(package\.json|capacitor\.config\.ts|android/|nativo/)")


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

    # Ponto de comparação: o último build auditado; senão, a última Release anterior (tag vN).
    # Sem nenhum dos dois, é a primeira versão: compara com o repositório vazio.
    if anterior:
        base = anterior["commit"]
    else:
        tags = sorted(
            (t for t in sh("git", "tag", "--list", "v*").split() if t[1:].isdigit() and int(t[1:]) < n),
            key=lambda t: int(t[1:]),
        )
        base = sh("git", "rev-list", "-n1", tags[-1]) if tags else None
    primeira = base is None
    base_diff = ARVORE_VAZIA if primeira else base

    arquivos = []
    for linha in sh("git", "diff", "--numstat", base_diff, commit, "--", ".", *IGNORAR).splitlines():
        add, rem, caminho = linha.split("\t", 2)
        arquivos.append({
            "arquivo": caminho,
            "linhas_adicionadas": None if add == "-" else int(add),
            "linhas_removidas": None if rem == "-" else int(rem),
        })

    commits = []
    formato = "%H%x1f%an%x1f%aI%x1f%s"
    intervalo = ["-1", commit] if primeira else [f"{base}..{commit}"]
    for linha in sh("git", "log", f"--format={formato}", *intervalo, "--", ".", *IGNORAR).splitlines():
        h, autor, data, msg = linha.split("\x1f")
        commits.append({"commit": h, "autor": autor, "data": data, "mensagem": msg})

    bundle = pathlib.Path(f"pages/bundle-{n}.zip")
    apk = pathlib.Path("app/estoque.apk")
    exige_apk = primeira or any(NATIVO.match(a["arquivo"]) for a in arquivos)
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
        "diff": f"https://github.com/{repo}/tree/{commit[:12]}" if primeira else f"https://github.com/{repo}/compare/{base[:12]}...{commit[:12]}",
    }

    data_local = dt.datetime.fromtimestamp(agora, FUSO).strftime("%d/%m/%Y %H:%M")
    entrega = (
        "**Primeira versão** (instalação do APK)"
        if primeira
        else "**Novo APK necessário** (mudança em código nativo, plugins ou configuração do app)"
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

    relatorio = f"""# Estoque v{n}

| Item | Valor |
|---|---|
| Data | {data_local} (horário de Brasília) |
| Commit | `{commit[:12]}` |
| Comparado com | {"— (primeira versão)" if primeira else f"`{base[:12]}`"} |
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
- APK `estoque.apk`: `{registro['apk_sha256'] or '—'}`{f" (reaproveitado da {os.environ['APK_REAPROVEITADO']}: sem mudança nativa, recebe esta versão pela atualização automática)" if os.environ.get('APK_REAPROVEITADO') else ''}

## Links

- {"Código desta versão" if primeira else "Diff completo"}: {registro['diff']}
- Execução do build (logs): {run_url}
"""

    historico.append(registro)

    # Manifesto lido pelo app: versão nova, tamanho, checksum, notas e histórico recente
    def info(r: dict) -> dict:
        return {
            "version": str(r["build"]),
            "data": r["data_utc"],
            "tamanho": r["bundle_bytes"],
            "exige_apk": r["entrega"] == "novo_apk",
            "notas": [c["mensagem"] for c in r["commits"]][:8],
        }

    if bundle.exists():
        manifesto = {
            **info(registro),
            "url": f"{os.environ.get('URL_PACOTES', 'https://andreh-m.github.io/base-offline')}/{bundle.name}",
            "checksum": registro["bundle_sha256"],
            # APK da versão, para o app baixar e instalar sozinho quando a versão exige APK novo
            "apk_url": f"https://github.com/{os.environ.get('GITHUB_REPOSITORY', 'andreh-m/base-offline')}/releases/download/v{registro['build']}/estoque.apk",
            "apk_sha256": registro["apk_sha256"],
            "apk_tamanho": registro["apk_bytes"],
            "historico": [info(r) for r in reversed(historico[-10:])],
        }
        (bundle.parent / "latest.json").write_text(json.dumps(manifesto, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    arq_hist.write_text(json.dumps(historico, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (pasta / f"v{n}.md").write_text(relatorio, encoding="utf-8")
    pathlib.Path("relatorio.md").write_text(relatorio, encoding="utf-8")

    linhas_indice = []
    for r in reversed(historico):
        quando = dt.datetime.fromisoformat(r["data_utc"]).astimezone(FUSO).strftime("%d/%m/%Y %H:%M")
        tipo = "Primeira versão" if r["commit_base"] is None else "Novo APK" if r["entrega"] == "novo_apk" else "Automática"
        linhas_indice.append(
            f"| [v{r['build']}](v{r['build']}.md) | {quando} | {tipo} | {len(r['arquivos'])} "
            f"| +{r['linhas_adicionadas']} / −{r['linhas_removidas']} | {tamanho(r['bundle_bytes'])} "
            f"| {tamanho(r['apk_bytes'])} | {duracao(r['duracao_segundos'])} |"
        )
    (pasta / "INDICE.md").write_text(
        "# Índice de auditoria\n\n"
        "Gerado automaticamente a cada build. Não edite à mão. Detalhes em [docs/auditoria.md](../docs/auditoria.md).\n\n"
        "| Versão | Data (Brasília) | Entrega | Arquivos | Linhas | Pacote | APK | Duração |\n"
        "|---|---|---|---|---|---|---|---|\n" + "\n".join(linhas_indice) + "\n",
        encoding="utf-8",
    )
    print(relatorio)


if __name__ == "__main__":
    main()
