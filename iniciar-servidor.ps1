# Sobe o servidor de teste no notebook (Windows): banco, sincronização, API e versão web do app.
# Uso: dê dois cliques em iniciar-servidor.cmd (ou rode este arquivo no PowerShell).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Sair([string]$msg) {
  Write-Host ""
  Write-Host $msg -ForegroundColor Red
  Read-Host "Pressione Enter para sair"
  exit 1
}
function BytesAleatorios([int]$n) {
  $b = New-Object byte[] $n
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return $b
}

Write-Host "== Servidor de teste do Estoque ==" -ForegroundColor Cyan

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Sair "Docker não encontrado. Instale o Docker Desktop (https://www.docker.com/products/docker-desktop/), abra-o e rode este script de novo."
}
docker info *> $null
if ($LASTEXITCODE -ne 0) { Sair "O Docker Desktop não está aberto. Abra-o, espere ficar pronto e rode este script de novo." }

# Gera o .env com segredos aleatórios na primeira execução
if (-not (Test-Path .env)) {
  $senha = -join ((BytesAleatorios 16) | ForEach-Object { $_.ToString('x2') })
  $jwt = [Convert]::ToBase64String((BytesAleatorios 48)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  $chave = -join ((BytesAleatorios 8) | ForEach-Object { $_.ToString('x2') })
  @("POSTGRES_PASSWORD=$senha", "JWT_SECRET=$jwt", "APP_KEY=$chave", "SITE_ADDRESS=:80", "PORTA=80") | Set-Content -Encoding ascii .env
  Write-Host "Arquivo .env criado com segredos novos."
}
$cfg = @{}
Get-Content .env | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $cfg[$Matches[1]] = $Matches[2].Trim() }
$porta = if ($cfg['PORTA']) { $cfg['PORTA'] } else { '80' }
$sufixo = if ($porta -eq '80') { '' } else { ":$porta" }

Write-Host "Subindo os serviços (a primeira vez demora alguns minutos)..."
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Sair "Falha ao subir os serviços. Se a porta $porta ou a 443 estiver ocupada, troque PORTA ou PORTA_HTTPS no arquivo .env (ex.: PORTA=8090, PORTA_HTTPS=8443)." }

Write-Host "Aguardando o servidor responder..."
$ok = $false
for ($i = 0; $i -lt 90 -and -not $ok; $i++) {
  try { $ok = (Invoke-WebRequest "http://localhost$sufixo/api/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { Start-Sleep 2 }
}
if (-not $ok) { Sair "O servidor não respondeu. Veja os logs com: docker compose logs" }

$ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware' } |
  Select-Object -First 1 -ExpandProperty IPAddress

Write-Host ""
Write-Host "Servidor no ar." -ForegroundColor Green
Write-Host ""
Write-Host "  Simulador de aparelhos:  http://localhost$sufixo/simulador.html"
Write-Host "  App na versão web:       http://localhost$sufixo"
if ($ip) { Write-Host "  Endereço para o celular: http://$ip$sufixo   (mesma rede Wi-Fi)" }
Write-Host "  Chave do app (APP_KEY):  $($cfg['APP_KEY'])"
$portaBanco = if ($cfg['PORTA_BANCO']) { $cfg['PORTA_BANCO'] } else { '8091' }
Write-Host "  Banco de dados (Adminer): http://localhost:$portaBanco   (só neste computador; senha = POSTGRES_PASSWORD do .env)"
Write-Host ""
Write-Host "No celular: aba Sincronização > informe o endereço e a chave acima > Salvar e conectar."
Write-Host "Se o Windows perguntar sobre o firewall, permita o acesso em redes privadas."
Write-Host "Para desligar: rode parar-servidor.cmd (os dados ficam guardados)."
Start-Process "http://localhost$sufixo/simulador.html?chave=$($cfg['APP_KEY'])"
Read-Host "Pressione Enter para fechar esta janela (o servidor continua rodando)"
