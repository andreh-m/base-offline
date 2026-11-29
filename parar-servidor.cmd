@echo off
cd /d "%~dp0"
docker compose down
echo Servidor desligado. Os dados continuam guardados.
pause
