#!/bin/sh
# Cópia diária do banco (pg_dump, formato custom) em /backups, guardando os últimos BACKUP_DIAS.
# Roda no container "backup" (docker-compose.yml). Restaurar: ver documentação interna (Servidor > Backup).
set -u
DIAS="${BACKUP_DIAS:-14}"
while true; do
  arquivo="/backups/app-$(date +%Y%m%d-%H%M).dump"
  if pg_dump -Fc -f "$arquivo.parcial"; then
    mv "$arquivo.parcial" "$arquivo"
    echo "[backup] $arquivo ($(du -h "$arquivo" | cut -f1))"
  else
    echo "[backup] pg_dump falhou"
  fi
  # Apaga só cópias antigas deste backup, dentro de /backups
  find /backups -maxdepth 1 -type f -name 'app-*.dump' -mtime +"$DIAS" -delete
  find /backups -maxdepth 1 -type f -name 'app-*.dump.parcial' -delete
  sleep 86400
done
